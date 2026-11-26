"""Three-step attendance workflow: capture, review, and save."""

from html import escape

import streamlit as st
import ui
from api_client import ApiError, api


def _seed_state() -> None:
    defaults = {
        "att_step": 1,
        "att_course_id": None,
        "att_session_id": None,
        "att_recognition": None,
        "att_checklist": {},
        "att_saved_records": [],
        "att_cycle": 0,
    }
    for key, value in defaults.items():
        st.session_state.setdefault(key, value)


def _clear_attendance_checks() -> None:
    for key in [k for k in list(st.session_state.keys()) if str(k).startswith("att_check_")]:
        st.session_state.pop(key, None)


def _set_all_attendance(status: str) -> None:
    """Update all checklist rows and checkbox widget keys before re-instantiation."""
    checked = status == "present"
    for sid, item in st.session_state.get("att_checklist", {}).items():
        item["status"] = status
        st.session_state[f"att_check_{sid}"] = checked


def _show_error(exc: Exception) -> None:
    ui.show_error(getattr(exc, "message", str(exc)))


def _course_label(course: dict) -> str:
    return f"{course.get('code', '')} · {course.get('name', '')}"


def _guess_image_mime(filename: str, content: bytes) -> str:
    lower = (filename or "").lower()
    if lower.endswith(".png") or content.startswith(b"\x89PNG"):
        return "image/png"
    return "image/jpeg"


def _run_recognition(course: dict, photos: list[tuple[str, bytes, str]]) -> None:
    try:
        with st.spinner("SCRFD detecting faces & ArcFace matching with course roster..."):
            result = api.recognize_faces(st.session_state["att_session_id"], photos)
            roster = api.get_course_students(course["id"])
        recognized = {int(item["student_id"]): item for item in result.get("recognized_students", [])}
        absent = {int(item["id"]): item for item in result.get("absent_students", [])}
        checklist = {}
        # The recognition response is roster-scoped; include each roster row once.
        for student in roster:
            student_id = int(student["id"])
            match = recognized.get(student_id)
            checklist[student_id] = {
                "student_id": student_id,
                "student_code": student.get("student_code", ""),
                "full_name": student.get("full_name", ""),
                "status": "present" if match else "absent",
                "confidence": match.get("confidence") if match else None,
                "source": "auto" if match else "manual",
            }
        # Keep any recognized record even if an older API response omits it from roster.
        for student_id, match in recognized.items():
            checklist.setdefault(student_id, {
                "student_id": student_id,
                "student_code": match.get("student_code", ""),
                "full_name": match.get("full_name", ""),
                "status": "present",
                "confidence": match.get("confidence"),
                "source": "auto",
            })
        for student_id, student in absent.items():
            checklist.setdefault(student_id, {
                "student_id": student_id,
                "student_code": student.get("student_code", ""),
                "full_name": student.get("full_name", ""),
                "status": "absent",
                "confidence": None,
                "source": "manual",
            })
        _clear_attendance_checks()
        for student_id, item in checklist.items():
            st.session_state[f"att_check_{student_id}"] = item["status"] == "present"
        st.session_state["att_recognition"] = result
        st.session_state["att_checklist"] = checklist
        st.session_state["att_step"] = 2
        st.rerun()
    except ApiError as exc:
        _show_error(exc)


def _photos_step(courses: list[dict]) -> None:
    ui.page_header("Take Attendance", caption="Select course and provide classroom photos", badge="ATTENDANCE")
    ui.step_wizard(current_step=1)
    course_ids = [course["id"] for course in courses]
    prev_course_id = st.session_state.get("att_course_id")
    selected_index = course_ids.index(prev_course_id) if prev_course_id in course_ids else 0
    selected = st.selectbox("Course", courses, index=selected_index, format_func=_course_label)
    if prev_course_id != selected["id"]:
        st.session_state["att_session_id"] = None
    st.session_state["att_course_id"] = selected["id"]

    # Always reset att_session_id prior to lookup so stale course sessions cannot leak on error.
    st.session_state["att_session_id"] = None
    try:
        sessions = api.list_sessions(selected["id"])
        open_session = next((item for item in sessions if item.get("status") == "open"), None)
        if open_session:
            st.session_state["att_session_id"] = open_session["id"]
            st.success("An open lecture session is ready.")
        else:
            if st.button("Open New Lecture Session", key="att_open_session"):
                try:
                    opened = api.open_session(selected["id"])
                    st.session_state["att_session_id"] = opened["id"]
                    st.rerun()
                except ApiError as exc:
                    _show_error(exc)
    except ApiError as exc:
        _show_error(exc)

    cycle = int(st.session_state.get("att_cycle", 0))
    upload_tab, camera_tab = st.tabs(["📁 Upload Photos (1–5)", "📷 Camera Snapshot"])
    photos: list[tuple[str, bytes, str]] = []
    raw_photo_count = 0
    with upload_tab:
        uploaded = st.file_uploader(
            "Choose classroom photos",
            type=["jpg", "jpeg", "png"],
            accept_multiple_files=True,
            key=f"att_uploads_{cycle}",
        )
        if uploaded:
            raw_photo_count += len(uploaded)
            for file in uploaded[:5]:
                content = file.getvalue()  # Read each Streamlit upload buffer exactly once.
                photos.append((file.name, content, _guess_image_mime(file.name, content)))
                st.image(content, caption=file.name, width=180)
            if len(uploaded) > 5:
                st.warning("Choose no more than five photos total (remove extras before running).")
    with camera_tab:
        snapshot = st.camera_input("Take one classroom snapshot", key=f"att_camera_{cycle}")
        if snapshot is not None:
            raw_photo_count += 1
            content = snapshot.getvalue()
            fname = getattr(snapshot, "name", "classroom.jpg") or "classroom.jpg"
            photos.append((fname, content, _guess_image_mime(fname, content)))
            st.image(content, caption="Camera snapshot", width=240)

    roster_empty = selected.get("student_count") == 0
    if roster_empty:
        st.warning("This course currently has 0 enrolled students. Ask an administrator to assign a roster first.")

    if st.button("Run Face Recognition →", type="primary", key="att_recognize"):
        if not st.session_state.get("att_session_id"):
            try:
                opened = api.open_session(selected["id"])
                st.session_state["att_session_id"] = opened["id"]
            except ApiError as exc:
                _show_error(exc)
                st.stop()
        if raw_photo_count == 0:
            ui.show_error("Please capture a photo first (click 'Take Photo' under the camera) or upload photos.")
        elif raw_photo_count > 5:
            ui.show_error(f"You selected {raw_photo_count} photos across Upload/Camera. Keep total photos between 1 and 5.")
        else:
            _run_recognition(selected, photos)


def _review_step(courses: list[dict]) -> None:
    course = next((item for item in courses if item.get("id") == st.session_state.get("att_course_id")), {})
    name = _course_label(course) if course else "Course"
    cols = st.columns([4, 3])
    with cols[0]:
        st.markdown(
            f'<div style="color:{ui.COLOR_TEXT_MUTED};font-size:1.05rem;font-weight:600;padding-top:10px">'
            f'{escape(name)} · session: check the list, then save</div>',
            unsafe_allow_html=True,
        )
    with cols[1]:
        ui.step_wizard(current_step=2)

    checklist = st.session_state["att_checklist"]
    recognized_count = sum(item["confidence"] is not None for item in checklist.values())
    absent_count = len(checklist) - recognized_count
    recognition = st.session_state.get("att_recognition") or {}
    ui.metric_cards([
        ("Recognized", f"{recognized_count} of roster"),
        ("Not found", f"{absent_count} students"),
        ("Unknown faces", f"{recognition.get('unknown_faces_count', 0)} in photos"),
    ])
    if st.button("← Retake photos", key="att_retake"):
        _clear_attendance_checks()
        st.session_state["att_step"] = 1
        st.rerun()

    headers = st.columns([1.2, 4, 2, 4])
    for column, title in zip(headers, ("Present", "Student", "Code", "Confidence")):
        with column:
            st.markdown(
                f'<div class="review-table-header" style="background:{ui.COLOR_SIDEBAR_BG};padding:10px 8px;border-radius:6px">{escape(title)}</div>',
                unsafe_allow_html=True,
            )
    ordered = sorted(
        checklist.values(),
        key=lambda item: (item["status"] != "present", item["student_code"], item["full_name"]),
    )
    for student in ordered:
        c_chk, c_name, c_code, c_conf = st.columns([1.2, 4, 2, 4])
        check_key = f"att_check_{student['student_id']}"
        st.session_state.setdefault(check_key, student["status"] == "present")
        with c_chk:
            checked = st.checkbox(
                f"Mark {student['full_name']} present",
                key=check_key,
                label_visibility="collapsed",
            )
        student["status"] = "present" if checked else "absent"
        with c_name:
            st.markdown(
                f'<span style="color:{ui.COLOR_TEXT_PRIMARY};font-weight:600">{escape(str(student["full_name"]))}</span>',
                unsafe_allow_html=True,
            )
        with c_code:
            st.markdown(
                f'<span style="color:{ui.COLOR_TEXT_MUTED}">{escape(str(student["student_code"]))}</span>',
                unsafe_allow_html=True,
            )
        with c_conf:
            if student["confidence"] is not None:
                st.markdown(ui.confidence_bar_html(float(student["confidence"]) * 100), unsafe_allow_html=True)
            else:
                st.markdown(
                    f'<span style="color:{ui.COLOR_TEXT_MUTED};font-style:italic">not found: tick if present</span>',
                    unsafe_allow_html=True,
                )
        st.markdown(f'<div style="border-bottom:1px solid {ui.COLOR_BORDER};margin:0 0 8px"></div>', unsafe_allow_html=True)

    checked_present = sum(item["status"] == "present" for item in checklist.values())
    st.caption(f"Currently marked present: {checked_present} of {len(checklist)} roster students.")

    left, spacer, right = st.columns([1.5, 4, 1.5])
    with left:
        st.button(
            "Mark all present",
            key="att_all_present",
            on_click=_set_all_attendance,
            args=("present",),
        )
    with spacer:
        st.button(
            "Mark all absent",
            key="att_all_absent",
            on_click=_set_all_attendance,
            args=("absent",),
        )
    with right:
        if st.button("Save attendance", type="primary", key="att_save", disabled=not checklist):
            records = [{
                "student_id": item["student_id"],
                "status": item["status"],
                "source": "auto" if item.get("confidence") is not None and item["status"] == "present" else "manual",
                "confidence": item.get("confidence"),
            } for item in checklist.values()]
            try:
                saved = api.commit_attendance(st.session_state["att_session_id"], records)
                st.session_state["att_saved_records"] = saved
                st.session_state["att_step"] = 3
                _clear_attendance_checks()
                ui.show_success("Attendance successfully committed and session closed!")
                st.rerun()
            except ApiError as exc:
                _show_error(exc)


def _done_step(courses: list[dict]) -> None:
    ui.page_header("Attendance Saved", caption="Session successfully closed and records committed", badge="COMPLETE")
    ui.step_wizard(current_step=3)
    course_id = st.session_state.get("att_course_id")
    course = next((item for item in courses if item.get("id") == course_id), {})
    records = st.session_state.get("att_saved_records", [])
    present = sum(item.get("status") == "present" for item in records)
    absent = sum(item.get("status") == "absent" for item in records)
    ui.metric_cards([("Students in roster", str(len(records))), ("Present", str(present)), ("Absent", str(absent))])

    csv_cache_key = f"att_done_csv_{st.session_state.get('att_session_id')}"
    if csv_cache_key not in st.session_state:
        try:
            st.session_state[csv_cache_key] = api.get_course_report_csv(course_id)
        except ApiError as exc:
            st.session_state[csv_cache_key] = None
            _show_error(exc)
    if st.session_state.get(csv_cache_key) is not None:
        st.download_button(
            "📥 Download Course Attendance Report (CSV)",
            data=st.session_state[csv_cache_key],
            file_name=f"attendance_{course.get('code', 'course')}.csv",
            mime="text/csv",
        )

    if st.button("Take Attendance for Another Lecture", key="att_another"):
        _clear_attendance_checks()
        st.session_state.pop(csv_cache_key, None)
        st.session_state["att_step"] = 1
        st.session_state["att_session_id"] = None
        st.session_state["att_recognition"] = None
        st.session_state["att_checklist"] = {}
        st.session_state["att_saved_records"] = []
        st.session_state["att_cycle"] = int(st.session_state.get("att_cycle", 0)) + 1
        st.rerun()


ui.inject_custom_css()
if not api.is_authenticated():
    st.warning("Please sign in from the Home page.")
    st.stop()
user = api.get_current_user() or {}
_seed_state()

try:
    courses = api.list_courses()
except ApiError as exc:
    _show_error(exc)
    courses = []

if not courses:
    st.warning("No courses are available. Ask an administrator to assign a course and roster.")
    st.stop()

if st.session_state["att_step"] == 1:
    _photos_step(courses)
elif st.session_state["att_step"] == 2:
    _review_step(courses)
else:
    _done_step(courses)
