"""Immutable, normalized PNG assets. Each STORY retains its own placement."""

import hashlib
import io
import json
from typing import Literal

from PIL import Image
from pydantic import BaseModel, Field

LIMIT = 4 * 1024 * 1024


class Placement(BaseModel, extra="forbid"):
    enabled: bool = True
    corner: Literal["tl", "tr", "bl", "br"] = "tl"
    width: int = Field(default=17, ge=5, le=35)
    opacity: int = Field(default=85, ge=15, le=100)


def normalize(raw):
    if len(raw) > LIMIT or not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("เลือกไฟล์ PNG ไม่เกิน 4 MB")
    try:
        with Image.open(io.BytesIO(raw), formats=["PNG"]) as src:
            if max(src.size) > 4096 or src.width * src.height > 8000000 or src.is_animated:
                raise ValueError("ใช้ PNG ภาพนิ่ง ด้านละไม่เกิน 4096 พิกเซล รวมไม่เกิน 8 ล้านพิกเซล")
            image = src.convert("RGBA")
    except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("ไฟล์ PNG ไม่สมบูรณ์") from exc
    image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    if not image.getbbox():
        raise ValueError("ภาพโปร่งใสทั้งภาพ กรุณาเลือกโลโก้ที่มองเห็นได้")
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def current(db):
    row = db.execute("SELECT settings FROM series_brand WHERE id=1").fetchone()
    return json.loads(row[0]) if row else Placement(enabled=False).model_dump()


def save(engine, placement, raw=None):
    png = normalize(raw) if raw is not None else None
    with engine.db() as db:
        db.execute("BEGIN IMMEDIATE")
        key = current(db).get("key")
        if png:
            key = hashlib.sha256(png).hexdigest()
            db.execute("INSERT OR IGNORE INTO series_logos VALUES(?,?)", (key, png))
        if not key and placement.enabled:
            raise ValueError("กรุณาอัปโหลดลายน้ำ PNG ก่อนเปิดใช้งาน")
        data = {**placement.model_dump(), "key": key}
        db.execute("INSERT OR REPLACE INTO series_brand VALUES(1,?)", (json.dumps(data),))
        return data


def read(engine, key):
    with engine.db() as db:
        row = db.execute("SELECT png FROM series_logos WHERE digest=?", (key,)).fetchone()
    if not row:
        raise ValueError("ไม่พบไฟล์ลายน้ำของงานนี้")
    return row[0]


def layer(engine, config, folder, w, h):
    if not config:
        return
    with Image.open(io.BytesIO(read(engine, config["key"]))) as src:
        scale = min(w * config["width"] / 100 / src.width, h * 0.14 / src.height)
        logo = src.resize(
            (max(1, round(src.width * scale)), max(1, round(src.height * scale))),
            Image.Resampling.LANCZOS,
        )
    logo.putalpha(logo.getchannel("A").point(lambda a: round(a * config["opacity"] / 100)))
    x = round(w * 0.045)
    y = round(h * 0.045)
    if config["corner"][1] == "r":
        x = w - x - logo.width
    if config["corner"][0] == "b":
        y = h - y - logo.height
    canvas = Image.new("RGBA", (w, h))
    canvas.alpha_composite(logo, (x, y))
    canvas.save(folder / "watermark.png")
