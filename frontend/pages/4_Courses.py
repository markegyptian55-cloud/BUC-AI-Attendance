"""Admin course catalog and roster management."""

import streamlit as st
import ui
from api_client import api


ui.inject_custom_css()
user = api.get_current_user()
if not api.is_authenticated() or not user or user.get("role") != "admin":
    st.warning("Administrator access is required. Please sign in with an admin account.")
    st.stop()

ui.page_header(
    "Courses & Rosters",
    caption="Create courses, assign lecturers, and configure student rosters",
    badge="MANAGE",
)

try:
    courses = api.list_courses()
    courses_ok = True
except Exception as exc:
    courses = []
    courses_ok = False
    ui.show_error(str(getattr(exc, "message", exc)))

catalog_tab, create_tab, roster_tab = st.tabs(["📚 Course Catalog", "➕ Create Course", "👥 Manage Roster"])

with catalog_tab:
    if courses:
        st.dataframe([
            {
                "Course Code": course.get("code", ""),
                "Course Name": course.get("name", ""),
                "Lecturer Name": course.get("lecturer_name") or f"Lecturer #{course.get('lecturer_id', '')}",
                "Enrolled Students": course.get("student_count", 0),
            }
            for course in courses
        ], width="stretch", hide_index=True)
    elif courses_ok:
        st.info("No courses have been created yet.")

with create_tab:
    try:
        lecturers = api.list_users()
        if not isinstance(lecturers, list):
            lecturers = []
    except Exception:
        lecturers = []

    with st.form("create_course_form", clear_on_submit=True):
        code = st.text_input("Course Code", placeholder="CS101")
        name = st.text_input("Course Name", placeholder="Computer Vision")
        if lecturers:
            selected_lecturer = st.selectbox(
                "Assigned Lecturer",
                lecturers,
                index=next(
                    (i for i, u in enumerate(lecturers) if u.get("role") == "lecturer"), 0
                ),
                format_func=lambda u: f"{u.get('full_name', '')} ({u.get('username', '')} · {u.get('role', '')})",
            )
            lecturer_id = int(selected_lecturer["id"])
        else:
            lecturer_id = int(
                st.number_input("Lecturer ID", min_value=1, value=2, step=1, help="Default lecturer1 ID is 2")
            )
        submitted = st.form_submit_button("Create Course", type="primary")
    if submitted:
        if not code.strip() or not name.strip():
            ui.show_error("Course code and course name are required.")
        else:
            try:
                api.create_course(code.strip(), name.strip(), int(lecturer_id))
                ui.show_success("Course created successfully!")
                st.rerun()
            except Exception as exc:
                ui.show_error(str(getattr(exc, "message", exc)))

with roster_tab:
    if not courses:
        st.info("Create a course before managing its roster.")
    else:
        course_by_id = {int(c["id"]): c for c in courses}
        selected_course_id = st.selectbox(
            "Course",
            list(course_by_id.keys()),
            format_func=lambda cid: f"{course_by_id[cid]['code']} · {course_by_id[cid]['name']}",
            key="roster_course_selector",
        )
        selected_course = course_by_id[int(selected_course_id)]
        load_ok = True
        try:
            current_roster = api.get_course_students(selected_course["id"])
            all_students = api.list_students()
        except Exception as exc:
            current_roster, all_students = [], []
            load_ok = False
            ui.show_error(str(getattr(exc, "message", exc)))

        selected_students = st.multiselect(
            "Select students enrolled in this course",
            options=all_students,
            default=[s for s in all_students if any(r["id"] == s["id"] for r in current_roster)],
            format_func=lambda s: f"{s['student_code']} · {s['full_name']}",
            key=f"roster_students_{selected_course['id']}",
            disabled=not load_ok,
        )
        if st.button(
            "Update Course Roster",
            type="primary",
            key=f"update_roster_{selected_course['id']}",
            disabled=not load_ok,
        ):
            try:
                api.update_course_roster(selected_course["id"], [s["id"] for s in selected_students])
                ui.show_success("Course roster updated successfully!")
                st.rerun()
            except Exception as exc:
                ui.show_error(str(getattr(exc, "message", exc)))
