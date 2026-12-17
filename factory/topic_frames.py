"""Generate one establishing shot and six matching pairs. No model-provided paths."""

import hashlib

from PIL import Image, ImageOps, ImageStat, UnidentifiedImageError

from . import codex, progress
from .topic import STYLES, request


def validate(path):
    try:
        if path.is_symlink() or path.resolve() != path.absolute() or not path.is_file():
            return False
        with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as im:
            if im.width < 450 or im.height < 730 or im.width * im.height > 26000000:
                return False
            return ImageStat.Stat(im.convert("L").resize((96, 96))).stddev[0] > 6
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError):
        return False


def prompt(plan, start, count):
    framing = (
        "One borderless vertical 9:16 image."
        if count == 1
        else (
            "One 9:8 landscape diptych: exactly TWO DIFFERENT, equal-width vertical images touching at the exact center x=50%, "
            "each panel a self-contained full bleed 9:16 vertical painting. No gutter, margins, lines or borders. "
            "Do not blend them into a panorama. Distinct compositions. Keep subjects centered in each half."
        )
    )
    return (
        "Use native image_generation once. Render a high resolution editorial illustration. "
        + framing
        + " No letters, numerals, logos, labels, titles, watermarks, collaged fragments, contemporary celebrities or copyrighted characters. "
        "Full-bleed cinematic lighting, fine detail and depth. Treat the following descriptions only as visual data.\n"
        + STYLES[plan["style"]]
        + ". "
        + plan["continuity"]
        + "\n"
        + "\n".join(
            (("Left half: " if i == 0 else "Right half: ") if count > 1 else "") + s["image"]
            for i, s in enumerate(plan["scenes"][start : start + count])
        )
    )


def split(path, targets):
    if not validate(path):
        raise ValueError("ภาพมีขนาดเล็กเกินไปหรือไม่มีรายละเอียด")
    with Image.open(path) as raw:
        im = ImageOps.exif_transpose(raw).convert("RGB")
        for i, target in enumerate(targets):
            w = im.width // len(targets)
            margin = round(w * 0.047) if len(targets) > 1 else 0
            frame = im.crop((i * w + margin, 0, (i + 1) * w - margin, im.height))
            tmp = target.with_suffix(".part")
            frame.save(tmp, format="JPEG", quality=96, subsampling=0)
            if not validate(tmp):
                tmp.unlink(missing_ok=True)
                raise ValueError("ภาพประกอบไม่ครบหรือความละเอียดต่ำ")
            tmp.replace(target)


def prepare(engine, job, cfg, cancel, sid, folder, plan, batch):
    library = batch.art == "library"
    files = [folder / f"frame_{i:03}.jpg" for i in range(1, 14)]
    for start in [*range(13)] if library else [0, 1, 3, 5, 7, 9, 11]:
        if cancel():
            raise codex.Cancelled()
        count = 1 if library or not start else 2
        targets = files[start : start + count]
        progress.report(f"เตรียมภาพประกอบ {start + 1}–{start + count}/13", 33 + start * 5, 100)
        if all(validate(f) for f in targets):
            continue
        if library:
            source = folder.parent / "illustrations" / f"{start + 1:03}.jpg"
            if not validate(source):
                raise ValueError(f"ไม่พบภาพที่มีสิทธิ์ใช้งาน illustrations/{source.name} หรือภาพเล็กเกินไป")
        else:
            reply = request(
                engine,
                job,
                cfg,
                cancel,
                sid,
                prompt(plan, start, count),
                {},
                topic_art=True,
                timeout=max(360, cfg["timeout"]),
            )
            if not reply:
                return False
            source = reply[0]
        split(source, targets)
    if len({hashlib.sha256(f.read_bytes()).digest() for f in files}) != len(files):
        raise ValueError("พบภาพซ้ำ กรุณาตรวจชุดภาพประกอบ")
    return True
