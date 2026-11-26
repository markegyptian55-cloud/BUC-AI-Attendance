"""Guided, three-pose student face enrollment."""

import hashlib
import streamlit as st
import ui
from api_client import api


ui.inject_custom_css()
user = api.get_current_user()
if not api.is_authenticated() or not user or user.get("role") != "admin":
    st.warning("Administrator access is required. Please sign in with an admin account.")
    st.stop()

ui.page_header(
    "Enroll Faces",
    caption="Capture 3 face poses (Front, Left, Right) with biometric quality checks",
    badge="MANAGE",
)


@st.dialog("Clear biometric profile")
def confirm_clear_faces(student):
    st.write(f"Clear all enrolled face embeddings for **{student['full_name']}** ({student['student_code']})?")
    if st.button("Confirm Clear & Re-enroll", type="primary", key=f"confirm_clear_faces_{student['id']}"):
        try:
            api.clear_student_faces(student["id"])
            sid = student["id"]
            st.session_state[f"enroll_cycle_{sid}"] = int(st.session_state.get(f"enroll_cycle_{sid}", 0)) + 1
            for pose in ("front", "left", "right"):
                st.session_state.pop(f"enroll_{sid}_{pose}", None)
                st.session_state.pop(f"enroll_hash_{sid}_{pose}", None)
                st.session_state.pop(f"quality_{sid}_{pose}", None)
            ui.show_success("Biometric profile cleared.")
            st.rerun()
        except Exception as exc:
            ui.show_error(str(getattr(exc, "message", exc)))


try:
    students = api.list_students()
except Exception as exc:
    students = []
    ui.show_error(str(getattr(exc, "message", exc)))

if not students:
    st.info("Register a student before enrolling face poses.")
else:
    student_by_id = {int(s["id"]): s for s in students}
    student_id = st.selectbox(
        "Select student",
        list(student_by_id.keys()),
        format_func=lambda sid: (
            f"{student_by_id[sid]['student_code']} · {student_by_id[sid]['full_name']} "
            f"({student_by_id[sid].get('enrolled_faces_count', 0)}/3 enrolled)"
        ),
        key="enroll_student_selector",
    )
    student = student_by_id[int(student_id)]
    student_id = student["id"]
    cycle = int(st.session_state.get(f"enroll_cycle_{student_id}", 0))

    if int(student.get("enrolled_faces_count", 0)) >= 3:
        st.success("Student has complete 3-pose biometric profile.")
        if st.button("Clear & Re-enroll", key=f"clear_faces_{student_id}"):
            confirm_clear_faces(student)

    poses = [
        ("front", "Front Pose", "|yaw| ≤ 12°, looking straight"),
        ("left", "Left Profile", "yaw ≥ 20°, head turned left"),
        ("right", "Right Profile", "yaw ≤ -20°, head turned right"),
    ]
    columns = st.columns(3)
    for col, (pose, title, guidance) in zip(columns, poses):
        with col:
            st.subheader(title)
            st.caption(guidance)
            camera_tab, upload_tab = st.tabs(["📷 Camera", "📁 Upload"])
            with camera_tab:
                photo = st.camera_input(
                    f"Capture {title.lower()}",
                    key=f"camera_{student_id}_{pose}_{cycle}",
                )
            with upload_tab:
                uploaded = st.file_uploader(
                    f"Upload {title.lower()} photo",
                    type=["jpg", "jpeg", "png"],
                    key=f"upload_{student_id}_{pose}_{cycle}",
                )

            if uploaded is not None and photo is not None:
                st.info("Both upload and camera have photos; using uploaded file.")
            selected_photo = uploaded if uploaded is not None else photo
            raw_bytes = selected_photo.getvalue() if selected_photo is not None else None
            photo_bytes = bytes(raw_bytes) if isinstance(raw_bytes, (bytes, bytearray, memoryview)) else None

            hash_key = f"enroll_hash_{student_id}_{pose}"
            quality_key = f"quality_{student_id}_{pose}"
            enroll_key = f"enroll_{student_id}_{pose}"

            if photo_bytes:
                digest = hashlib.sha256(photo_bytes).hexdigest()
                if st.session_state.get(hash_key) != digest:
                    st.session_state[hash_key] = digest
                    st.session_state.pop(quality_key, None)

                st.session_state[enroll_key] = photo_bytes
                st.image(photo_bytes, caption=title, width="stretch")

                if st.button("Test Photo Quality", key=f"test_quality_{student_id}_{pose}"):
                    try:
                        fname = getattr(selected_photo, "name", f"{pose}.jpg") or f"{pose}.jpg"
                        result = api.check_face_photo(
                            photo_bytes, filename=fname, target_angle=pose
                        )
                        st.session_state[quality_key] = result
                    except Exception as exc:
                        ui.show_error(str(getattr(exc, "message", exc)))

                quality = st.session_state.get(quality_key)
                if quality:
                    if quality.get("is_valid"):
                        width = quality.get("face_width")
                        sharpness = quality.get("blur_score")
                        width_txt = f"{width}px" if width is not None else "OK"
                        sharp_txt = f"{sharpness}" if sharpness is not None else "OK"
                        st.success(
                            f"✅ Valid {quality.get('angle', pose)} pose! "
                            f"Face size: {width_txt}, Sharpness: {sharp_txt}"
                        )
                    else:
                        st.error(f"❌ {quality.get('message', 'Photo did not pass quality checks.')}")
            else:
                st.session_state.pop(enroll_key, None)
                st.session_state.pop(hash_key, None)
                st.session_state.pop(quality_key, None)

    if st.button("Save 3-Pose Biometric Profile", type="primary", width="stretch"):
        pose_bytes = [st.session_state.get(f"enroll_{student_id}_{pose}") for pose, _, _ in poses]
        if not all(pose_bytes):
            ui.show_error("Capture or upload all three poses before saving the profile.")
        else:
            try:
                api.enroll_student_faces(student_id, *pose_bytes)
                st.session_state[f"enroll_cycle_{student_id}"] = cycle + 1
                for pose, _, _ in poses:
                    st.session_state.pop(f"enroll_{student_id}_{pose}", None)
                    st.session_state.pop(f"enroll_hash_{student_id}_{pose}", None)
                    st.session_state.pop(f"quality_{student_id}_{pose}", None)
                ui.show_success("Successfully enrolled all 3 face poses!")
                st.rerun()
            except Exception as exc:
                ui.show_error(str(getattr(exc, "message", exc)))
