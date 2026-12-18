"""The desktop launch prompt may only install the tools the payload left out."""
from hermes_cli.web_routers.optional_tools import PromptInstalls, prompt_rows


def test_prompt_rows_mark_an_installed_tool_done():
    rows = {row["id"]: row for row in prompt_rows(
        {"ffmpeg": True, "chromium": False, "git": True},
        {"chromium": {"status": "error", "error": "disk full"}},
    )}
    assert rows["ffmpeg"] == {"id": "ffmpeg", "installed": True, "status": "done", "error": ""}
    assert rows["git"]["installed"] is True
    assert rows["chromium"]["installed"] is False
    assert rows["chromium"]["status"] == "error"
    assert rows["chromium"]["error"] == "disk full"


def test_prompt_installs_one_tool_at_a_time_and_rejects_unknown_names():
    installs = PromptInstalls()
    assert installs.begin("gh", False) == "missing"
    assert installs.begin("ffmpeg", True) == "done"
    assert installs.begin("ffmpeg", False) == "started"
    assert installs.begin("ffmpeg", False) == "running"
    assert installs.begin("chromium", False) == "busy"
    installs.finish("ffmpeg", "mirror down")
    snapshot = installs.snapshot(lambda name: False)
    chromium = next(row for row in snapshot["tools"] if row["id"] == "chromium")
    ffmpeg = next(row for row in snapshot["tools"] if row["id"] == "ffmpeg")
    assert chromium["status"] == "idle"
    assert ffmpeg["status"] == "error"
    assert ffmpeg["error"] == "mirror down"
    assert installs.begin("chromium", False) == "started"
