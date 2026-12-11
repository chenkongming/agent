"""中能拾贝登录代理：地址拼接、与平台一致的口令加密、以及刷新闭环。"""

import json
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import serialization
from fastapi import HTTPException

from hermes_cli.web_routers import shibei_auth
from hermes_cli.web_routers.shibei_auth import (
    ShibeiRefresh,
    api_url,
    encrypt_secret,
    shibei_refresh,
)


def test_api_url_keeps_the_api_prefix_once():
    base = "http://192.168.7.43:8084/api"
    assert api_url(base, "/getSysConfig") == "http://192.168.7.43:8084/api/getSysConfig"
    assert api_url(base, "/oauth/token") == "http://192.168.7.43:8084/api/oauth/token"
    assert api_url(base, "/api/oauth/token") == "http://192.168.7.43:8084/api/oauth/token"
    assert api_url(base, "http://example.test/oauth/token") == "http://example.test/oauth/token"
    assert api_url(base, "/user") == "http://192.168.7.43:8084/api/user"
    assert api_url(base, "/org/MicroAppService/queryList") == (
        "http://192.168.7.43:8084/api/org/MicroAppService/queryList"
    )


def test_rsa_secret_uses_the_platform_prefix():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    ).decode()
    sealed = encrypt_secret("rsa", "secret", {"rsaPublicKey": pem})
    assert sealed.startswith("rsa")
    assert sealed != "secret"


BASE = "http://192.168.7.43:8084/api"


def _patch_platform(monkeypatch, status, payload):
    """Stub the platform round-trip: sysconfig, then the token endpoint's status."""
    monkeypatch.setattr(shibei_auth, "_sys_config", lambda base: {"oauth2Url": "/oauth/token"})
    monkeypatch.setattr(
        shibei_auth, "_post_form_status", lambda url, fields: (status, payload)
    )


def test_refresh_returns_the_new_pair(monkeypatch):
    _patch_platform(monkeypatch, 200, {"access_token": "new-access", "refresh_token": "new-refresh"})

    result = shibei_refresh(ShibeiRefresh(baseUrl=BASE, refreshToken="old-refresh"))

    assert result == {"accessToken": "new-access", "refreshToken": "new-refresh"}


def test_refresh_keeps_the_sent_token_when_platform_does_not_rotate(monkeypatch):
    _patch_platform(monkeypatch, 200, {"access_token": "new-access"})

    result = shibei_refresh(ShibeiRefresh(baseUrl=BASE, refreshToken="old-refresh"))

    assert result == {"accessToken": "new-access", "refreshToken": "old-refresh"}


def test_refresh_rejects_a_lapsed_token_with_401(monkeypatch):
    _patch_platform(monkeypatch, 400, {"error": "invalid_grant"})

    with pytest.raises(HTTPException) as caught:
        shibei_refresh(ShibeiRefresh(baseUrl=BASE, refreshToken="stale"))

    assert caught.value.status_code == 401


def test_refresh_missing_token_is_401_without_calling_the_platform(monkeypatch):
    def explode(*_args, **_kwargs):
        raise AssertionError("platform must not be called without a refresh token")

    monkeypatch.setattr(shibei_auth, "_sys_config", explode)

    with pytest.raises(HTTPException) as caught:
        shibei_refresh(ShibeiRefresh(baseUrl=BASE, refreshToken="   "))

    assert caught.value.status_code == 401


def test_refresh_platform_fault_stays_502_so_the_session_survives(monkeypatch):
    _patch_platform(monkeypatch, 503, {"message": "busy"})

    with pytest.raises(HTTPException) as caught:
        shibei_refresh(ShibeiRefresh(baseUrl=BASE, refreshToken="still-good"))

    # A 502 tells the desktop "platform is down, keep the session"; only 401 signs out.
    assert caught.value.status_code == 502


def test_refresh_without_an_access_token_is_401(monkeypatch):
    _patch_platform(monkeypatch, 200, {"token_type": "bearer"})

    with pytest.raises(HTTPException) as caught:
        shibei_refresh(ShibeiRefresh(baseUrl=BASE, refreshToken="old-refresh"))

    assert caught.value.status_code == 401


def test_platform_call_bypasses_a_broken_proxy(monkeypatch):
    """End-to-end: with a dead proxy in env, a platform POST still reaches its target.

    Regression for Errno 10061: urllib.request.urlopen reads HTTP_PROXY/HTTPS_PROXY/
    ALL_PROXY. On a machine with a proxy but no NO_PROXY entry for 192.168.*, every
    platform call went to the proxy and failed, though the account/password were fine.
    The gateway's dedicated opener (ProxyHandler({})) must ignore those env vars and
    connect straight to the platform.
    """
    received = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            received["body"] = self.rfile.read(length)
            payload = b'{"ok": true}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *_args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        # A proxy pointing at a closed port: any request routed through it fails.
        for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
            monkeypatch.setenv(name, "http://127.0.0.1:1")
        url = f"http://127.0.0.1:{server.server_port}/api/getSysConfig"
        assert shibei_auth._post_json(url, {"appId": "llmaip"}) == {"ok": True}
        assert json.loads(received["body"]) == {"appId": "llmaip"}
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
