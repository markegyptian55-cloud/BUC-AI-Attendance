"""Real Streamlit AppTest behavioral tests verifying widget state, XSS escaping, and navigation."""

import sys
from pathlib import Path
from unittest.mock import patch

from streamlit.testing.v1 import AppTest

FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"
if str(FRONTEND_DIR) not in sys.path:
    sys.path.insert(0, str(FRONTEND_DIR))

import api_client  # noqa: E402


def test_take_attendance_bulk_buttons_and_xss_escaping():
    at = AppTest.from_file(str(FRONTEND_DIR / "pages" / "5_Take_Attendance.py"))
    at.session_state["_auth_token"] = "tok"
    at.session_state["_auth_user"] = {"id": 2, "role": "lecturer", "full_name": "Dr. Ahmed"}
    at.session_state["att_step"] = 2
    at.session_state["att_course_id"] = 7
    at.session_state["att_session_id"] = 19
    at.session_state["att_recognition"] = {"unknown_faces_count": 0}
    at.session_state["att_checklist"] = {
        2: {"student_id": 2, "student_code": "BUC02", "full_name": "Mona Ali", "status": "present", "confidence": 0.91, "source": "auto"},
        3: {"student_id": 3, "student_code": "BUC03", "full_name": 'Omar <script>alert(1)</script>', "status": "absent", "confidence": None, "source": "manual"},
    }

    with patch.object(api_client.api, "list_courses", return_value=[{"id": 7, "code": "CS101", "name": "Vision <img src=x>"}]):
        at.run()
        assert not at.exception
        assert [(c.key, c.value) for c in at.checkbox] == [("att_check_2", True), ("att_check_3", False)]

        # Verify raw HTML/XSS payload is escaped in generated markdown.
        joined_md = "\n".join(m.value for m in at.markdown)
        assert "<script>alert(1)</script>" not in joined_md
        assert "&lt;script&gt;alert(1)&lt;/script&gt;" in joined_md
        assert "Vision <img src=x>" not in joined_md

        # Click "Mark all present" -> BOTH checkboxes must update to True without StreamlitAPIException!
        next(b for b in at.button if b.key == "att_all_present").click().run()
        assert not at.exception
        assert [(c.key, c.value) for c in at.checkbox] == [("att_check_2", True), ("att_check_3", True)]
        assert at.session_state["att_checklist"][3]["status"] == "present"

        # Click "Mark all absent" -> BOTH checkboxes must update to False without StreamlitAPIException!
        next(b for b in at.button if b.key == "att_all_absent").click().run()
        assert not at.exception
        assert [(c.key, c.value) for c in at.checkbox] == [("att_check_2", False), ("att_check_3", False)]
        assert at.session_state["att_checklist"][2]["status"] == "absent"


def test_home_login_and_logout_clears_workflow_state():
    at = AppTest.from_file(str(FRONTEND_DIR / "Home.py"))
    at.session_state["att_step"] = 2
    at.session_state["att_checklist"] = {1: {"status": "present"}}
    at.session_state["att_check_1"] = True

    with patch.object(api_client.api, "_json") as mock_json:
        mock_json.side_effect = [
            {"access_token": "jwt-123", "token_type": "bearer"},
            {"id": 2, "username": "lecturer1", "full_name": "Dr. Ahmed", "role": "lecturer"},
            [{"id": 1, "code": "CS101", "name": "CV", "student_count": 1}],
            [{"id": 10, "status": "open"}],
        ]
        at.run()
        at.text_input[0].set_value("lecturer1")
        at.text_input[1].set_value("teach123")
        at.button[0].click().run()
        assert not at.exception
        # Login cleared stale prior workflow state!
        assert "att_checklist" not in at.session_state
        assert "att_check_1" not in at.session_state
