"""API tests for the FastAPI server (TestClient, no live server needed)."""

import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert isinstance(data["llm_enabled"], bool)


def test_index_serves_ui(client):
    res = client.get("/")
    assert res.status_code == 200
    assert "Voice-Controlled Virtual Robot" in res.text


def test_static_css(client):
    res = client.get("/css/style.css")
    assert res.status_code == 200


def test_command_move_forward(client):
    res = client.post("/api/command", json={"text": "please move ahead"})
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["intent"] == "MOVE_FORWARD"
    assert data["params"]["direction"] == "forward"
    assert data["source"] == "local"


def test_command_turn_with_angle(client):
    res = client.post("/api/command", json={"text": "turn 90 degrees right"})
    data = res.json()
    assert data["intent"] == "TURN_RIGHT"
    assert data["params"]["angle"] == 90


def test_command_unknown(client):
    res = client.post("/api/command", json={"text": "make me a sandwich"})
    data = res.json()
    assert data["intent"] == "UNKNOWN"
    assert "didn't understand" in data["response"]


def test_command_empty(client):
    res = client.post("/api/command", json={"text": ""})
    data = res.json()
    assert data["ok"] is True
    assert data["intent"] == "UNKNOWN"


def test_command_too_long_rejected(client):
    res = client.post("/api/command", json={"text": "x" * 600})
    assert res.status_code == 422  # pydantic max_length guard


def test_intents_endpoint(client):
    res = client.get("/api/intents")
    assert res.status_code == 200
    data = res.json()
    names = {i["intent"] for i in data["intents"]}
    assert {"MOVE_FORWARD", "MOVE_BACKWARD", "TURN_LEFT", "TURN_RIGHT",
            "STOP", "ROTATE", "MOVE_FOR_DURATION", "MOVE_TO_POSITION",
            "STATUS", "HELP"} <= names
