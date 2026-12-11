"""中能拾贝（jxtech）账号密码登录，供浏览器页面在本机网关后调用。

协议与 llmaip-web 的平台登录一致：``getSysConfig``、验证码、RSA/AES 加密后向
``/oauth/token`` 换 access token。平台地址由页面传入，网关只代发，避免浏览器跨域。
"""

from __future__ import annotations

import base64
import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()

_APP_ID = "llmaip"
_APP_NAME = "智能分析高级应用集成平台"
_TIMEOUT = 20

# 拾贝平台在内网（192.168.*）。机器若配了系统代理而 NO_PROXY 未覆盖内网网段，
# urllib 会把请求发给代理，代理连不上内网 → Errno 10061（WSAECONNREFUSED），
# 表现为 challenge/login 全部 502，但账号密码其实没错。
# 本模块是本机网关代发到内网平台，必须直连，因此用一个显式禁用代理的 opener，
# 不受 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY 等环境变量影响，也不污染其他模块。
_PLATFORM_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class ShibeiChallenge(BaseModel):
    base_url: str = Field(alias="baseUrl")

    model_config = {"populate_by_name": True}


class ShibeiLogin(BaseModel):
    base_url: str = Field(alias="baseUrl")
    account: str
    password: str
    uid: str = ""
    code: str = ""

    model_config = {"populate_by_name": True}


class ShibeiRefresh(BaseModel):
    """A lapsed session: the refresh token the platform issued at sign-in."""

    base_url: str = Field(alias="baseUrl")
    refresh_token: str = Field(alias="refreshToken")

    model_config = {"populate_by_name": True}


class ShibeiAuthorized(BaseModel):
    """A signed-in session's credentials, for calls that only the platform token can answer."""

    base_url: str = Field(alias="baseUrl")
    access_token: str = Field(alias="accessToken")

    model_config = {"populate_by_name": True}


class ShibeiAvatar(ShibeiAuthorized):
    """Photo request. `file_id` is the `userImageUrl` value from `/user`."""

    file_id: str = Field(alias="fileId")

    model_config = {"populate_by_name": True}


def api_url(base: str, path: str) -> str:
    """Join a platform API root with a path the sysconfig names."""
    root = base.strip().rstrip("/")
    if not root.startswith(("http://", "https://")):
        raise ValueError("平台地址必须以 http:// 或 https:// 开头")
    target = path.strip()
    if target.startswith(("http://", "https://")):
        return target
    if not target.startswith("/"):
        target = "/" + target
    if target.startswith("/api/") or target == "/api":
        origin = root[: root.rfind("/api")] if root.endswith("/api") or "/api/" in root else root
        return origin.rstrip("/") + target
    return root + target


def _post_json(url: str, payload: dict[str, Any]) -> Any:
    body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url, data=body, headers={"Content-Type": "application/json", "Accept": "application/json"}, method="POST"
    )
    return _read(request)


def _post_empty(url: str) -> Any:
    request = urllib.request.Request(url, data=b"", headers={"Accept": "application/json"}, method="POST")
    return _read(request)


def _authorized_get(url: str, token: str) -> Any:
    """GET a platform route with the same bearer header the 拾贝 web app sends."""
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "Authorization": f"bearer {token}",
            "JxudpAppId": _APP_ID,
        },
        method="GET",
    )
    return _read(request)


def _unwrap(payload: Any) -> Any:
    """Use a ``data`` envelope when the body is not itself the user record."""
    if isinstance(payload, dict) and "data" in payload and not any(
        key in payload for key in ("userId", "userFullName", "userAccount")
    ):
        return payload["data"]
    return payload


def _profile(base: str, token: str) -> tuple[Any, Any]:
    """User record from ``/user``, tenant list from ``/org/MicroAppService/queryList``."""
    user = _unwrap(_authorized_get(api_url(base, "/user"), token))
    tenants = _unwrap(_authorized_get(api_url(base, "/org/MicroAppService/queryList"), token))
    return user, tenants


def _post_form(url: str, fields: dict[str, str]) -> Any:
    body = urllib.parse.urlencode(fields).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    return _read(request)


def _read(request: urllib.request.Request) -> Any:
    try:
        with _PLATFORM_OPENER.open(request, timeout=_TIMEOUT) as response:
            raw = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        # A 401 is the platform saying the access token lapsed. The desktop treats
        # it as the signal to refresh once and retry, so it must not be flattened
        # into the 502 every other platform failure becomes.
        if exc.code == 401:
            raise HTTPException(status_code=401, detail=_error_text(detail) or "平台令牌已失效") from exc
        raise HTTPException(status_code=502, detail=_error_text(detail) or f"平台返回 HTTP {exc.code}") from exc
    except urllib.error.URLError as exc:
        raise HTTPException(status_code=502, detail=f"无法连接平台：{exc.reason}") from exc
    if not raw:
        return {}
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=502, detail="平台返回的不是 JSON") from exc


def _error_text(raw: str) -> str:
    try:
        body = json.loads(raw)
    except json.JSONDecodeError:
        return raw.strip()[:300]
    if isinstance(body, dict):
        for key in ("message", "error_description", "error", "msg"):
            value = body.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
    return raw.strip()[:300]


def _field(payload: Any, *names: str) -> Any:
    if not isinstance(payload, dict):
        return None
    for name in names:
        if payload.get(name) not in (None, ""):
            return payload[name]
    nested = payload.get("data")
    if isinstance(nested, dict) and nested is not payload:
        return _field(nested, *names)
    return None


def _public_key(material: str):
    text = material.strip()
    if "BEGIN" not in text:
        body = "".join(text.split())
        lines = [body[i : i + 64] for i in range(0, len(body), 64)]
        text = "-----BEGIN PUBLIC KEY-----\n" + "\n".join(lines) + "\n-----END PUBLIC KEY-----\n"
    return serialization.load_pem_public_key(text.encode("utf-8"))


def encrypt_secret(kind: str, secret: str, config: dict[str, Any]) -> str:
    """Match jxtech login: ``rsa`` + PKCS1, or ``aes`` + CBC, else the raw secret."""
    mode = str(kind or "").lower()
    if mode == "rsa":
        key_text = str(_field(config, "rsaPublicKey", "rsa_public_key") or "")
        if not key_text:
            return secret
        cipher = _public_key(key_text).encrypt(secret.encode("utf-8"), padding.PKCS1v15())
        return "rsa" + base64.b64encode(cipher).decode("ascii")
    if mode == "aes":
        key = bytes.fromhex(str(_field(config, "aeskey", "aesKey") or ""))
        iv = bytes.fromhex(str(_field(config, "aesiv", "aesIv") or ""))
        pad = 16 - (len(secret.encode("utf-8")) % 16)
        data = secret.encode("utf-8") + bytes([pad]) * pad
        encryptor = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
        out = encryptor.update(data) + encryptor.finalize()
        return "aes" + base64.b64encode(out).decode("ascii")
    return secret


def _sys_config(base: str) -> dict[str, Any]:
    payload = _post_json(
        api_url(base, "/getSysConfig"),
        {
            "appId": _APP_ID,
            "appName": _APP_NAME,
            "appDesc": _APP_NAME,
            "appBusComps": ["org", "mcs"],
            "clientSecret": "password",
        },
    )
    if not isinstance(payload, dict):
        raise HTTPException(status_code=502, detail="平台系统配置无效")
    nested = payload.get("data")
    return nested if isinstance(nested, dict) and "oauth2Url" not in payload and "oauth2-url" not in payload else payload


def _captcha_on(config: dict[str, Any]) -> bool:
    flag = _field(config, "randomCode", "random_code")
    return bool(flag) and str(flag).lower() != "false"


def _oauth_context(config: dict[str, Any]) -> str:
    url = str(_field(config, "oauth2Url", "oauth2_url") or "/oauth/token")
    context = url.replace("/oauth/token", "")
    if context.startswith("http"):
        parsed = urllib.parse.urlsplit(context)
        return parsed.path or ""
    return context


@router.post("/api/shibei/challenge")
def shibei_challenge(body: ShibeiChallenge) -> dict[str, Any]:
    try:
        config = _sys_config(body.base_url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    captcha = None
    if _captcha_on(config):
        context = _oauth_context(config)
        drawn = _post_empty(api_url(body.base_url, f"{context}/drawVueRand"))
        captcha = {
            "uid": str(_field(drawn, "uid") or ""),
            "image": str(_field(drawn, "imgbase64", "imgBase64") or ""),
        }
    return {"captcha": captcha}


@router.post("/api/shibei/login")
def shibei_login(body: ShibeiLogin) -> dict[str, Any]:
    account = body.account.strip()
    if not account or not body.password:
        raise HTTPException(status_code=400, detail="请填写账号和密码")
    try:
        config = _sys_config(body.base_url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if _captcha_on(config):
        if not body.uid or not body.code.strip():
            raise HTTPException(status_code=400, detail="请填写验证码")
        context = _oauth_context(config)
        _post_json(api_url(body.base_url, f"{context}/checkVueRand"), {"uid": body.uid, "rand": body.code.strip()})
    kind = str(_field(config, "encriptType", "encript_type") or "")
    token_url = api_url(body.base_url, str(_field(config, "oauth2Url", "oauth2_url") or "/oauth/token"))
    token = _post_form(
        token_url,
        {
            "client_id": _APP_ID,
            "client_secret": "password",
            "grant_type": "password",
            "username": encrypt_secret(kind, account, config),
            "password": encrypt_secret(kind, body.password, config),
            "locale": "zh-cn",
        },
    )
    if not isinstance(token, dict):
        raise HTTPException(status_code=502, detail="平台登录响应无效")
    access = str(_field(token, "access_token", "accessToken") or "")
    if not access:
        raise HTTPException(status_code=502, detail=_error_text(json.dumps(token)) or "登录失败")
    user, tenants = _profile(body.base_url, access)
    record = user if isinstance(user, dict) else {}
    name = str(
        _field(record, "userFullName", "userAccount")
        or _field(token, "userFullName", "user_full_name", "username")
        or account
    )
    return {
        "account": account,
        "accessToken": access,
        "refreshToken": str(_field(token, "refresh_token", "refreshToken") or ""),
        "name": name,
        "user": record,
        "tenants": tenants if isinstance(tenants, list) else [],
    }


def _post_form_status(url: str, fields: dict[str, str]) -> tuple[int, Any]:
    """POST a form and hand back the platform's status instead of raising on 4xx.

    The refresh path must tell a rejected refresh token (4xx → sign out) apart from
    an unreachable platform (transport error → keep the session), and ``_read``
    flattens both into one exception, so it cannot be reused here.
    """
    body = urllib.parse.urlencode(fields).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    try:
        with _PLATFORM_OPENER.open(request, timeout=_TIMEOUT) as response:
            raw = response.read().decode("utf-8", errors="replace")
            status = int(getattr(response, "status", 200) or 200)
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        status = exc.code
    except urllib.error.URLError as exc:
        raise HTTPException(status_code=502, detail=f"无法连接平台：{exc.reason}") from exc
    if not raw:
        return status, {}
    try:
        return status, json.loads(raw)
    except json.JSONDecodeError:
        return status, {}


@router.post("/api/shibei/refresh")
def shibei_refresh(body: ShibeiRefresh) -> dict[str, Any]:
    """Exchange a refresh token for a fresh pair, the way llmaip-web's interceptor does.

    Mirrors the platform's own refresh call: the same ``client_id``/``client_secret``
    the sign-in used, with ``grant_type=refresh_token``. A rejected refresh token is a
    terminal 401 — the desktop drops the session and shows sign-in again.
    """
    refresh = body.refresh_token.strip()
    if not refresh:
        raise HTTPException(status_code=401, detail="登录已失效，请重新登录")
    try:
        config = _sys_config(body.base_url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    token_url = api_url(body.base_url, str(_field(config, "oauth2Url", "oauth2_url") or "/oauth/token"))
    status, token = _post_form_status(
        token_url,
        {
            "client_id": _APP_ID,
            "client_secret": "password",
            "grant_type": "refresh_token",
            "refresh_token": refresh,
        },
    )
    access = str(_field(token, "access_token", "accessToken") or "") if isinstance(token, dict) else ""
    if status >= 500:
        # Platform fault, not a dead session: keep the caller signed in and let the
        # renderer retry rather than kicking it to the login screen.
        raise HTTPException(status_code=502, detail=_error_text(json.dumps(token)) or f"平台返回 HTTP {status}")
    if status >= 400 or not access:
        raise HTTPException(
            status_code=401,
            detail=_error_text(json.dumps(token)) or "登录已失效，请重新登录",
        )
    next_refresh = str(_field(token, "refresh_token", "refreshToken") or "")
    return {
        "accessToken": access,
        # The platform may keep the same refresh token; fall back to the one we sent.
        "refreshToken": next_refresh or refresh,
    }


def _authorized_bytes(url: str, token: str) -> bytes:
    """GET a binary platform route with the same headers `_authorized_get` uses."""
    request = urllib.request.Request(
        url,
        headers={"Accept": "*/*", "Authorization": f"bearer {token}", "JxudpAppId": _APP_ID},
        method="GET",
    )
    try:
        with _PLATFORM_OPENER.open(request, timeout=_TIMEOUT) as response:
            return response.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        if exc.code == 401:
            raise HTTPException(status_code=401, detail=_error_text(detail) or "平台令牌已失效") from exc
        raise HTTPException(status_code=502, detail=_error_text(detail) or f"平台返回 HTTP {exc.code}") from exc
    except urllib.error.URLError as exc:
        raise HTTPException(status_code=502, detail=f"无法连接平台：{exc.reason}") from exc


@router.post("/api/shibei/profile")
def shibei_profile(body: ShibeiAuthorized) -> dict[str, Any]:
    """Live profile for the Personal info dialog: user record + space permissions.

    The login response carries a snapshot of `/user`, but the space list it reads
    is the older `/org/MicroAppService/queryList`. Personal info answers from the
    platform's own endpoints so a tenant added after sign-in still shows up.
    """
    try:
        user = _unwrap(_authorized_get(api_url(body.base_url, "/user"), body.access_token))
        tenants = _unwrap(
            _authorized_get(
                api_url(body.base_url, "/api/kbflow/api/v1/kb_tenant/getUserTenantList"),
                body.access_token,
            )
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"user": user, "tenants": tenants}


_AVATAR_PATH = "/org/FileAttachmentService/downloadFile"


@router.post("/api/shibei/avatar")
def shibei_avatar(body: ShibeiAvatar) -> dict[str, str]:
    """The signed-in user's photo as a data URL, for the rail's avatar.

    `userImageUrl` is a file id, not a URL. The platform serves the bytes from
    FileAttachmentService behind the same bearer token, and an `<img>` cannot
    send that header — so proxy the download and hand back a data URL.
    """
    file_id = body.file_id.strip()
    if not file_id:
        return {"image": ""}
    url = api_url(body.base_url, f"{_AVATAR_PATH}?fileId={urllib.parse.quote(file_id, safe='')}")
    raw = _authorized_bytes(url, body.access_token)
    if not raw:
        return {"image": ""}
    # The service normally returns raw image bytes; tolerate a JSON envelope with
    # base64 too so either platform shape renders.
    content_type = "image/png"
    try:
        decoded = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        encoded = base64.b64encode(raw).decode("ascii")
    else:
        encoded = str(_field(decoded, "data", "image", "fileContent", "content") or "")
        content_type = str(_field(decoded, "contentType", "type") or content_type)
    return {"image": f"data:{content_type};base64,{encoded}" if encoded else ""}
