"""Server-side decision data for desktop auto updates.

The desktop no longer decides from a static ``latest.yml`` when
``updates.desktop_update_check_url`` is configured: it reports its version,
channel, platform and architecture, and this module chooses the release the
configured webapp publishes. The download itself stays in electron-updater so
sha512 verification and the NSIS silent install keep their existing behaviour.
"""
from __future__ import annotations

import ipaddress
from typing import Any, Mapping
from urllib.parse import urlsplit

from packaging.version import InvalidVersion, Version

RELEASES_KEY = "desktop_update_releases"
_PLATFORMS = frozenset({"darwin", "linux", "win32"})
_CHANNELS = frozenset({"stable", "canary", "beta"})


def _mapping(value: Any, label: str) -> Mapping[str, Any]:
    if not isinstance(value, Mapping):
        raise ValueError(f"{label} 必须是对象")
    return value


def _field(item: Mapping[str, Any], *names: str) -> Any:
    for name in names:
        if name in item:
            return item[name]
    return None


def normalize_channel(value: Any) -> str:
    """Map electron-updater's `latest` to the release channel name used in config."""
    channel = str(value or "").strip().lower()
    if channel in {"", "latest"}:
        return "stable"
    if channel not in _CHANNELS:
        raise ValueError("不支持的更新渠道")
    return channel


def normalize_platform(value: Any) -> str:
    platform = str(value or "").strip().lower()
    if platform == "windows":
        platform = "win32"
    if platform not in _PLATFORMS:
        raise ValueError("不支持的更新平台")
    return platform


def normalize_arch(value: Any) -> str:
    arch = str(value or "").strip().lower()
    if arch in {"", "amd64", "x86_64"}:
        return "x64"
    if arch == "aarch64":
        return "arm64"
    if arch not in {"x64", "arm64", "ia32"}:
        raise ValueError("不支持的更新架构")
    return arch


def _version(value: Any, label: str) -> Version:
    raw = str(value or "").strip()
    try:
        return Version(raw)
    except InvalidVersion:
        raise ValueError(f"{label} 不是有效版本号") from None


def _assert_download_url(value: Any) -> str:
    """Accept HTTPS anywhere and plain HTTP only on loopback/RFC1918 literals.

    A desktop client follows this URL without a browser warning, so a public
    plaintext URL would let any on-path device replace the installer.
    """
    raw = str(value or "").strip()
    if not raw:
        raise ValueError("更新配置缺少 download_url")
    parsed = urlsplit(raw)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("更新包地址必须是 http(s) URL")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("更新包地址不能包含凭据、查询串或片段")
    if parsed.scheme == "https":
        return raw

    host = parsed.hostname.lower()
    if host == "localhost" or host.endswith(".localhost"):
        return raw
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        raise ValueError("非 HTTPS 更新包地址必须使用回环或内网 IP") from None
    if not (address.is_loopback or address.is_private):
        raise ValueError("非 HTTPS 更新包地址必须使用回环或内网 IP")
    return raw


def _no_update(reason: str) -> dict[str, Any]:
    return {"updateAvailable": False, "reason": reason}


def decide_desktop_update(config: Mapping[str, Any], request: Mapping[str, Any]) -> dict[str, Any]:
    """Choose the newest eligible release for one desktop check request.

    ``config`` is the webapp's merged config (``load_config()``). ``request`` is
    the camelCase payload sent by the Electron client. Bad client input raises
    ``ValueError``; a missing/paused publication is simply reported as no update.
    """
    current = _version(_field(request, "currentVersion", "current_version"), "当前版本")
    channel = normalize_channel(_field(request, "channel"))
    platform = normalize_platform(_field(request, "platform"))
    arch = normalize_arch(_field(request, "arch"))

    updates = _mapping(config.get("updates") or {}, "updates")
    releases = updates.get(RELEASES_KEY) or []
    if not isinstance(releases, list):
        raise ValueError(f"updates.{RELEASES_KEY} 必须是列表")

    eligible: list[tuple[Version, Mapping[str, Any]]] = []
    for index, raw in enumerate(releases):
        item = _mapping(raw, f"{RELEASES_KEY}[{index}]")
        if item.get("enabled") is False:
            continue
        if normalize_channel(_field(item, "channel")) != channel:
            continue
        if normalize_platform(_field(item, "platform")) != platform:
            continue
        if normalize_arch(_field(item, "arch")) != arch:
            continue
        eligible.append((_version(_field(item, "version"), f"{RELEASES_KEY}[{index}].version"), item))

    newer = [(version, item) for version, item in eligible if version > current]
    if not newer:
        return _no_update("up_to_date" if eligible else "no_eligible_release")

    version, item = max(newer, key=lambda pair: pair[0])
    sha512 = str(_field(item, "sha512", "sha_512") or "").strip()
    if not sha512:
        raise ValueError("更新配置缺少 sha512")
    raw_size = _field(item, "size")
    if raw_size is not None and (not isinstance(raw_size, int) or isinstance(raw_size, bool) or raw_size <= 0):
        raise ValueError("更新配置 size 必须是正整数")
    mandatory = _field(item, "mandatory", "force") is True

    decision: dict[str, Any] = {
        "updateAvailable": True,
        "targetVersion": str(version),
        "downloadUrl": _assert_download_url(_field(item, "download_url", "downloadUrl")),
        "sha512": sha512,
        "mandatory": mandatory,
        "reason": "newer_release",
    }
    if raw_size is not None:
        decision["size"] = raw_size
    for config_key, wire_key in (
        ("blockmap_url", "blockmapUrl"),
        ("release_notes", "releaseNotes"),
    ):
        value = _field(item, config_key, wire_key)
        if isinstance(value, str) and value.strip():
            decision[wire_key] = value.strip()
    return decision
