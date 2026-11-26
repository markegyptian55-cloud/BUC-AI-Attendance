"""Centralized HTTP client for the Attendance AI backend."""

import os
from pathlib import Path
from typing import Optional

import requests

try:
    import streamlit as st
except ImportError:  # Allows this module to be used in non-Streamlit tests/tools.
    st = None

_APP_STATE_PREFIXES = (
    "att_",
    "enroll_",
    "quality_",
    "roster_",
    "camera_",
    "upload_",
    "_flash_",
    "_rep_",
)
_APP_STATE_KEYS = (
    "student_search",
    "enroll_student_selector",
    "roster_course_selector",
    "students_page_idx",
    "reports_page_idx",
)


def _default_api_url() -> str:
    env_val = os.getenv("API_URL")
    if env_val:
        return env_val
    dotenv_path = Path(__file__).resolve().parents[1] / ".env"
    if dotenv_path.is_file():
        try:
            for line in dotenv_path.read_text(encoding="utf-8").splitlines():
                stripped = line.strip()
                if stripped.startswith("API_URL=") and not stripped.startswith("#"):
                    val = stripped.split("=", 1)[1].strip().strip('"').strip("'")
                    if val:
                        return val
        except OSError:
            pass
    return "http://127.0.0.1:8000"


def _guess_mime(filename: str, data: Optional[bytes] = None) -> str:
    lower = (filename or "").lower()
    if lower.endswith(".png") or (data and data.startswith(b"\x89PNG")):
        return "image/png"
    return "image/jpeg"


class ApiError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class ApiClient:
    def __init__(self, base_url: Optional[str] = None):
        self.base_url = (base_url or _default_api_url()).rstrip("/")
        self._token: Optional[str] = None
        self._user: Optional[dict] = None

    def _state(self):
        try:
            if st is None:
                return None
            return st.session_state
        except Exception:
            return None

    def _get(self, key: str, fallback=None):
        state = self._state()
        if state is not None:
            try:
                if f"_auth_{key}" in state:
                    return state.get(f"_auth_{key}", fallback)
                return state.get(key, fallback)
            except Exception:
                return fallback
        return getattr(self, f"_{key}", fallback)

    def _set(self, key: str, value) -> None:
        state = self._state()
        if state is not None:
            try:
                state[f"_auth_{key}"] = value
                state[key] = value
            except Exception:
                pass
            return
        setattr(self, f"_{key}", value)

    def _clear(self, key: str) -> None:
        state = self._state()
        if state is not None:
            try:
                state.pop(f"_auth_{key}", None)
                state.pop(key, None)
            except Exception:
                pass
            return
        setattr(self, f"_{key}", None)

    def _clear_workflow_state(self) -> None:
        state = self._state()
        if state is None:
            return
        try:
            for k in list(state.keys()):
                if k in _APP_STATE_KEYS or k.startswith(_APP_STATE_PREFIXES):
                    state.pop(k, None)
        except Exception:
            pass

    def _request(self, method: str, path: str, **kwargs):
        headers = dict(kwargs.pop("headers", {}) or {})
        timeout = kwargs.pop("timeout", (5, 60))
        token = self._get("token")
        if token:
            headers["Authorization"] = f"Bearer {token}"
        try:
            response = requests.request(
                method, f"{self.base_url}{path}", headers=headers, timeout=timeout, **kwargs
            )
        except requests.exceptions.Timeout as exc:
            raise ApiError("Backend request timed out. Please try again.", 504) from exc
        except requests.exceptions.RequestException as exc:
            raise ApiError(
                "Cannot connect to backend server. Make sure FastAPI is running on port 8000.",
                503,
            ) from exc

        if response.status_code == 401 and path not in ("/api/auth/login", "/api/auth/login-json"):
            self.logout()

        if response.status_code >= 400:
            detail = None
            try:
                detail = response.json().get("detail")
            except (ValueError, AttributeError, TypeError):
                pass
            if isinstance(detail, list):
                detail = "; ".join(
                    str(item.get("msg", item) if isinstance(item, dict) else item)
                    for item in detail
                )
            message = (
                detail
                if isinstance(detail, str) and detail
                else f"Request failed ({response.status_code})."
            )
            raise ApiError(message, response.status_code)
        return response

    def _json(self, method: str, path: str, **kwargs):
        response = self._request(method, path, **kwargs)
        try:
            return response.json()
        except (ValueError, TypeError) as exc:
            raise ApiError("Received invalid JSON response from backend server.", 502) from exc

    def login(self, username: str, password: str) -> dict:
        self._clear_workflow_state()
        result = self._json(
            "POST", "/api/auth/login-json", json={"username": username, "password": password}
        )
        self._set("token", result["access_token"])
        try:
            user = self._json("GET", "/api/auth/me")
        except Exception:
            self.logout()
            raise
        self._set("user", user)
        return user

    def logout(self) -> None:
        self._clear("token")
        self._clear("user")
        self._clear_workflow_state()

    def is_authenticated(self) -> bool:
        return bool(self._get("token"))

    def get_current_user(self) -> Optional[dict]:
        return self._get("user")

    def get_health(self) -> dict:
        return self._json("GET", "/api/health")

    def list_users(self, role: Optional[str] = None) -> list:
        params = {"role": role} if role else None
        return self._json("GET", "/api/users", params=params)

    def list_students(
        self,
        search: Optional[str] = None,
        level: Optional[str] = None,
        group_name: Optional[str] = None,
    ) -> list:
        params = {}
        if search:
            params["search"] = search
        if level:
            params["level"] = level
        if group_name:
            params["group_name"] = group_name
        return self._json("GET", "/api/students", params=params or None)

    def create_student(
        self,
        student_code: str,
        full_name: str,
        level: str,
        group_name: str,
        consent: bool = True,
    ) -> dict:
        return self._json(
            "POST",
            "/api/students",
            json={
                "student_code": student_code,
                "full_name": full_name,
                "level": level,
                "group_name": group_name,
                "consent": consent,
            },
        )

    def delete_student(self, student_id: int) -> dict:
        return self._json("DELETE", f"/api/students/{student_id}")

    def check_face_photo(
        self,
        photo_bytes: bytes,
        filename: str = "check.jpg",
        target_angle: Optional[str] = None,
    ) -> dict:
        mime = _guess_mime(filename, photo_bytes)
        data = {"target_angle": target_angle} if target_angle else None
        return self._json(
            "POST",
            "/api/faces/check",
            files={"file": (filename, photo_bytes, mime)},
            data=data,
        )

    def enroll_student_faces(
        self,
        student_id: int,
        front_bytes: bytes,
        left_bytes: bytes,
        right_bytes: bytes,
    ) -> dict:
        files = {
            name: (f"{name}.jpg", data, _guess_mime(f"{name}.jpg", data))
            for name, data in (
                ("front_photo", front_bytes),
                ("left_photo", left_bytes),
                ("right_photo", right_bytes),
            )
        }
        return self._json("POST", f"/api/students/{student_id}/faces", files=files)

    def clear_student_faces(self, student_id: int) -> dict:
        return self._json("DELETE", f"/api/students/{student_id}/faces")

    def list_courses(self) -> list:
        return self._json("GET", "/api/courses")

    def create_course(self, code: str, name: str, lecturer_id: int) -> dict:
        return self._json(
            "POST",
            "/api/courses",
            json={"code": code, "name": name, "lecturer_id": lecturer_id},
        )

    def delete_course(self, course_id: int) -> dict:
        return self._json("DELETE", f"/api/courses/{course_id}")

    def get_course_students(self, course_id: int) -> list:
        return self._json("GET", f"/api/courses/{course_id}/students")

    def update_course_roster(self, course_id: int, student_ids: list[int]) -> dict:
        return self._json(
            "PUT",
            f"/api/courses/{course_id}/students",
            json={"student_ids": student_ids},
        )

    def open_session(self, course_id: int) -> dict:
        return self._json("POST", f"/api/courses/{course_id}/sessions")

    def close_session(self, session_id: int) -> dict:
        return self._json("POST", f"/api/sessions/{session_id}/close")

    def list_sessions(self, course_id: int) -> list:
        return self._json("GET", f"/api/courses/{course_id}/sessions")

    def get_session(self, session_id: int) -> dict:
        return self._json("GET", f"/api/sessions/{session_id}")

    def recognize_faces(self, session_id: int, photo_files: list[tuple[str, bytes, str]]) -> dict:
        return self._json(
            "POST",
            f"/api/sessions/{session_id}/recognize",
            files=[("photos", item) for item in photo_files],
        )

    def commit_attendance(self, session_id: int, records: list[dict]) -> list:
        return self._json(
            "PUT",
            f"/api/sessions/{session_id}/attendance",
            json={"records": records},
        )

    def get_course_report(self, course_id: int) -> dict:
        return self._json("GET", f"/api/courses/{course_id}/report")

    def get_course_report_csv(self, course_id: int) -> bytes:
        return self._request("GET", f"/api/courses/{course_id}/report/csv").content


api = ApiClient()
