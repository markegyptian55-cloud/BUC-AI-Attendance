"""Course attendance report viewer and CSV export."""

import math
import streamlit as st
import ui
from api_client import ApiError, api


def _course_label(course: dict) -> str:
    return f"{course.get('code', '')} · {course.get('name', '')}"


def _render_students(students: list[dict]) -> None:
    page_size = 50
    total_pages = max(1, math.ceil(len(students) / page_size))
    if total_pages > 1:
        page_num = int(
            st.number_input(
                f"Page (1–{total_pages})",
                min_value=1,
                max_value=total_pages,
                value=1,
                step=1,
                key="reports_page_idx",
            )
        )
    else:
        page_num = 1
    start = (page_num - 1) * page_size
    visible_students = students[start : start + page_size]

    heading = st.columns([1.5, 3, 1.4, 3, 1.5])
    for column, label in zip(heading, ("Code", "Student", "Attended / Total", "Attendance", "Status")):
        with column:
            st.markdown(f"**{label}**")

    for student in visible_students:
        percentage = float(student.get("attendance_percentage", 0.0) or 0.0)
        total = student.get("total_sessions", 0)
        attended = student.get("attended_sessions", 0)
        code, name, count, meter, status = st.columns([1.5, 3, 1.4, 3, 1.5])
        with code:
            st.text(str(student.get("student_code", "")))
        with name:
            st.text(str(student.get("full_name", "")))
        with count:
            st.text(f"{attended} / {total}")
        with meter:
            st.markdown(ui.confidence_bar_html(percentage), unsafe_allow_html=True)
        with status:
            if percentage < 75.0:
                st.markdown("⚠️ At Risk (< 75%)")
            else:
                st.markdown("✅ On Track")


ui.inject_custom_css()
if not api.is_authenticated():
    st.warning("Please sign in from the Home page.")
    st.stop()

ui.page_header(
    "Attendance Reports",
    caption="Review attendance percentages and export verified CSV rosters",
    badge="REPORTS",
)

try:
    courses = api.list_courses()
except ApiError as exc:
    ui.show_error(getattr(exc, "message", str(exc)))
    st.stop()

if not courses:
    st.info("No courses are available for attendance reporting yet.")
    st.stop()

selected_course = st.selectbox("Select Course", courses, format_func=_course_label)
try:
    report = api.get_course_report(selected_course["id"])
except ApiError as exc:
    ui.show_error(getattr(exc, "message", str(exc)))
    st.stop()

total_sessions = int(report.get("total_sessions", 0) or 0)
students = report.get("students", []) or []
if total_sessions == 0:
    st.info("No completed lecture sessions recorded yet for this course. Start an attendance session to record student presence.")
    if students:
        # The API supplies zero rates when no completed sessions exist.
        _render_students(students)
else:
    average = (
        sum(float(student.get("attendance_percentage", 0.0) or 0.0) for student in students)
        / len(students)
        if students
        else 0.0
    )
    ui.metric_cards([
        ("Completed Lectures", str(total_sessions)),
        ("Enrolled Students", str(len(students))),
        ("Average Attendance", f"{average:.1f}%"),
    ])

    student_sig = tuple(
        (
            student.get("student_id"),
            student.get("attended_sessions", 0),
            student.get("excused_sessions", 0),
        )
        for student in students
    )
    cache_sig = (selected_course["id"], total_sessions, student_sig)
    csv_data = None
    try:
        if hasattr(st.session_state, "get") and st.session_state.get("_rep_csv_sig") == cache_sig:
            cached_bytes = st.session_state.get("_rep_csv_bytes")
            if isinstance(cached_bytes, (bytes, bytearray)):
                csv_data = bytes(cached_bytes)
    except Exception:
        csv_data = None
    if csv_data is None:
        try:
            csv_data = api.get_course_report_csv(selected_course["id"])
            try:
                st.session_state["_rep_csv_sig"] = cache_sig
                st.session_state["_rep_csv_bytes"] = csv_data
            except Exception:
                pass
        except ApiError as exc:
            ui.show_error(getattr(exc, "message", str(exc)))

    if csv_data is not None:
        st.download_button(
            "📥 Download Official Attendance Report (CSV)",
            data=csv_data,
            file_name=f"attendance_report_{selected_course['code']}.csv",
            mime="text/csv",
            type="primary",
        )
    _render_students(students)
