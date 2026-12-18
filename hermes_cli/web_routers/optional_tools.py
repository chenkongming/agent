"""Optional tools the desktop installer leaves out, offered once the app is open.

ffmpeg, Chromium and Windows PortableGit stay out of the sealed payload. This
route lets the desktop install just those, one at a time, without blocking the
event loop on the download. Anything else is 404 — this is not a general
``hermes pm install`` endpoint.
"""
from __future__ import annotations

import logging
import shutil
import threading
from typing import Callable

from fastapi import APIRouter, HTTPException
from starlette.concurrency import run_in_threadpool

logger = logging.getLogger(__name__)

router = APIRouter()

PROMPT_TOOLS = ("ffmpeg", "chromium", "git")


def prompt_rows(installed: dict[str, bool], jobs: dict[str, dict]) -> list[dict]:
    rows = []
    for name in PROMPT_TOOLS:
        present = bool(installed.get(name))
        job = jobs.get(name) or {}
        status = "done" if present else str(job.get("status") or "idle")
        error = "" if present else str(job.get("error") or "")
        rows.append({
            "id": name,
            "installed": present or status == "done",
            "status": status,
            "error": error,
        })
    return rows


class PromptInstalls:
    """One install at a time. State lives in the gateway process."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, dict] = {}

    def snapshot(self, installed_fn: Callable[[str], bool]) -> dict:
        installed = {name: bool(installed_fn(name)) for name in PROMPT_TOOLS}
        with self._lock:
            jobs = {name: dict(job) for name, job in self._jobs.items()}
        return {"tools": prompt_rows(installed, jobs)}

    def begin(self, name: str, installed: bool) -> str:
        """``missing`` | ``done`` | ``running`` | ``busy`` | ``started``."""
        if name not in PROMPT_TOOLS:
            return "missing"
        if installed:
            return "done"
        with self._lock:
            current = self._jobs.get(name) or {}
            if current.get("status") == "running":
                return "running"
            if any(job.get("status") == "running" for job in self._jobs.values()):
                return "busy"
            self._jobs[name] = {"status": "running", "error": ""}
            return "started"

    def finish(self, name: str, error: str = "") -> None:
        with self._lock:
            self._jobs[name] = {
                "status": "error" if error else "done",
                "error": error,
            }


_installs = PromptInstalls()


def _installed(name: str) -> bool:
    from pm.install import is_installed

    if is_installed(name):
        return True
    # Desktop leaves PortableGit out; a system Git on PATH is enough.
    return name == "git" and shutil.which("git") is not None


def _ensure(name: str) -> None:
    from pm.install import ensure

    ensure(name, explicit=True)


def _run_install(name: str) -> None:
    try:
        _ensure(name)
    except Exception as exc:  # health: allow BLE001 -- the worker records the failure for the dialog instead of dying
        logger.exception("optional tool %s failed", name)
        _installs.finish(name, str(exc))
        return
    _installs.finish(name)


def _start(name: str) -> dict:
    decision = _installs.begin(name, _installed(name))
    if decision == "missing":
        raise HTTPException(status_code=404, detail="unknown optional tool")
    if decision == "busy":
        raise HTTPException(status_code=409, detail="another optional tool is already installing")
    if decision == "started":
        from agent.memory_provider import spawn_context_thread

        spawn_context_thread(_run_install, name=f"optional-tool-{name}", args=(name,)).start()
    return _installs.snapshot(_installed)


@router.get("/api/optional-tools")
async def list_optional_tools() -> dict:
    return await run_in_threadpool(_installs.snapshot, _installed)


@router.post("/api/optional-tools/{name}/install")
async def install_optional_tool(name: str) -> dict:
    return await run_in_threadpool(_start, name)
