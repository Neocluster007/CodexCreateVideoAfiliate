"""Validated video layout. FFmpeg syntax is assembled only from local presets."""

import unicodedata
from typing import Literal

from pydantic import BaseModel, Field, StrictBool, field_validator


class RenderOptions(BaseModel, extra="forbid"):
    size: Literal["720x1280", "1080x1920", "1280x720", "1920x1080", "1080x1080"] = "720x1280"
    framing: Literal["plan", "fit", "crop"] = "plan"
    anchor: Literal["nw", "n", "ne", "w", "center", "e", "sw", "s", "se", "motion", "person"] = "center"
    show_title: StrictBool = False
    show_hook: StrictBool = False
    subtitles: StrictBool = True
    zoom: StrictBool = True

    watermark: str = Field("", max_length=48)
    watermark_position: Literal["nw", "ne", "sw", "se"] = "ne"
    watermark_opacity: int = Field(65, ge=10, le=100, strict=True)
    watermark_size: int = Field(4, ge=2, le=8, strict=True)

    @field_validator("watermark")
    @classmethod
    def clean_mark(cls, value):
        return " ".join("".join(" " if ch in "{}\\" or ord(ch) < 32 else ch for ch in value).split())

    @property
    def people(self):
        return self.framing == "crop" and self.anchor == "person"

    @property
    def dimensions(self):
        return tuple(map(int, self.size.split("x")))


def movement(raw, width=96, height=54):
    """Locate sustained motion across low-resolution samples, ignoring scene changes."""
    stride = width * height
    xsum = ysum = total = 0
    for start in range(stride, len(raw) - stride + 1, stride):
        prev = raw[start - stride : start]
        frame = raw[start : start + stride]
        weights = [max(0, abs(a - b) - 18) for a, b in zip(prev, frame, strict=True)]
        if sum(w > 0 for w in weights) > stride * 0.45:
            continue
        for i, w in enumerate(weights):
            if w and height * 0.06 < i // width < height * 0.90:
                xsum += (i % width + 0.5) * w
                ysum += (i // width + 0.5) * w
                total += w
    if total < 500:
        return 0.5, 0.5
    return round(xsum / (width * total), 4), round(ysum / (height * total), 4)


def anchor_point(anchor):
    return (
        0 if anchor.endswith("w") else 1 if anchor.endswith("e") else 0.5,
        0 if anchor.startswith("n") else 1 if anchor.startswith("s") else 0.5,
    )


def wrap_title(title, width=25):
    # Bound visual line length without splitting Thai combining marks from the base glyph.
    text = " ".join("".join(" " if ch in "{}\\" or ord(ch) < 32 else ch for ch in title).split())
    groups = []
    for char in text:
        if groups and unicodedata.category(char).startswith("M"):
            groups[-1] += char
        else:
            groups.append(char)
    lines = []
    while groups:
        end = min(width, len(groups))
        if len(groups) > width:
            end = next((k for k in range(width, width // 3, -1) if groups[k] == " "), width)
        lines.append("".join(groups[:end]).strip())
        groups = groups[end:]
        if groups and groups[0] == " ":
            groups = groups[1:]
        if len(lines) == 3 and groups:
            lines[-1] = lines[-1].rstrip() + "…"
            break
    return r"\N".join(lines)


def title_track(title, w, h, font, hook=""):
    width = 38 if w > h else 25
    text = wrap_title(title, width)
    opening = wrap_title(hook, width)
    events = []
    start = "0:00:00.00"
    if opening and opening != text:
        events.append(f"Dialogue: 0,{start},0:00:03.00,Heading,,0,0,0,,{opening}")
        start = "0:00:03.00"
    if text:
        events.append(f"Dialogue: 0,{start},23:59:59.99,Heading,,0,0,0,,{text}")
    lines = "\n".join(events)
    size = round(min(w * 0.062, h * 0.073))
    return f"""[Script Info]
ScriptType: v4.00+
PlayResX: {w}
PlayResY: {h}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Heading,{font},{size},&H00FFFFFF,&H00FFFFFF,&H311A1020,&H311A1020,-1,0,0,0,100,100,0,0,3,{max(4, round(size * 0.16))},0,8,16,16,{round(h * 0.07)},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
{lines}
"""


def watermark_track(opts, w, h, font):
    pos = {"nw": 7, "ne": 9, "sw": 1, "se": 3}[opts.watermark_position]
    size = round(min(w, h) * opts.watermark_size / 100)
    alpha = round(255 * (1 - opts.watermark_opacity / 100))
    margin = round(min(w, h) * 0.032)
    text = wrap_title(opts.watermark, max(12, int((w - 2 * margin) / size)))
    return f"""[Script Info]
ScriptType: v4.00+
PlayResX: {w}
PlayResY: {h}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Brand,{font},{size},&H{alpha:02X}FFFFFF,&H{alpha:02X}FFFFFF,&H{alpha:02X}101010,&HFF000000,-1,0,0,0,100,100,0,0,1,1.5,0,{pos},{margin},{margin},{margin},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 1,0:00:00.00,23:59:59.99,Brand,,0,0,0,,{text}
"""


def track_axis(points, axis, duration):
    """Move between sampled people, briefly easing back to centre in empty scenes."""
    coords = [0.5 if pt is None else pt[axis] / 100 for pt in points]
    step = duration / len(coords)
    ramp = min(0.55, step * 0.75)
    expr = str(coords[0])
    for i, (a, b) in enumerate(zip(coords, coords[1:], strict=False), 1):
        if a != b:
            expr += f"+({b - a:.4f})*clip((t-{i * step - ramp / 2:.4f})/{ramp:.4f},0,1)"
    return "(" + expr + ")"
