#!/usr/bin/env python3
"""
process-return-label.py

Detect QR vs full shipping label, render 4x6" PNG at 300 DPI, print to DYMO 4XL.

Usage:
    python3 process-return-label.py <screenshot_path> <item_name> [options]

Options:
    --no-print          Render label but do not send to printer
    --dpi INT           Output DPI (default: 300)
    --output PATH       Save rendered label PNG to this path
    --detect-only-print Skip QR re-encode, resize and print screenshot directly

Dependencies:
    uv pip install Pillow pyzbar "qrcode[pil]"
    brew install zbar
"""

import argparse
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path

import os

try:
    from PIL import Image, ImageDraw, ImageFont
    from pyzbar.pyzbar import decode as qr_decode
    import qrcode as qrlib
except ImportError:
    print("Missing dependencies. Run:")
    print("  uv pip install Pillow pyzbar 'qrcode[pil]'")
    print("  brew install zbar")
    sys.exit(1)

LABEL_W_IN = 4
LABEL_H_IN = 6
PRINTER = "DYMO_LabelWriter_4XL"
MEDIA = "Custom.4x6in"

FONT_PATHS = [
    "/System/Library/Fonts/Helvetica.ttc",
    "/System/Library/Fonts/HelveticaNeue.ttc",
    "/System/Library/Fonts/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
]


def get_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in FONT_PATHS:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def detect_label_type(img: Image.Image) -> tuple[str, str | None]:
    """Returns ("qr_code", payload) or ("full_label", None)."""
    results = qr_decode(img)
    if results:
        payload = results[0].data.decode("utf-8", errors="replace")
        return "qr_code", payload
    # Try again on grayscale for better detection
    gray = img.convert("L")
    results = qr_decode(gray)
    if results:
        payload = results[0].data.decode("utf-8", errors="replace")
        return "qr_code", payload
    return "full_label", None


def render_qr_label(payload: str, item_name: str, dpi: int) -> Image.Image:
    """4x6 canvas: QR in top 70%, item name wrapped below."""
    w_px = LABEL_W_IN * dpi
    h_px = LABEL_H_IN * dpi

    canvas = Image.new("RGB", (w_px, h_px), "white")
    draw = ImageDraw.Draw(canvas)

    margin = int(dpi * 0.15)
    qr_area_h = int(h_px * 0.70)
    qr_size = min(w_px - 2 * margin, qr_area_h - 2 * margin)

    qr = qrlib.QRCode(
        version=None,
        error_correction=qrlib.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
    qr_img = qr_img.resize((qr_size, qr_size), Image.LANCZOS)

    qr_x = (w_px - qr_size) // 2
    qr_y = margin
    canvas.paste(qr_img, (qr_x, qr_y))

    # Divider line
    line_y = qr_y + qr_size + int(dpi * 0.1)
    draw.line([(margin, line_y), (w_px - margin, line_y)], fill="#cccccc", width=2)

    # Item name — wrap to fit label width
    text_y = line_y + int(dpi * 0.12)
    font_size = int(dpi * 0.13)
    font = get_font(font_size)

    chars_per_line = max(1, (w_px - 2 * margin) // (font_size // 2))
    lines = textwrap.wrap(item_name, width=chars_per_line)

    for i, line in enumerate(lines[:3]):  # max 3 lines of text
        line_y_pos = text_y + i * (font_size + int(dpi * 0.03))
        draw.text(
            (w_px // 2, line_y_pos),
            line,
            fill="black",
            font=font,
            anchor="mt",
        )

    # "Amazon Return" footer
    footer_font = get_font(int(dpi * 0.08))
    draw.text(
        (w_px // 2, h_px - int(dpi * 0.15)),
        "Amazon / TikTok Return Label",
        fill="#888888",
        font=footer_font,
        anchor="mb",
    )

    return canvas


def render_full_label(img: Image.Image, dpi: int) -> Image.Image:
    """Crop browser chrome, resize to 4x6 at target DPI."""
    w_px = LABEL_W_IN * dpi
    h_px = LABEL_H_IN * dpi

    img_ratio = img.width / img.height
    target_ratio = w_px / h_px

    if abs(img_ratio - target_ratio) > 0.1:
        if img_ratio > target_ratio:
            new_w = int(img.height * target_ratio)
            x_off = (img.width - new_w) // 2
            img = img.crop((x_off, 0, x_off + new_w, img.height))
        else:
            new_h = int(img.width / target_ratio)
            y_off = (img.height - new_h) // 2
            img = img.crop((0, y_off, img.width, y_off + new_h))

    return img.resize((w_px, h_px), Image.LANCZOS)


def render_direct(img: Image.Image, dpi: int) -> Image.Image:
    """For hot-folder drop: just fit the image to 4x6 with white padding."""
    w_px = LABEL_W_IN * dpi
    h_px = LABEL_H_IN * dpi

    img.thumbnail((w_px, h_px), Image.LANCZOS)
    canvas = Image.new("RGB", (w_px, h_px), "white")
    offset_x = (w_px - img.width) // 2
    offset_y = (h_px - img.height) // 2
    canvas.paste(img, (offset_x, offset_y))
    return canvas


def send_to_printer(label_path: str) -> None:
    cmd = [
        "lp",
        "-d", PRINTER,
        "-o", f"media={MEDIA}",
        "-o", "fit-to-page",
        label_path,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"Print error: {result.stderr}", file=sys.stderr)
        sys.exit(1)
    print(f"Sent to printer: {result.stdout.strip()}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Process return label screenshot and print to DYMO 4XL"
    )
    parser.add_argument("screenshot_path", help="Path to screenshot PNG/JPG/PDF")
    parser.add_argument("item_name", nargs="?", default="Return Label", help="Item name for QR labels")
    parser.add_argument("--no-print", action="store_true", help="Skip printing")
    parser.add_argument("--dpi", type=int, default=300)
    parser.add_argument("--output", help="Save rendered label to this path")
    parser.add_argument("--detect-only-print", action="store_true",
                        help="Skip QR decode, just resize and print (hot-folder mode)")
    args = parser.parse_args()

    screenshot = Path(args.screenshot_path)
    if not screenshot.exists():
        print(f"File not found: {screenshot}", file=sys.stderr)
        sys.exit(1)

    img = Image.open(screenshot).convert("RGB")

    if args.detect_only_print:
        label_img = render_direct(img, args.dpi)
        label_type = "direct"
        print("Mode: direct resize (hot-folder)")
    else:
        label_type, payload = detect_label_type(img)
        print(f"Detected: {label_type}")
        if label_type == "qr_code":
            print(f"QR payload: {payload[:80]}...")
            label_img = render_qr_label(payload, args.item_name, args.dpi)
        else:
            label_img = render_full_label(img, args.dpi)

    out_path = args.output
    if not out_path:
        tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
        out_path = tmp.name
        tmp.close()

    label_img.save(out_path, dpi=(args.dpi, args.dpi))
    print(f"Label written to: {out_path}")

    if not args.no_print:
        send_to_printer(out_path)
    else:
        print("Print skipped (--no-print)")


if __name__ == "__main__":
    main()
