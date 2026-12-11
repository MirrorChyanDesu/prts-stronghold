# 青逝痕 Tenkinoko 制作
"""Regenerate Stronghold & Stronghold[Lite] launcher/ICO/splash assets from master SVGs (PyMuPDF + Pillow)."""
import io
import os
import shutil
from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SIZES = (16, 24, 32, 48, 64, 128, 256)
EMERALD = "#00E599"
BG_DARK = "#0D1217"
BORDER_DARK = "#1F2937"


def resized(image: Image.Image, side: int) -> Image.Image:
    return image.resize((side, side), Image.Resampling.LANCZOS)


def rasterize_svg(svg_path: Path, scale: float = 2.0) -> Image.Image:
    with pymupdf.open(stream=svg_path.read_bytes(), filetype="svg") as document:
        pix = document[0].get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=True)
        return Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGBA")


def render_splash(icon: Image.Image, subtitle: str, out_path: Path) -> None:
    width, height = 480, 320
    # Scheme H base: #0D1217 + subtle 20px grid + soft emerald phosphor radial bloom
    base = Image.new("RGBA", (width, height), (13, 18, 23, 255))
    grid = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(grid)
    for x in range(0, width, 20):
        gdraw.line((x, 0, x, height), fill=(255, 255, 255, 7), width=1)
    for y in range(0, height, 20):
        gdraw.line((0, y, width, y), fill=(255, 255, 255, 7), width=1)
    base = Image.alpha_composite(base, grid)

    # Radial phosphor bloom centered behind emblem/title
    bloom = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    bpx = bloom.load()
    cx, cy = width * 0.5, height * 0.44
    rx, ry = width * 0.42, height * 0.42
    for py in range(height):
        dy = (py - cy) / ry
        dy2 = dy * dy
        if dy2 >= 1.0:
            continue
        for px in range(width):
            dx = (px - cx) / rx
            d2 = dx * dx + dy2
            if d2 < 1.0:
                falloff = (1.0 - d2) ** 2
                alpha = int(round(30 * falloff))
                if alpha > 0:
                    bpx[px, py] = (0, 229, 153, alpha)
    base = Image.alpha_composite(base, bloom)

    # Subtle 1px outer frame + 2px left emerald accent + 4 corner crosshairs
    draw = ImageDraw.Draw(base)
    draw.rectangle((0, 0, width - 1, height - 1), outline=(31, 41, 55, 255), width=1)
    draw.rectangle((0, 0, 2, height - 1), fill=(0, 229, 153, 255))
    for kx, ky in ((18, 18), (width - 19, 18), (18, height - 19), (width - 19, height - 19)):
        draw.line((kx - 4, ky, kx + 4, ky), fill=(0, 229, 153, 205), width=1)
        draw.line((kx, ky - 4, kx, ky + 4), fill=(0, 229, 153, 205), width=1)

    # Centered Direction-2 icon (76x76)
    mark = resized(icon, 76)
    base.paste(mark, ((width - 76) // 2, 24), mark)

    # Protocol subtitle (title + blinking cursor + BOOT.log CLI card are dynamically painted by windows-splash.cs;
    # ZERO static progress bar baked into BMP!)
    fonts = Path(os.environ["WINDIR"]) / "Fonts"
    draw.text(
        (width // 2, 154),
        subtitle,
        font=ImageFont.truetype(str(fonts / "consola.ttf"), 13),
        anchor="mm",
        fill=(0, 229, 153, 255),
    )

    base.convert("RGB").save(out_path)


def render_stronghold() -> None:
    product = ROOT / "products/stronghold"
    source = product / "public/app-icon.svg"
    branding = product / "electron"
    branding.mkdir(parents=True, exist_ok=True)

    icon = rasterize_svg(source, scale=2.0)
    sizes = [(side, side) for side in SIZES]
    resized(icon, 256).save(branding / "app.ico", sizes=sizes)
    render_splash(icon, "STRONGHOLD PROTOCOL // TERMINAL", branding / "startup.bmp")


def render_telemetry() -> None:
    product = ROOT / "products/telemetry"
    source = product / "app-icon.svg"
    branding = product / "electron"
    public = product / "public"
    res = product / "android/res"
    public.mkdir(parents=True, exist_ok=True)
    branding.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, public / "favicon.svg")

    icon = rasterize_svg(source, scale=2.0)
    sizes = [(side, side) for side in SIZES]
    resized(icon, 256).save(branding / "app.ico", sizes=sizes)
    crop_pad = max(1, icon.width // 16)
    resized(icon.crop((crop_pad, crop_pad, icon.width - crop_pad, icon.height - crop_pad)), 48).save(
        branding / "tray.ico",
        sizes=sizes[:4],
    )

    mask = Image.new("L", icon.size)
    ImageDraw.Draw(mask).ellipse((0, 0, icon.width - 1, icon.height - 1), fill=255)
    rounded = icon.copy()
    rounded.putalpha(mask)
    for density, side in zip(("mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"), (48, 72, 96, 144, 192)):
        folder = res / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        resized(icon, side).save(folder / "ic_launcher.png")
        resized(rounded, side).save(folder / "ic_launcher_round.png")
        # 108dp adaptive layer with clean safe-zone inset
        layer_size = side * 108 // 48
        mark_size = round(layer_size * 0.66)
        inset = (layer_size - mark_size) // 2
        foreground = Image.new("RGBA", (layer_size, layer_size))
        foreground.paste(resized(icon, mark_size), (inset, inset))
        foreground.save(folder / "ic_launcher_foreground.png")

    drawable = res / "drawable"
    drawable.mkdir(parents=True, exist_ok=True)
    (drawable / "ic_notification.xml").write_text(
        '<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" '
        'android:height="24dp" android:viewportWidth="64" android:viewportHeight="64">\n'
        '    <path android:fillColor="#FFFFFF" android:pathData="M19,14H24V18.5H27.5V14H32.5V18.5H36V14H41V22.5H19Z" />\n'
        '    <path android:fillColor="#FFFFFF" android:pathData="M17,34H24V44H17Z" />\n'
        '    <path android:fillColor="#FFFFFF" android:pathData="M26.5,29H33.5V44H26.5Z" />\n'
        '    <path android:fillColor="#FFFFFF" android:pathData="M36,25H43V44H36Z" />\n'
        '    <path android:fillColor="#FFFFFF" android:pathData="M15,46.5H45V50.3H15Z" />\n'
        '</vector>\n',
        encoding="utf-8",
    )

    render_splash(icon, "STRONGHOLD PROTOCOL // LITE", branding / "startup.bmp")


def render() -> None:
    render_stronghold()
    render_telemetry()


if __name__ == "__main__":
    render()
