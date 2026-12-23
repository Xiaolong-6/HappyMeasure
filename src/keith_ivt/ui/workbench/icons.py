"""Small, self-contained line glyphs on a common 24-unit grid for native Tk controls."""

from __future__ import annotations

from io import BytesIO
import tkinter as tk

from PIL import Image, ImageDraw

_PATHS = {
    "fit": "8,4 4,4 4,8 | 16,4 20,4 20,8 | 4,16 4,20 8,20 | 16,20 20,20 20,16",
    "save": "4,20 4,4 16,4 20,8 20,20 4,20 | 8,4 8,10 15,10 15,4 | 8,20 8,14 16,14 16,20",
    "table": "3,4 21,4 21,20 3,20 3,4 | 3,9 21,9 | 3,14 21,14 | 10,9 10,20",
    "columns": "3,4 21,4 21,20 3,20 3,4 | 9,4 9,20 | 15,4 15,20",
    "import": "12,16 12,3 | 7,8 12,3 17,8 | 3,15 3,20 21,20 21,15",
    "export": "12,3 12,16 | 7,11 12,16 17,11 | 3,15 3,20 21,20 21,15",
    "preset": "3,6 7,6 | 11,6 21,6 | 3,12 14,12 | 18,12 21,12 | 3,18 7,18 | 11,18 21,18",
    "restore": "3,5 3,10 8,10 | 12,7 12,12 16,14",
    "panel": "3,5 21,5 21,19 3,19 3,5 | 6,12 9,12 11,9 13,15 15,12 18,12",
    "more": "",
    "plot": "3,3 3,20 21,20 | 6,15 11,10 14,12 21,4",
    "setup": "4,20 4,16 17,3 21,7 8,20 4,20 | 14,6 18,10 | 12,20 21,20",
    "log": "5,3 19,3 19,21 5,21 5,3 | 9,8 15,8 | 9,12 15,12 | 9,16 12,16",
    "settings": "",
    "about": "12,11 12,17 | 10,11 12,11 | 10,17 14,17",
    "details": "8,5 21,5 | 8,12 21,12 | 8,19 21,19 | 3,5 4,5 | 3,12 4,12 | 3,19 4,19",
    "expand": "13,4 20,4 20,11 | 20,4 14,10 | 4,13 4,20 11,20 | 4,20 10,14",
    "shrink": "20,10 14,10 14,4 | 14,10 20,4 | 4,14 10,14 10,20 | 10,14 4,20",
    "dock": "3,4 21,4 21,20 3,20 3,4 | 10,4 10,20",
    "back": "9,5 2,12 9,19 | 2,12 21,12",
    "play": "",
    "stop": "",
    "pause": "",
    "brand": "",
    "checked": "",
    "unchecked": "",
}


def icon(master, name: str, color: str, size: int = 16) -> tk.PhotoImage:
    """Return a transparent, scaled glyph. Keep one reference per using widget."""
    image = Image.new("RGBA", (144, 144))
    draw = ImageDraw.Draw(image)
    for path in _PATHS[name].split(" | "):
        if not path:
            continue
        coords = [int(x) * 6 for pair in path.split() for x in pair.split(",")]
        draw.line(coords, fill=color, width=11, joint="curve")
        for x, y in (coords[:2], coords[-2:]):
            draw.ellipse((x - 5, y - 5, x + 5, y + 5), fill=color)
    if name == "more":
        for x in (24, 72, 120):
            draw.ellipse((x - 11, 61, x + 11, 83), fill=color)
    elif name == "about":
        draw.ellipse((10, 10, 134, 134), outline=color, width=11)
        draw.ellipse((65, 36, 79, 50), fill=color)
    elif name == "settings":
        draw.line(
            [
                55,
                13,
                89,
                13,
                94,
                32,
                110,
                35,
                123,
                49,
                116,
                72,
                123,
                95,
                110,
                109,
                94,
                112,
                89,
                131,
                55,
                131,
                50,
                112,
                34,
                109,
                21,
                95,
                28,
                72,
                21,
                49,
                34,
                35,
                50,
                32,
                55,
                13,
            ],
            fill=color,
            width=10,
            joint="curve",
        )
        draw.ellipse((51, 51, 93, 93), outline=color, width=10)
    elif name == "preset":
        for x, y in ((54, 36), (96, 72), (54, 108)):
            draw.ellipse((x - 13, y - 13, x + 13, y + 13), outline=color, width=10)
    elif name == "restore":
        draw.arc((12, 12, 132, 132), 190, 510, fill=color, width=11)
    elif name == "play":
        draw.polygon([32, 12, 128, 72, 32, 132], color)
    elif name == "stop":
        draw.rounded_rectangle((20, 20, 124, 124), radius=9, fill=color)
    elif name == "pause":
        for x in (29, 87):
            draw.rounded_rectangle((x, 18, x + 28, 126), radius=5, fill=color)
    elif name in {"checked", "unchecked"}:
        draw.rounded_rectangle(
            (4, 4, 139, 139),
            radius=23,
            outline=color,
            width=12,
            fill=color if name == "checked" else None,
        )
        if name == "checked":
            draw.line([31, 72, 60, 101, 114, 42], fill=(0, 0, 0, 0), width=17, joint="curve")
    elif name == "brand":
        draw.rounded_rectangle((0, 0, 143, 143), radius=34, fill=color)
        draw.line(
            [12, 79, 36, 79, 53, 36, 81, 109, 99, 65, 132, 65],
            fill="#FFFFFF",
            width=13,
            joint="curve",
        )
    data = BytesIO()
    image.resize((size, size), Image.Resampling.LANCZOS).save(data, format="PNG")
    return tk.PhotoImage(master=master, data=data.getvalue(), format="png")
