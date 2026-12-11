#!/usr/bin/env python3
"""Generate every brand asset from assets/brand-logo.png.

This replaces the old nous-girl generator: the single source of truth is the
shipped CEC / 中能拾贝 wordmark. Square surfaces letterbox the whole wordmark
on white; wide surfaces fit it without cropping; the docs wordmarks stay on
transparency so either navbar background works.

Usage (from repo root):
    python scripts/generate_brand_icons.py           # write
    python scripts/generate_brand_icons.py --check   # verify structure
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

LOGO_REL = "assets/brand-logo.png"
SQUARE_FILL = (255, 255, 255, 255)
ICON_SIZES = (16, 32, 64, 128, 256, 512, 1024)
APPX_SCALES = (100, 125, 150, 200, 400)
APPX_TARGET_SIZES = (16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256)
APPX_ALTFORMS = ("", "_altform-unplated", "_altform-lightunplated")
APPX_DIR = "apps/desktop/assets/appx"

MANIFEST = json.dumps(
    {
        "fill-specializations": [
            {"value": {"solid": "srgb:1.00000,1.00000,1.00000,1.00000"}},
            {"appearance": "dark", "value": {"solid": "srgb:0.05098,0.06667,0.09020,1.00000"}},
        ],
        "groups": [
            {
                "lighting": "individual",
                "specular": False,
                "translucency": {"enabled": False, "value": 0},
                "shadow": {"kind": "none", "opacity": 0},
                "blur-material": None,
                "layers": [
                    {
                        "name": "art",
                        "image-name-specializations": [
                            {"value": "art-light.png"},
                            {"appearance": "dark", "value": "art-dark.png"},
                        ],
                        "glass": False,
                        "hidden-specializations": [
                            {"value": False},
                            {"appearance": "tinted", "value": True},
                        ],
                    },
                    {
                        "name": "mono",
                        "image-name": "mono.png",
                        "glass": True,
                        "hidden-specializations": [
                            {"value": True},
                            {"appearance": "tinted", "value": False},
                        ],
                    },
                ],
            }
        ],
        "supported-platforms": {"squares": "shared"},
    },
    indent=2,
) + "\n"


def load_logo(source: Path) -> Image.Image:
    path = source / LOGO_REL
    if not path.is_file():
        raise FileNotFoundError(f"brand logo source missing: {path}")
    return Image.open(path).convert("RGBA")


def fit_logo(canvas: Image.Image, logo: Image.Image, *, width_ratio: float, height_ratio: float) -> None:
    max_w = max(1, round(canvas.width * width_ratio))
    max_h = max(1, round(canvas.height * height_ratio))
    scale = min(max_w / logo.width, max_h / logo.height)
    size = (max(1, round(logo.width * scale)), max(1, round(logo.height * scale)))
    art = logo.resize(size, Image.Resampling.LANCZOS)
    canvas.alpha_composite(art, ((canvas.width - size[0]) // 2, (canvas.height - size[1]) // 2))


def square_logo(logo: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), SQUARE_FILL)
    fit_logo(canvas, logo, width_ratio=0.88, height_ratio=0.72)
    return canvas


def wide_logo(logo: Image.Image, size: tuple[int, int]) -> Image.Image:
    canvas = Image.new("RGBA", size, SQUARE_FILL)
    fit_logo(canvas, logo, width_ratio=0.82, height_ratio=0.72)
    return canvas


def transparent_logo(logo: Image.Image, size: tuple[int, int]) -> Image.Image:
    canvas = Image.new("RGBA", size, (0, 0, 0, 0))
    fit_logo(canvas, logo, width_ratio=0.94, height_ratio=0.82)
    return canvas


def mono_layer(size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle(
        (0, 0, size - 1, size - 1),
        radius=max(1, round(size * 0.22)),
        fill=(255, 255, 255, 255),
    )
    return canvas


def save_png(image: Image.Image, buffer: io.BytesIO) -> None:
    image.save(buffer, format="PNG", optimize=True)


def save_ico(image: Image.Image, sizes: list[int], buffer: io.BytesIO) -> None:
    image.save(buffer, format="ICO", sizes=[(size, size) for size in sizes])


def save_icns(image: Image.Image, buffer: io.BytesIO) -> None:
    frames = [image.resize((size, size), Image.Resampling.LANCZOS) for size in ICON_SIZES]
    image.save(buffer, format="ICNS", append_images=frames[1:])


def svg_with_png(png: bytes, width: int, height: int) -> bytes:
    encoded = base64.b64encode(png).decode("ascii")
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}">'
        f'<image width="{width}" height="{height}" href="data:image/png;base64,{encoded}"/>'
        "</svg>\n"
    )
    return svg.encode("utf-8")


def target_bytes(logo: Image.Image, kind: str, arg: object) -> bytes:
    buffer = io.BytesIO()
    if kind == "square":
        save_png(square_logo(logo, int(arg)), buffer)
    elif kind == "wide":
        width, height = arg  # type: ignore[misc]
        save_png(wide_logo(logo, (int(width), int(height))), buffer)
    elif kind == "transparent":
        width, height = arg  # type: ignore[misc]
        save_png(transparent_logo(logo, (int(width), int(height))), buffer)
    elif kind == "mono":
        save_png(mono_layer(int(arg)), buffer)
    elif kind == "ico":
        sizes = list(arg)  # type: ignore[arg-type]
        save_ico(square_logo(logo, max(sizes)), sizes, buffer)
    elif kind == "icns":
        save_icns(square_logo(logo, 1024), buffer)
    elif kind == "svg":
        square_png = io.BytesIO()
        save_png(square_logo(logo, 1024), square_png)
        return svg_with_png(square_png.getvalue(), 1024, 1024)
    elif kind == "manifest":
        return MANIFEST.encode("utf-8")
    else:
        raise ValueError(f"unknown kind {kind!r}")
    return buffer.getvalue()


def appx_scaled(base: int, scale: int) -> int:
    return math.ceil(base * scale / 100 - 1e-9)


def appx_targets() -> list[tuple[str, str, object]]:
    targets: list[tuple[str, str, object]] = []
    for scale in APPX_SCALES:
        qualifier = "" if scale == 100 else f".scale-{scale}"
        targets.append((f"{APPX_DIR}/Square44x44Logo{qualifier}.png", "square", appx_scaled(44, scale)))
        targets.append((f"{APPX_DIR}/Square150x150Logo{qualifier}.png", "square", appx_scaled(150, scale)))
        targets.append((f"{APPX_DIR}/StoreLogo{qualifier}.png", "square", appx_scaled(50, scale)))
        targets.append(
            (
                f"{APPX_DIR}/Wide310x150Logo{qualifier}.png",
                "wide",
                (appx_scaled(310, scale), appx_scaled(150, scale)),
            )
        )
    for size in APPX_TARGET_SIZES:
        for suffix in APPX_ALTFORMS:
            targets.append((f"{APPX_DIR}/Square44x44Logo.targetsize-{size}{suffix}.png", "square", size))
    return targets


APPX_TARGETS = appx_targets()

TARGETS: list[tuple[str, str, object]] = [
    ("assets/icon-master.svg", "svg", None),
    ("assets/icon-master-dark.svg", "svg", None),
    ("apps/desktop/assets/icon.png", "square", 1024),
    ("apps/desktop/assets/icon.ico", "ico", [16, 24, 32, 48, 64, 128, 256]),
    ("apps/desktop/assets/icon.icns", "icns", None),
    ("apps/desktop/assets/icon-dark.png", "square", 1024),
    ("apps/desktop/assets/icon-dark.ico", "ico", [16, 24, 32, 48, 64, 128, 256]),
    ("apps/desktop/assets/icon-dark.icns", "icns", None),
    ("apps/desktop/packaging/dmg-volume.icns", "icns", None),
    ("apps/desktop/assets/icon.icon/icon.json", "manifest", None),
    ("apps/desktop/assets/icon.icon/Assets/art-light.png", "square", 1024),
    ("apps/desktop/assets/icon.icon/Assets/art-dark.png", "square", 1024),
    ("apps/desktop/assets/icon.icon/Assets/mono.png", "mono", 1024),
    *APPX_TARGETS,
    ("apps/desktop/public/apple-touch-icon.png", "square", 1024),
    ("apps/desktop/assets/icon-mac.png", "square", 1024),
    ("apps/desktop/public/nous-girl.png", "square", 256),
    ("apps/desktop/public/nous-girl-dark.png", "square", 256),
    ("apps/bootstrap-installer/src-tauri/icons/32x32.png", "square", 32),
    ("apps/bootstrap-installer/src-tauri/icons/128x128.png", "square", 128),
    ("apps/bootstrap-installer/src-tauri/icons/128x128@2x.png", "square", 256),
    ("apps/bootstrap-installer/src-tauri/icons/icon.ico", "ico", [16, 32, 64, 128, 256]),
    ("apps/bootstrap-installer/src-tauri/icons/icon.icns", "icns", None),
    ("apps/bootstrap-installer/src-tauri/icons/icon.icon/icon.json", "manifest", None),
    ("apps/bootstrap-installer/src-tauri/icons/icon.icon/Assets/art-light.png", "square", 1024),
    ("apps/bootstrap-installer/src-tauri/icons/icon.icon/Assets/art-dark.png", "square", 1024),
    ("apps/bootstrap-installer/src-tauri/icons/icon.icon/Assets/mono.png", "mono", 1024),
    ("apps/bootstrap-installer/public/nous-girl.png", "square", 256),
    ("apps/docs/public/img/logo.png", "transparent", (1772, 1799)),
    ("apps/docs/public/img/logo-dark.png", "transparent", (1772, 1799)),
    ("apps/docs/public/img/nous-logo.png", "square", 150),
    ("apps/docs/public/img/nous-logo-dark.png", "square", 150),
    ("apps/docs/public/img/favicon-16x16.png", "square", 16),
    ("apps/docs/public/img/favicon-32x32.png", "square", 32),
    ("apps/docs/public/img/apple-touch-icon.png", "square", 180),
    ("apps/docs/public/img/favicon.ico", "ico", [16, 32, 48]),
    ("apps/docs/public/img/favicon.svg", "svg", None),
    ("web/public/favicon.ico", "ico", [16, 32, 48]),
]

TEXT_KINDS = frozenset({"svg", "manifest"})


def ico_sizes(path: Path) -> list[int]:
    data = path.read_bytes()
    count = int.from_bytes(data[4:6], "little")
    sizes = []
    for index in range(count):
        entry = data[6 + index * 16 : 6 + (index + 1) * 16]
        sizes.append(entry[0] or 256)
    return sorted(set(sizes))


def expected(rel: str, kind: str, arg: object) -> tuple[str, tuple[int, int] | None, list[int] | None]:
    if kind == "square":
        return "PNG", (int(arg), int(arg)), None  # type: ignore[arg-type]
    if kind in ("wide", "transparent"):
        width, height = arg  # type: ignore[misc]
        return "PNG", (int(width), int(height)), None
    if kind == "mono":
        return "PNG", (int(arg), int(arg)), None  # type: ignore[arg-type]
    if kind == "ico":
        sizes = list(arg)  # type: ignore[arg-type]
        return "ICO", None, sizes
    if kind == "icns":
        return "ICNS", None, None
    raise ValueError(f"no structural expectation for {rel} ({kind})")


def cmd_write(source: Path, out: Path) -> int:
    logo = load_logo(source)
    written = 0
    for rel, kind, arg in TARGETS:
        path = out / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        data = target_bytes(logo, kind, arg)
        if not path.is_file() or path.read_bytes() != data:
            path.write_bytes(data)
            written += 1
    print(f"[write] {written}/{len(TARGETS)} assets refreshed")
    return 0


def cmd_check(source: Path, out: Path) -> int:
    logo = load_logo(source)
    problems: list[str] = []
    for rel, kind, arg in TARGETS:
        try:
            target_bytes(logo, kind, arg)
        except Exception as error:
            problems.append(f"{rel}: regenerate failed ({error})")
            continue
        path = out / rel
        if not path.is_file():
            problems.append(f"{rel}: missing")
            continue
        if kind in TEXT_KINDS:
            continue
        fmt, size, sizes = expected(rel, kind, arg)
        try:
            if fmt == "ICO":
                got = ico_sizes(path)
                if got != sizes:
                    problems.append(f"{rel}: ICO frames {got}, expected {sizes}")
            else:
                with Image.open(path) as image:
                    if image.format != fmt or (size is not None and image.size != size):
                        problems.append(f"{rel}: got {image.format} {image.size}, expected {fmt} {size}")
        except Exception as error:
            problems.append(f"{rel}: unreadable ({error})")
    if problems:
        print(f"[check] {len(problems)} problem(s):")
        for line in problems:
            print(f"  - {line}")
        return 1
    print(f"[ok] all {len(TARGETS)} brand assets generate and pass structural checks")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    source = args.source.resolve()
    out = (args.out or source).resolve()
    raise SystemExit(cmd_check(source, out) if args.check else cmd_write(source, out))


if __name__ == "__main__":
    main()
