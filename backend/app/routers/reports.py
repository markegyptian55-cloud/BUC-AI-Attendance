"""Course attendance summaries and streaming CSV exports."""

import csv
import io
import re
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

try:
    from ..auth import require_role
    from ..db import get_db
    from ..models import AttendanceRecord, Course, CourseStudent, Session, Student, User
    from ..schemas import CourseReport, StudentAttendanceStat
except (ImportError, ValueError):
    try:
        from backend.app.auth import require_role
        from backend.app.db import get_db
        from backend.app.models import AttendanceRecord, Course, CourseStudent, Session, Student, User
        from backend.app.schemas import CourseReport, StudentAttendanceStat
    except ModuleNotFoundError:
        from app.auth import require_role
        from app.db import get_db
        from app.models import AttendanceRecord, Course, CourseStudent, Session, Student, User
        from app.schemas import CourseReport, StudentAttendanceStat


router = APIRouter(prefix="/api", tags=["reports"])
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _sanitize_csv_cell(value: object) -> object:
    """Neutralize spreadsheet formula injection payloads in exported CSV strings."""
    if not isinstance(value, str):
        return value
    stripped = value.lstrip()
    if stripped.startswith(_FORMULA_PREFIXES):
        return f"'{value}"
    return value


def _safe_filename_slug(course_code: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", course_code or "course").strip("._")
    return cleaned or "course"


def _build_report(course_id: int, db: DBSession, current_user: User) -> CourseReport:
    course = db.query(Course).filter(Course.id == course_id).first()
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Course with id {course_id} not found.",
        )
    if current_user.role == "lecturer" and course.lecturer_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this course's report.",
        )

    total_sessions = (
        db.query(func.count(Session.id))
        .filter(Session.course_id == course_id, Session.status == "closed")
        .scalar()
        or 0
    )
    students = (
        db.query(Student)
        .join(CourseStudent, CourseStudent.student_id == Student.id)
        .filter(CourseStudent.course_id == course_id)
        .order_by(Student.student_code.asc())
        .all()
    )
    status_rows = (
        db.query(
            AttendanceRecord.student_id,
            AttendanceRecord.status,
            func.count(func.distinct(AttendanceRecord.session_id)),
        )
        .join(Session, Session.id == AttendanceRecord.session_id)
        .join(CourseStudent, CourseStudent.student_id == AttendanceRecord.student_id)
        .filter(
            CourseStudent.course_id == course_id,
            Session.course_id == course_id,
            Session.status == "closed",
            AttendanceRecord.status.in_(("present", "excused")),
        )
        .group_by(AttendanceRecord.student_id, AttendanceRecord.status)
        .all()
    )
    attended_counts = {
        sid: cnt for sid, rec_status, cnt in status_rows if rec_status == "present"
    }
    excused_counts = {
        sid: cnt for sid, rec_status, cnt in status_rows if rec_status == "excused"
    }

    student_stats: List[StudentAttendanceStat] = []
    for student in students:
        attended = attended_counts.get(student.id, 0)
        excused = excused_counts.get(student.id, 0)
        effective_sessions = max(0, total_sessions - excused)
        percentage = (
            round((attended / effective_sessions) * 100.0, 2)
            if effective_sessions > 0
            else 0.0
        )
        student_stats.append(
            StudentAttendanceStat(
                student_id=student.id,
                student_code=student.student_code,
                full_name=student.full_name,
                total_sessions=total_sessions,
                attended_sessions=attended,
                excused_sessions=excused,
                attendance_percentage=percentage,
            )
        )
    return CourseReport(
        course_id=course.id,
        course_code=course.code,
        course_name=course.name,
        total_sessions=total_sessions,
        students=student_stats,
    )


@router.get("/courses/{course_id}/report", response_model=CourseReport)
def get_course_report(
    course_id: int,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_role("lecturer", "admin")),
) -> CourseReport:
    """Return attendance statistics for every student on a course roster."""
    return _build_report(course_id, db, current_user)


def _iter_csv_rows(report: CourseReport):
    yield "\ufeff".encode("utf-8")
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)
    writer.writerow(
        ["Student Code", "Full Name", "Total Sessions", "Attended Sessions", "Attendance Rate (%)"]
    )
    for student in report.students:
        writer.writerow([
            _sanitize_csv_cell(student.student_code),
            _sanitize_csv_cell(student.full_name),
            student.total_sessions,
            student.attended_sessions,
            student.attendance_percentage,
        ])
    yield buffer.getvalue().encode("utf-8")


@router.get("/courses/{course_id}/report/csv")
def get_course_report_csv(
    course_id: int,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_role("lecturer", "admin")),
) -> StreamingResponse:
    """Stream the course attendance report as an Excel-friendly, formula-safe UTF-8 CSV."""
    report = _build_report(course_id, db, current_user)
    safe_slug = _safe_filename_slug(report.course_code)
    return StreamingResponse(
        _iter_csv_rows(report),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="attendance_report_{safe_slug}.csv"'},
    )
