"""Offline, rule-based speech and uploaded narration. No network, model or AI service."""

import functools
import shutil
import subprocess
import tempfile
from pathlib import Path

from . import codex

LANGUAGES = {
    "th": "ไทย",
    "en": "อังกฤษ",
    "ja": "ญี่ปุ่น",
    "zh": "จีนกลาง",
    "id": "อินโดนีเซีย",
    "vi": "เวียดนาม",
    "es": "สเปน",
    "de": "เยอรมัน",
    "fr": "ฝรั่งเศส",
    "ko": "เกาหลี",
}
VOICES = {
    "th": "th",
    "en": "en-us",
    "ja": "ja",
    "zh": "cmn",
    "id": "id",
    "vi": "vi",
    "es": "es",
    "de": "de",
    "fr": "fr-fr",
    "ko": "ko",
}
RATE = 32000
SAMPLE = RATE * 2


@functools.lru_cache(maxsize=1)
def available():
    if not shutil.which("espeak-ng"):
        return []
    try:
        result = subprocess.run(
            ["espeak-ng", "--voices"], capture_output=True, text=True, timeout=5, check=True
        )
    except (OSError, subprocess.SubprocessError):
        return []
    found = {
        parts[1]
        for row in result.stdout.splitlines()
        if len(parts := row.split()) > 2 and parts[0].isdigit()
    }
    return [lang for lang, voice in VOICES.items() if voice in found]


def check(lang, voice):
    if lang not in LANGUAGES or (
        voice not in ("music", "recording", "f3", "m3", "edge:male", "edge:female")
    ):
        raise ValueError("ตรวจสอบภาษาและเสียงที่เลือก")
    if voice in ("f3", "m3") and lang not in available():
        raise ValueError("เครื่องนี้ไม่มีเสียงสังเคราะห์สำหรับภาษาที่เลือก")


def audio(raw, seconds, tempo=1.0, pcm=False, source=None):
    inputs = (
        ["-f", "s16le", "-ar", str(RATE), "-ac", "1"]
        if pcm
        else ["-format_whitelist", "wav,mp3,ogg,flac,aac,mov,mp4,m4a,3gp,3g2,mj2"]
    )
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        *([] if source else ["-xerror"]),
        "-nostdin",
        "-protocol_whitelist",
        "file,pipe" if source else "pipe",
        "-threads",
        "1",
        *inputs,
        "-i",
        str(source) if source else "pipe:0",
        "-map",
        "0:a:0",
        "-t",
        str(seconds),
        *(["-af", f"atempo={tempo:.5f}"] if tempo != 1.0 else []),
        "-ac",
        "1",
        "-ar",
        str(RATE),
        "-f",
        "s16le",
        "pipe:1",
    ]
    try:
        result = subprocess.run(cmd, input=raw, capture_output=True, timeout=20, check=True)
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError("อ่านเสียงไม่ได้ ลองใช้ WAV หรือ MP3") from exc
    if len(result.stdout) < SAMPLE // 12:
        raise ValueError("ไฟล์เสียงสั้นเกินไป")
    return result.stdout


def uploaded(file, seconds):
    if not file:
        raise ValueError("กรุณาแนบเสียงพากย์ก่อนสร้างคลิป")
    raw = file.read(24 * 1024**2 + 1)
    if len(raw) > 24 * 1024**2:
        raise ValueError("ไฟล์เสียงต้องไม่เกิน 24 MB")
    # M4A may keep its index at the end, so give the decoder a seekable local input.
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "narration"
        source.write_bytes(raw)
        samples = audio(None, seconds + 1, source=source)
    if len(samples) > (seconds + 0.15) * SAMPLE:
        raise ValueError(f"เสียงพากย์ต้องยาวไม่เกิน {seconds} วินาที")
    return samples[: seconds * SAMPLE].ljust(seconds * SAMPLE, b"\0")


def prepare(folder: Path, lang, voice, scenes, recording, cancel):
    check(lang, voice)
    if voice.startswith("edge:"):
        raise ValueError("ใช้คิวเสียง Edge TTS สำหรับเสียงที่เลือก")
    if voice == "music":
        return
    if voice == "recording":
        if not recording or len(recording) != len(scenes) * 4 * SAMPLE:
            raise ValueError("ไม่พบเสียงพากย์ที่แนบไว้")
        (folder / "voice.pcm").write_bytes(recording)
        return
    with (folder / "voice.pcm").open("wb") as out:
        for scene in scenes:
            if cancel():
                raise codex.Cancelled()
            line = scene["line"].replace("[", "").replace("]", "")
            wav = subprocess.run(
                [
                    "espeak-ng",
                    "--stdin",
                    "-b",
                    "1",
                    "-v",
                    VOICES[lang] + "+" + voice,
                    "-s",
                    "155",
                    "-w",
                    "line.wav",
                ],
                cwd=folder,
                input=line.encode(),
                capture_output=True,
                timeout=10,
                check=False,
            )
            if wav.returncode:
                raise ValueError("สังเคราะห์เสียงไม่สำเร็จ")
            sample = audio((folder / "line.wav").read_bytes(), 25)
            if len(sample) > 3.7 * SAMPLE:
                sample = audio(sample, 4, len(sample) / (3.6 * SAMPLE), True)
            out.write((bytes(SAMPLE // 8) + sample)[: 4 * SAMPLE].ljust(4 * SAMPLE, b"\0"))
    (folder / "line.wav").unlink()
