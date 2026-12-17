"""Opt-in Gemini TTS only. Never include credentials in plans, queues or logs."""

import base64
import hashlib
import http.client
import io
import json
import os
import re
import secrets
import subprocess
import tempfile
import threading
import wave
from pathlib import Path

from . import codex, narration, progress

MODEL = "gemini-3.8-flash-tts"
VOICES = {
    "Charon": "ให้ความรู้",
    "Kore": "หนักแน่น",
    "Sulafat": "อบอุ่น",
    "Puck": "สนุกสนาน",
    "Leda": "สดใสวัยเยาว์",
    "Aoede": "สบาย ๆ",
    "Zephyr": "สดใส",
    "Achird": "เป็นกันเอง",
}
GENRES = {
    "history": "Charon",
    "documentary": "Charon",
    "science": "Charon",
    "educational": "Charon",
    "facts": "Zephyr",
    "nature": "Aoede",
    "culture": "Sulafat",
    "folk": "Sulafat",
    "family": "Sulafat",
    "moral": "Sulafat",
    "fable": "Leda",
    "legend": "Kore",
    "mystery": "Kore",
    "comedy": "Puck",
    "adventure": "Puck",
    "fantasy": "Leda",
    "review": "Achird",
}
CAST = {
    "girl": "Leda",
    "boy": "Puck",
    "teacher": "Kore",
    "scientist": "Charon",
    "grandma": "Sulafat",
    "grandpa": "Charon",
    "guide": "Aoede",
    "farmer": "Achird",
}
STYLES = {
    "Charon": "informative and clear",
    "Kore": "confident and firm",
    "Sulafat": "warm storytelling",
    "Puck": "upbeat and playful",
    "Leda": "youthful and lively",
    "Aoede": "relaxed and natural",
    "Zephyr": "bright and curious",
    "Achird": "friendly and conversational",
}
LANG = {
    "th": "Thai",
    "en": "English",
    "ja": "Japanese",
    "zh": "Mandarin Chinese",
    "id": "Indonesian",
    "vi": "Vietnamese",
    "es": "Spanish",
    "de": "German",
    "fr": "French",
    "ko": "Korean",
}
LOCK = threading.RLock()
MISSING = "กรุณาบันทึก Gemini API Key ที่ สร้างวิดีโอ AI → เสียงพากย์ Gemini"
MAX_AUDIO = 16 * 1024 * 1024
SPEAKING = threading.Lock()


def _secret(operation, account, value=""):
    try:
        result = subprocess.run(
            [
                "/usr/bin/python3",
                "-I",
                str(Path(__file__).with_name("tts_keyring.py")),
                operation,
                account,
            ],
            input=value.encode("ascii"),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=15,
            check=True,
        )
        return result.stdout.decode("ascii")
    except (OSError, subprocess.SubprocessError, UnicodeError):
        raise ValueError("เปิดพวงกุญแจ Ubuntu ไม่ได้ ตรวจการปลดล็อกและแพ็กเกจ python3-keyring") from None


def _settings(root):
    try:
        ref, flag = (root / ".gemini-voice").read_text(encoding="ascii").split()
        if re.fullmatch("[a-f0-9]{32}", ref):
            return ref, flag == "auto"
    except (OSError, ValueError):
        pass
    return "", False


def status(root):
    ref, auto = _settings(root)
    return {
        "configured": bool(ref),
        "auto": auto,
        "model": MODEL,
        "voices": VOICES,
        "genres": GENRES,
        "characters": CAST,
        "fallback": "Achird",
    }


def configure(root, value, auto, remove=False):
    if not isinstance(value, str) or type(auto) is not bool or type(remove) is not bool:
        raise ValueError("รูปแบบการตั้งค่าเสียงไม่ถูกต้อง")
    key = value.strip()
    if key and not re.fullmatch(r"[a-zA-Z0-9_.-]{20,512}", key):
        raise ValueError("ตรวจรูปแบบ Gemini API Key อีกครั้ง")
    with LOCK:
        ref, _ = _settings(root)
        path = root / ".gemini-voice"
        if remove:
            if ref:
                _secret("remove", ref)
            path.unlink(missing_ok=True)
        else:
            if not ref and not key:
                raise ValueError(MISSING)
            ref = ref or secrets.token_hex(16)
            if key:
                _secret("set", ref, key)
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                marker = Path(tmp) / "settings"
                marker.write_text(ref + (" auto" if auto else " manual"), encoding="ascii")
                os.replace(marker, path)
    return status(root)


def _key(root):
    with LOCK:
        ref, _ = _settings(root)
        key = _secret("get", ref) if ref else ""
        if not key:
            raise ValueError(MISSING)
        return key


def resolve(voice, project):
    if voice == "gemini:auto":
        return GENRES.get(project.get("genre")) or CAST.get(project.get("character"), "Achird")
    if voice.startswith("gemini:") and voice[7:] in VOICES:
        return voice[7:]
    raise ValueError("เลือกเสียง Gemini ที่รองรับ")


def check(root, voice):
    if voice.startswith("gemini:"):
        resolve(voice, {})
        if not _settings(root)[0]:
            raise ValueError(MISSING)


def _synthesize(key, lang, name, line, count=1):
    pacing = (
        "Speak in under four seconds."
        if count == 1
        else f"Read all {count} passages in order in one continuous take. "
        "Keep each passage around three seconds, with a distinct silent pause between passages. "
        "Do not read pause tags aloud."
    )
    body = {
        "model": MODEL,
        "store": False,
        "input": [
            {
                "type": "user_input",
                "content": [
                    {
                        "type": "text",
                        "text": line,
                        "annotations": [
                            {
                                "type": "speech_metadata",
                                "style": f"Native {LANG[lang]} narration, {STYLES[name]}, clear diction, brisk pace. {pacing}",
                            }
                        ],
                    }
                ],
            }
        ],
        "response_format": {"type": "audio"},
        "generation_config": {"speech_config": [{"voice": name}]},
    }
    conn = http.client.HTTPSConnection(
        "generativelanguage.googleapis.com", timeout=40 if count == 1 else 150
    )
    try:
        conn.request(
            "POST",
            "/v1beta/interactions",
            json.dumps(body, ensure_ascii=False).encode(),
            {"Content-Type": "application/json", "x-goog-api-key": key},
        )
        response = conn.getresponse()
        if response.status != 200:
            hint = {
                400: "ตรวจคีย์และรูปแบบคำขอ",
                401: "คีย์ไม่ถูกต้อง",
                403: "ตรวจสิทธิ์คีย์และการเรียกเก็บเงิน",
                404: "บัญชีนี้อาจยังใช้โมเดลเสียงไม่ได้",
                429: "ถึงโควตาหรือจำกัดความถี่ กรุณาลองภายหลัง",
            }.get(response.status, "กรุณาลองภายหลัง")
            if response.status == 429:
                after = response.getheader("Retry-After")
                if isinstance(after, str) and re.fullmatch(r"[0-9]{1,7}", after):
                    hint = f"ถึงโควตาหรือจำกัดความถี่ ลองใหม่หลัง {int(after)} วินาที"
            raise ValueError(f"Gemini TTS (HTTP {response.status}) {hint}")
        raw = response.read(MAX_AUDIO + 1)
    except (OSError, http.client.HTTPException):
        raise ValueError("ติดต่อ Gemini TTS ไม่สำเร็จ กรุณาตรวจเครือข่ายแล้วลองใหม่") from None
    finally:
        conn.close()
    try:
        if len(raw) > MAX_AUDIO:
            raise ValueError
        result = json.loads(raw)
        if result.get("status", "completed") != "completed":
            raise ValueError
        blocks = [
            item["data"]
            for step in result["steps"]
            if step["type"] == "model_output"
            for item in step["content"]
            if item["type"] == "audio"
        ]
        if len(blocks) != 1:
            raise ValueError
        wav = base64.b64decode(blocks[0], validate=True)
        if wav[:4] != b"RIFF" or wav[8:12] != b"WAVE":
            raise ValueError
        with wave.open(io.BytesIO(wav)) as f:
            if (
                f.getnchannels() != 1
                or f.getsampwidth() != 2
                or f.getnframes() > f.getframerate() * (15 if count == 1 else 150)
            ):
                raise ValueError
            frames = f.readframes(f.getnframes())
            if len(frames) != f.getnframes() * 2 or not any(frames):
                raise ValueError
    except (ValueError, TypeError, KeyError, AttributeError, IndexError, EOFError, wave.Error):
        raise ValueError("Gemini TTS ไม่ได้ส่งเสียง WAV ที่ใช้งานได้") from None
    return wav


def preview(root, voice):
    name = resolve(voice, {})
    wav = _synthesize(_key(root), "th", name, "วันนี้เรามีเรื่องน่ารู้มาฝากกัน ลองฟังไปพร้อมกันเลย")
    return {"name": name, "wav": base64.b64encode(wav).decode("ascii")}


def _digest(parts):
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()


def _cached(db, job, digest, size=None):
    row = db.execute(
        "SELECT pcm FROM gemini_lines WHERE render=? AND digest=?", (job, digest)
    ).fetchone()
    if row and (size is None or len(row[0]) == size):
        return row[0]


def _batch_key(lang, name, indices, lines):
    return _digest(["take-v1", MODEL, lang, name, indices, lines])


def cached_count(db, job, lang, name, scenes):
    # Only fetch sizes and hashes for the dashboard, never load the recordings.
    sizes = dict(db.execute("SELECT digest,length(pcm) FROM gemini_lines WHERE render=?", (job,)))
    missing = [
        i
        for i, s in enumerate(scenes)
        if sizes.get(_digest([MODEL, lang, name, s["line"]])) != narration.SLOT
    ]
    if missing and _batch_key(lang, name, missing, [scenes[i]["line"] for i in missing]) in sizes:
        return len(scenes)
    return len(scenes) - len(missing)


def _batch(engine, job, lang, name, lines, indices, total, cancel):
    # Keep the original WAV across cancellations and FFmpeg failures. A new
    # batch is never mistaken for an individual scene from an older version.
    digest = _batch_key(lang, name, indices, lines)
    with engine.db() as db:
        wav = _cached(db, job, digest)
    if not wav:
        progress.report("รอคิวเสียง Gemini")
        while not SPEAKING.acquire(timeout=0.25):
            if cancel():
                raise codex.Cancelled()
        try:
            if cancel():
                raise codex.Cancelled()
            key = _key(engine.root)
            text = " <long pause> ".join(re.sub(r"[<>]", " ", line) for line in lines)
            progress.report(
                f"Gemini · {name} · ใช้เสียงเดิม {total - len(lines)}/{total} ฉาก · พากย์รวม {len(lines)} ฉาก",
                total - len(lines),
                total,
            )
            wav = _synthesize(key, lang, name, text, len(lines))
            with engine.db() as db:
                db.execute("INSERT OR REPLACE INTO gemini_lines VALUES(?,?,?)", (job, digest, wav))
        finally:
            SPEAKING.release()
    if cancel():
        raise codex.Cancelled()
    progress.report(f"แบ่งเสียงตามจังหวะพัก · {len(lines)} ฉาก")
    try:
        return narration.align(wav, lines, indices, cancel)
    except narration.BadTake as exc:
        # An unusable take must not poison every later manual retry.
        with engine.db() as db:
            db.execute("DELETE FROM gemini_lines WHERE render=? AND digest=?", (job, digest))
        raise ValueError(f"{exc} · เมื่อลองใหม่จะขอเสียงจาก Gemini อีกครั้ง") from None


def prepare(engine, job, folder, lang, name, scenes, cancel):
    if cancel():
        raise codex.Cancelled()
    # Reuse even partially completed jobs created by the old per-scene renderer.
    with engine.db() as db:
        slots = [
            _cached(db, job, _digest([MODEL, lang, name, scene["line"]]), narration.SLOT)
            for scene in scenes
        ]
    missing = [i for i, part in enumerate(slots) if part is None]
    groups = 0
    if missing:
        lines = [scenes[i]["line"] for i in missing]
        track, groups = _batch(engine, job, lang, name, lines, missing, len(slots), cancel)
        for offset, index in enumerate(missing):
            slots[index] = track[offset * narration.SLOT : (offset + 1) * narration.SLOT]
    if cancel():
        raise codex.Cancelled()
    (folder / "voice.pcm").write_bytes(b"".join(slots))
    return {
        "cached_scenes": len(slots) - len(missing),
        "take_scenes": len(missing),
        "speech_groups": groups,
    }
