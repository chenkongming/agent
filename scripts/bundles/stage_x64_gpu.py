"""Stage the payload's GPU engines and the floor builder's bootstrap on Ubuntu 24.04."""
from pathlib import Path
import platform

import pm
from pm.build_operations import verified_tools
from pm.paths import lockfile_path
from scripts.ci.setup_toolchain import file_commands


def _x64_gpu_tools() -> list[str]:
    """Every locked package whose linux-x64 build needs a newer glibc than the x64 builder.

    The GPU engines are staged here rather than by ``_bundle_package_names``: they ship on
    demand in the desktop payload, but a payload builder on the older x64 userland cannot run
    them, so this job installs them on Ubuntu 24.04 and hands the verified store to the build.
    """
    names = [name for name in pm.Lockfile(lockfile_path()).names()
             if pm.get_package(name).minimum_glibc.get("linux-x64") is not None]
    if not names:
        raise ValueError("no linux-x64 packages declare a glibc floor above the builder")
    return names


def main() -> None:
    os_release = platform.freedesktop_os_release()
    if (pm.current_target(), os_release.get("ID"), os_release.get("VERSION_ID")) != ("linux-x64", "ubuntu", "24.04"):
        raise ValueError("GPU preparation requires native x64 Ubuntu 24.04")
    root = Path.cwd() / "apps/desktop/build/agent-payload/tools"
    bootstrap = Path.cwd() / ".build/x64-bootstrap"
    for store in (root, bootstrap):
        if store != store.resolve() or store.exists():
            raise ValueError(f"x64 preparation requires a fresh job-local store: {store}")
    pm.prepare_tools(_x64_gpu_tools(), out=root, target="linux-x64")
    # Jammy's system Python cannot apply PM's tar extraction filter to its own replacement.
    pm.prepare_tools(["python"], out=bootstrap, target="linux-x64")
    python = verified_tools(["python"], source_store=bootstrap, target="linux-x64").entries["python"].binary
    if python is None:
        raise ValueError("PM did not stage an x64 bootstrap interpreter")
    file_commands("GITHUB_ENV", {"X64_BOOTSTRAP_PYTHON": python})


if __name__ == "__main__":
    main()
