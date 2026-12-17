"""Free Edge speech for series. Continuous narration drives picture cuts and captions."""

import base64
import functools
import hashlib
import io
import json
import math
import tempfile
import unicodedata
from pathlib import Path

import numpy as np

from . import codex, progress, series_audio

# Paired voices, male then female. Short names are the only accepted choices.
PAIRS = {
    "th": ("th-TH-NiwatNeural", "th-TH-PremwadeeNeural"),
    "en": ("en-US-GuyNeural", "en-US-JennyNeural"),
    "ja": ("ja-JP-KeitaNeural", "ja-JP-NanamiNeural"),
    "zh": ("zh-CN-YunxiNeural", "zh-CN-XiaoxiaoNeural"),
    "id": ("id-ID-ArdiNeural", "id-ID-GadisNeural"),
    "vi": ("vi-VN-NamMinhNeural", "vi-VN-HoaiMyNeural"),
    "es": ("es-ES-AlvaroNeural", "es-ES-ElviraNeural"),
    "de": ("de-DE-ChristophNeural", "de-DE-TanjaNeural"),
    "fr": ("fr-FR-YvesNeural", "fr-FR-YvetteNeural"),
    "ko": ("ko-KR-InJoonNeural", "ko-KR-SunHiNeural"),
}
SAMPLES = {
    "th": "ขายกาแฟได้วันละแปดสิบแก้ว หักต้นทุนแล้วจะเหลือเท่าไหร่",
    "en": "After selling eighty cups of coffee, how much is left after costs?",
    "ja": "コーヒーを八十杯売ると、いくら残るでしょうか。",
    "zh": "卖出八十杯咖啡，扣掉成本还能剩多少钱？",
    "id": "Berapa sisa uang setelah menjual delapan puluh gelas kopi?",
    "vi": "Bán tám mươi ly cà phê thì còn lại bao nhiêu tiền?",
    "es": "Si vendemos ochenta cafés, ¿cuánto nos queda?",
    "de": "Wie viel bleibt nach achtzig verkauften Tassen Kaffee übrig?",
    "fr": "Après avoir vendu quatre-vingts cafés, combien reste-t-il ?",
    "ko": "커피 팔십 잔을 팔면 얼마가 남을까요?",
}
OPTIONS = ("edge:male", "edge:female")


def resolve(lang, voice):
    if lang not in PAIRS or voice not in OPTIONS:
        raise ValueError("เลือกภาษาและเสียง Edge TTS ที่รองรับ")
    return PAIRS[lang][OPTIONS.index(voice)]


def status(db):
    row = db.execute("SELECT voice FROM series_voice WHERE id=1").fetchone()
    return {
        "default": row[0] if row else OPTIONS[0],
        "voices": PAIRS,
        "languages": series_audio.LANGUAGES,
    }


def configure(engine, voice):
    resolve("th", voice)
    with engine.db() as db:
        db.execute("INSERT OR REPLACE INTO series_voice VALUES(1,?)", (voice,))
        return status(db)


@functools.lru_cache(maxsize=20)
def preview(lang, voice):
    from .topic_voice import save_wave, sentence

    name = resolve(lang, voice)
    with tempfile.TemporaryDirectory() as tmp:
        pcm, _, _ = sentence(Path(tmp), 0, SAMPLES[lang], name, lambda: False, lang, rate=RATE)
    buf = io.BytesIO()
    save_wave(buf, pcm)
    return {"wav": base64.b64encode(buf.getvalue()).decode("ascii"), "name": name}


RATE = "-3%"
HZ = series_audio.RATE


def groups(lines):
    # Keep adjacent phrases in one take, below the service's long-utterance limit.
    group = []
    for line in lines:
        if group and (len(group) == 4 or sum(map(len, group)) + len(line) > 165):
            yield group
            group = []
        group.append(line)
    if group:
        yield group


def keys(name, lines):
    # Adjacent sentences affect prosody. Never reuse a slice out of context.
    digest = hashlib.sha256(json.dumps([name, RATE, 2, lines]).encode()).hexdigest()
    return [f"{digest}-{i}" for i in range(len(lines))]


def cached_count(db, job, name, plan):
    lines = plan.get("readings") or [s["line"] for s in plan["scenes"]]
    hashes = {r[0] for r in db.execute("SELECT digest FROM edge_lines WHERE render=?", (job,))}
    return sum(
        len(group)
        if hashes.issuperset(keys(name, group))
        else sum(keys(name, [line])[0] in hashes for line in group)
        for group in groups(lines)
    )


def canonical(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFKC", text).casefold()
        if c.isalnum() or unicodedata.category(c).startswith("M")
    )


def boundaries(lines, words):
    """Match complete phrases in order. Never infer a cut from character counts."""
    words = [(a, b, token) for a, b, w in words if (token := canonical(w))]
    if any(not (math.isfinite(a) and math.isfinite(b) and 0 <= a <= b) for a, b, _ in words):
        return None
    if "".join(w for _, _, w in words) != "".join(map(canonical, lines)):
        return None
    cuts = []
    offset = 0
    for line in lines[:-1]:
        target = canonical(line)
        matched = ""
        while offset < len(words) and len(matched) < len(target):
            matched += words[offset][2]
            offset += 1
        if matched != target or not 0 < offset < len(words):
            return None
        end, start = words[offset - 1][1], words[offset][0]
        if not 0 < end <= start + 0.03:
            return None
        # Change picture a few frames before speech, during the breath.
        cuts.append(round(max((end + start) / 2, start - 0.105) * HZ))
    return cuts


def take(folder, index, lines, name, lang, cancel):
    from .topic_voice import TakeTooLong, save_wave, sentence, speech_text

    phrases = [speech_text(line, lang) for line in lines]
    if any(not canonical(s) for s in phrases):
        raise ValueError(f"ไม่มีข้อความให้พากย์ในช่วงฉาก {index + 1}–{index + len(lines)}")
    joined = " ".join(
        text if i == len(lines) - 1 or text.endswith(tuple(".,!?。！？、，…")) else text + ","
        for i, text in enumerate(phrases)
    )
    try:
        pcm, words, _ = sentence(folder, index, joined, name, cancel, lang, rate=RATE)
    except TakeTooLong:
        if len(lines) == 1:
            raise
        return None
    cuts = boundaries(phrases, words) if len(lines) > 1 else []
    if cuts is None:
        return None
    buf = io.BytesIO()
    save_wave(buf, pcm)
    samples = np.frombuffer(series_audio.audio(buf.getvalue(), 24), dtype="<i2").astype(float)
    points = [0, *cuts, len(samples)]
    if any(b - a < HZ * 0.18 for a, b in zip(points, points[1:], strict=False)):
        return None
    # One level adjustment per breath group. Preserve dynamics and leave headroom.
    active = samples[np.abs(samples) > 180]
    if len(active) < HZ * 0.025:
        raise ValueError("ไม่พบเสียงพากย์")
    samples *= min(3.0, 4700 / np.sqrt(np.mean(active**2)))
    samples = 30000 * np.tanh(samples / 30000)
    fade = np.linspace(0, 1, round(0.006 * HZ))
    samples[: len(fade)] *= fade
    samples[-len(fade) :] *= fade[::-1]
    # These are cache boundaries only. Concatenate losslessly within each group.
    return [part.astype("<i2").tobytes() for part in np.split(samples, cuts)]


def prepare(engine, job, work, lang, voice, scenes, cancel, fps=24):
    name = resolve(lang, voice)
    lines = [s["line"] for s in scenes]
    track = bytearray(round(HZ * 0.10) * 2)
    starts = []
    reused = group_count = 0

    def append(group, folder):
        nonlocal reused, group_count
        if cancel():
            raise codex.Cancelled()
        i = len(starts)
        progress.report(f"Edge TTS · พากย์ฉาก {i + 1}–{i + len(group)}/{len(lines)}", i, len(lines))
        hashes = keys(name, group)
        with engine.db() as db:
            rows = [
                db.execute(
                    "SELECT pcm FROM edge_lines WHERE render=? AND digest=?", (job, key)
                ).fetchone()
                for key in hashes
            ]
            partial = len(group) > 1 and any(
                db.execute(
                    "SELECT 1 FROM edge_lines WHERE render=? AND digest=?", (job, keys(name, [line])[0])
                ).fetchone()
                for line in group
            )
        if all(row and row[0] and len(row[0]) % 2 == 0 for row in rows):
            chunks = [row[0] for row in rows]
            reused += len(group)
        else:
            chunks = None if partial else take(folder, i, group, name, lang, cancel)
            if not chunks:
                # Some locales expand numerals or merge words across lines.
                if len(group) == 1:
                    raise ValueError(f"เสียงฉาก {i + 1} สั้นเกินไป")
                for line in group:
                    append([line], folder)
                return
            with engine.db() as db:
                db.executemany(
                    "INSERT OR REPLACE INTO edge_lines VALUES(?,?,?)",
                    [(job, k, v) for k, v in zip(hashes, chunks, strict=True)],
                )
        group_count += 1
        if i:
            track.extend(
                bytes(round(HZ * (0.22 if lines[i - 1].endswith(("?", "!", "？", "！")) else 0.15)) * 2)
            )
        for j, chunk in enumerate(chunks):
            start = len(track) // 2 - (round(HZ * 0.07) if j == 0 else 0)
            starts.append(round(start * fps / HZ) if starts else 0)
            track.extend(chunk)

    with tempfile.TemporaryDirectory(dir=work) as tmp:
        for group in groups(lines):
            append(group, Path(tmp))
    if cancel():
        raise codex.Cancelled()
    end = math.ceil((len(track) / 2 / HZ + 0.42) * fps)
    track.extend(bytes(2 * round(end * HZ / fps) - len(track)))
    (work / "voice.pcm").write_bytes(track)
    return {
        "cached_scenes": reused,
        "take_scenes": len(lines) - reused,
        "speech_groups": group_count,
        "fps": fps,
        "frame_ends": starts[1:] + [end],
        "rate": RATE,
    }


def verify(work, timing, cancel):
    """Check the final AAC mix against the voice track on each actual shot."""
    if cancel():
        raise codex.Cancelled()
    ends = [round(f * HZ / timing["fps"]) for f in timing["frame_ends"]]
    reference = np.fromfile(work / "voice.pcm", dtype="<i2").astype(float)
    mixed = np.frombuffer(
        series_audio.audio(None, math.ceil(ends[-1] / HZ) + 1, source=work / "clip.mp4"), dtype="<i2"
    ).astype(float)
    if len(reference) != ends[-1] or len(mixed) < ends[-1] - 1024:
        raise ValueError("ความยาวเสียงพากย์ในวิดีโอไม่ครบ")
    start = 0
    for i, end in enumerate(ends):
        stop = min(len(mixed), end)
        x, y = reference[start:stop], mixed[start:stop]
        score = np.mean(x * y) / max(1, np.sqrt(np.mean(x * x) * np.mean(y * y)))
        if not np.isfinite(score) or score < 0.4:
            raise ValueError(f"ตรวจไม่พบเสียงพากย์ที่ตรงกับฉาก {i + 1} ในไฟล์วิดีโอ")
        start = end
