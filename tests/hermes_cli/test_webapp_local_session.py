"""Opening the private loopback Webapp signs the tab in without a launch link."""

from fastapi.testclient import TestClient


def test_loopback_page_can_claim_a_session(monkeypatch):
    from hermes_cli import web_server as server
    from hermes_cli.web_routers import webapp

    monkeypatch.setattr(webapp, "_peer_is_server_user", lambda request: True)
    monkeypatch.setattr(server.app.state, "ui_surface", "webapp", raising=False)
    monkeypatch.setattr(server.app.state, "auth_required", False, raising=False)
    monkeypatch.setattr(server, "_SESSION_TOKEN", "b" * 43)
    client = TestClient(server.app, base_url="http://127.0.0.1", client=("127.0.0.1", 9120))

    granted = client.post("/webapp/local-session", headers={"Origin": "http://127.0.0.1"})

    assert granted.status_code == 200
    assert granted.json() == {"token": "b" * 43}


def test_another_origin_cannot_claim_the_session(monkeypatch):
    from hermes_cli import web_server as server
    from hermes_cli.web_routers import webapp

    monkeypatch.setattr(webapp, "_peer_is_server_user", lambda request: True)
    monkeypatch.setattr(server.app.state, "ui_surface", "webapp", raising=False)
    monkeypatch.setattr(server.app.state, "auth_required", False, raising=False)
    monkeypatch.setattr(server, "_SESSION_TOKEN", "c" * 43)
    client = TestClient(server.app, base_url="http://127.0.0.1", client=("127.0.0.1", 9120))

    denied = client.post("/webapp/local-session", headers={"Origin": "http://evil.example"})

    assert denied.status_code == 403
    assert "c" * 43 not in denied.text


def test_a_gated_bind_does_not_hand_out_the_session(monkeypatch):
    from hermes_cli import web_server as server

    monkeypatch.setattr(server.app.state, "ui_surface", "webapp", raising=False)
    monkeypatch.setattr(server.app.state, "auth_required", True, raising=False)
    monkeypatch.setattr(server, "_SESSION_TOKEN", "d" * 43)
    client = TestClient(server.app, base_url="http://127.0.0.1", client=("127.0.0.1", 9120))

    denied = client.post("/webapp/local-session", headers={"Origin": "http://127.0.0.1"})

    assert "d" * 43 not in denied.text
