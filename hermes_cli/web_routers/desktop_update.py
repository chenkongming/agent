"""Desktop auto-update decision endpoint on the existing webapp server.

This is intentionally public and read-only: it returns only the release metadata
the administrator configured in ``updates.desktop_update_releases``. The client
still downloads and verifies the installer through electron-updater, so no
credentials are needed here (a desktop may check for updates before sign-in).
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from hermes_cli.config import load_config
from hermes_cli.desktop_update_feed import decide_desktop_update

router = APIRouter()


class DesktopUpdateCheckRequest(BaseModel):
    currentVersion: str = Field(min_length=1, max_length=64)
    channel: str = "stable"
    platform: str = "win32"
    arch: str = ""
    installId: str | None = Field(default=None, max_length=128)

    model_config = {"populate_by_name": True}


@router.post("/api/update/check")
async def check_desktop_update(payload: DesktopUpdateCheckRequest) -> dict[str, Any]:
    try:
        config = await run_in_threadpool(load_config)
        return decide_desktop_update(config, payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
