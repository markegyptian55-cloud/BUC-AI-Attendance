"""Unit tests for the Streamlit-facing HTTP API client."""

import sys
from pathlib import Path
from unittest.mock import Mock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "frontend"))
import api_client as client_module  # noqa: E402
from api_client import ApiClient, ApiError  # noqa: E402


@pytest.fixture
def client(monkeypatch):
    # Exercise the non-Streamlit fallback so tests don't depend on an active app runtime.
    monkeypatch.setattr(client_module, "st", None)
    return ApiClient("http://backend")


def response(status=200, payload=None, content=b""):
    result = Mock()
    result.status_code = status
    result.content = content
    result.json.return_value = payload if payload is not None else {}
    return result


def test_login_stores_token_and_user(client, monkeypatch):
    monkeypatch.setattr(client_module.requests, "request", Mock(side_effect=[
        response(payload={"access_token": "secret-token", "token_type": "bearer"}),
        response(payload={"id": 3, "username": "admin", "full_name": "Admin User", "role": "admin"}),
    ]))
    user = client.login("admin", "admin123")
    assert client._token == "secret-token"
    assert client._user == user
    assert user["role"] == "admin"
    assert client_module.requests.request.call_args_list[1].kwargs["headers"]["Authorization"] == "Bearer secret-token"


def test_authenticated_headers(client, monkeypatch):
    client._token = "abc"
    request = Mock(return_value=response(payload=[]))
    monkeypatch.setattr(client_module.requests, "request", request)
    client.list_courses()
    assert request.call_args.kwargs["headers"] == {"Authorization": "Bearer abc"}


@pytest.mark.parametrize(("detail", "expected"), [
    ("Not allowed", "Not allowed"),
    ([{"loc": ["body", "username"], "msg": "Field required", "type": "missing"}], "Field required"),
])
def test_api_error_formatting(client, monkeypatch, detail, expected):
    monkeypatch.setattr(client_module.requests, "request", Mock(return_value=response(400, {"detail": detail})))
    with pytest.raises(ApiError) as error:
        client.get_health()
    assert error.value.status_code == 400
    assert error.value.message == expected


def test_logout_clears_state(client):
    client._token = "token"
    client._user = {"username": "admin"}
    client.logout()
    assert not client.is_authenticated()
    assert client.get_current_user() is None


def test_report_csv_returns_bytes(client, monkeypatch):
    monkeypatch.setattr(client_module.requests, "request", Mock(return_value=response(content=b"course,attendance\n")))
    result = client.get_course_report_csv(4)
    assert result == b"course,attendance\n"
    assert isinstance(result, bytes)


def test_connection_error_is_translated(client, monkeypatch):
    monkeypatch.setattr(client_module.requests, "request", Mock(side_effect=client_module.requests.exceptions.ConnectionError()))
    with pytest.raises(ApiError) as error:
        client.get_health()
    assert error.value.status_code == 503
    assert "FastAPI is running on port 8000" in error.value.message


def test_timeout_invalid_json_401_logout_and_target_angle(client, monkeypatch):
    monkeypatch.setattr(client_module.requests, "request", Mock(side_effect=client_module.requests.exceptions.Timeout()))
    with pytest.raises(ApiError) as timeout_err:
        client.get_health()
    assert timeout_err.value.status_code == 504

    client._token = "old-jwt"
    req_401 = Mock(return_value=response(401, {"detail": "Invalid or expired token"}))
    monkeypatch.setattr(client_module.requests, "request", req_401)
    with pytest.raises(ApiError) as auth_err:
        client.list_courses()
    assert auth_err.value.status_code == 401
    assert not client.is_authenticated()

    bad_json_resp = response(200)
    bad_json_resp.json.side_effect = ValueError("No JSON")
    monkeypatch.setattr(client_module.requests, "request", Mock(return_value=bad_json_resp))
    with pytest.raises(ApiError) as json_err:
        client.get_health()
    assert json_err.value.status_code == 502

    check_req = Mock(return_value=response(200, {"is_valid": True}))
    monkeypatch.setattr(client_module.requests, "request", check_req)
    client.check_face_photo(b"\x89PNG...", filename="left.png", target_angle="left")
    assert check_req.call_args.kwargs["data"] == {"target_angle": "left"}
    assert check_req.call_args.kwargs["timeout"] == (5, 60)

