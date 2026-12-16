from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from hermes_cli.dashboard_auth.public_paths import PUBLIC_API_PATHS
from hermes_cli.desktop_update_feed import decide_desktop_update
from hermes_cli.web_routers import desktop_update as route_module


def config_with(*releases: dict) -> dict:
    return {"updates": {"desktop_update_releases": list(releases)}}


def release(version: str, **overrides: object) -> dict:
    item = {
        "version": version,
        "channel": "stable",
        "platform": "win32",
        "arch": "x64",
        "download_url": "http://192.168.7.43:9119/releases/setup.exe",
        "sha512": "QUJD",
        "size": 12345,
    }
    item.update(overrides)
    return item


REQUEST = {
    "currentVersion": "1.0.0",
    "channel": "stable",
    "platform": "win32",
    "arch": "x64",
}


def test_no_published_release_reports_no_update():
    assert decide_desktop_update(config_with(), REQUEST) == {
        "updateAvailable": False,
        "reason": "no_eligible_release",
    }


def test_selects_newest_matching_release_and_maps_wire_fields():
    decision = decide_desktop_update(
        config_with(
            release("1.0.0"),
            release("1.2.0", enabled=False, release_notes="skip"),
            release("1.1.0", release_notes="修复更新提示"),
            release("1.3.0", channel="canary"),
            release("1.4.0", platform="darwin"),
        ),
        REQUEST,
    )

    assert decision["updateAvailable"] is True
    assert decision["targetVersion"] == "1.1.0"
    assert decision["downloadUrl"] == "http://192.168.7.43:9119/releases/setup.exe"
    assert decision["releaseNotes"] == "修复更新提示"
    assert decision["sha512"] == "QUJD"
    assert decision["size"] == 12345
    assert decision["mandatory"] is False


def test_older_or_equal_release_reports_up_to_date():
    assert decide_desktop_update(config_with(release("1.0.0"), release("0.9.9")), REQUEST) == {
        "updateAvailable": False,
        "reason": "up_to_date",
    }


def test_public_http_download_url_is_rejected():
    with pytest.raises(ValueError, match="回环或内网"):
        decide_desktop_update(config_with(release("1.1.0", download_url="http://updates.example.com/setup.exe")), REQUEST)


def test_invalid_current_version_is_rejected():
    with pytest.raises(ValueError, match="当前版本"):
        decide_desktop_update(config_with(release("1.1.0")), {**REQUEST, "currentVersion": "not-a-version"})


def test_route_returns_decision_and_is_public(monkeypatch: pytest.MonkeyPatch):
    assert "/api/update/check" in PUBLIC_API_PATHS

    app = FastAPI()
    app.include_router(route_module.router)
    config = config_with(release("1.1.0", mandatory=True))

    monkeypatch.setattr(route_module, "load_config", lambda: config)
    with TestClient(app) as client:
        response = client.post("/api/update/check", json=REQUEST)

    assert response.status_code == 200
    assert response.json()["targetVersion"] == "1.1.0"
    assert response.json()["mandatory"] is True


def test_route_reports_bad_client_input():
    app = FastAPI()
    app.include_router(route_module.router)
    with TestClient(app) as client:
        response = client.post("/api/update/check", json={"currentVersion": ""})

    assert response.status_code == 422
