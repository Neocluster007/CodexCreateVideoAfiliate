"""Original score, sound effects, speech ducking and measured two-pass mastering."""

import json
import wave

import numpy as np

from . import media
from .topic_voice import HZ, save_wave


def pcm(path):
    with wave.open(str(path)) as f:
        if f.getframerate() != HZ or f.getnchannels() != 1 or f.getsampwidth() != 2:
            raise ValueError("รูปแบบเสียงพากย์ไม่ตรง")
        return np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype(np.float64)


def rms(signal):
    return np.sqrt(np.mean(signal**2))


def score(folder, plan):
    bed = np.zeros(HZ * 60)
    effects = np.zeros_like(bed)
    rng = np.random.default_rng(739)

    def note(track, when, pitch, length, level, soft=False):
        start = round(when * HZ)
        part = track[start : start + round(length * HZ)]
        t = np.arange(len(part)) / HZ
        phase = t * 2 * np.pi * 440 * 2 ** ((pitch - 69) / 12)
        attack = 0.36 if soft else 0.016
        envelope = (
            np.minimum(t / attack, 1)
            * np.exp(-(1.8 if soft else 4.2) * t / length)
            * np.minimum(1, (length - t) / 0.24)
        )
        part += (
            level
            * envelope
            * (np.sin(phase) + 0.23 * np.sin(phase * 2.003) + 0.065 * np.sin(phase * 3.01))
        )

    chords = [
        (38, 45, 54, 57, 62, 64, 69),
        (35, 42, 50, 57, 59, 62, 66),
        (31, 38, 50, 55, 57, 59, 62),
        (33, 40, 52, 57, 59, 62, 64),
    ]
    for i, shot in enumerate(plan["scenes"]):
        start = shot["start"]
        span = shot["end"] - start
        chord = chords[i % 4]
        for j in (0, 1, 2):
            note(bed, start, chord[j], span + 1, 0.35 if j else 0.64, True)
        for k, pitch in enumerate([3, 4, 6, 5, 4, 3, 5, 4]):
            at = start + k * span / 8
            note(bed, at, chord[pitch], 1.35, 0.53 if k % 2 else 0.75)
            note(bed, at + 0.25, chord[pitch], 1.2, 0.125)
        if i in (0, 3, 7, 11):
            note(effects, start, 38, 1.7, 0.95)
            note(effects, start + 0.09, 81, 1.9, 0.19)
        else:
            # Soft filtered wind sweeping across a dissolve.
            s = int((start - 0.25) * HZ)
            n = round(0.52 * HZ)
            air = np.convolve(rng.normal(size=n), np.hanning(85) / 85, mode="same")
            effects[s : s + n] += air * np.hanning(n)
    ref = pcm(folder / "narration.wav")
    for file, buf, db in (("score.wav", bed, 18.5), ("effects.wav", effects, 29)):
        save_wave(folder / file, buf * (rms(ref) / rms(buf)) * 10 ** (-db / 20))


def ff(folder, cancel, *args, **kwargs):
    return media.run(
        folder,
        ["ffmpeg", "-nostdin", "-nostats", "-y", "-filter_complex_threads", "2", *args],
        cancel,
        production=True,
        **kwargs,
    )


def measure(folder, file, cancel):
    _, err = ff(
        folder,
        cancel,
        "-i",
        file,
        "-map",
        "0:a:0",
        "-af",
        "loudnorm=I=-14.25:TP=-1.8:LRA=9:print_format=json",
        "-f",
        "null",
        "-",
    )
    stats = json.loads(err[err.rindex("{") : err.rindex("}") + 1])
    result = {
        k: float(stats[k]) for k in ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")
    }
    if not all(np.isfinite(v) for v in result.values()):
        raise ValueError("ตรวจระดับเสียงไม่ผ่าน")
    return result


def mix(folder, plan, cancel):
    score(folder, plan)
    graph = (
        "[0:a]asplit=2[speech][key];[1:a]afade=t=in:d=1.2,afade=t=out:st=58:d=2[bed];"
        "[key]apad=whole_dur=60[keypad];[bed][keypad]sidechaincompress=threshold=0.024:ratio=2:attack=18:release=360:link=average[duck];"
        "[speech][duck][2:a]amix=inputs=3:duration=longest:normalize=0,acompressor=threshold=0.13:ratio=3:attack=1:release=100:makeup=1.4,apad=whole_dur=60,atrim=duration=60[mix]"
    )
    ff(
        folder,
        cancel,
        "-i",
        "narration.wav",
        "-i",
        "score.wav",
        "-i",
        "effects.wav",
        "-filter_complex",
        graph,
        "-map",
        "[mix]",
        "-ar",
        "48000",
        "-c:a",
        "pcm_f32le",
        "mix.wav",
    )
    info = measure(folder, "mix.wav", cancel)
    norm = "loudnorm=I=-14.25:TP=-1.8:LRA=9:linear=true:measured_I={input_i}:measured_TP={input_tp}:measured_LRA={input_lra}:measured_thresh={input_thresh}:offset={target_offset}".format(
        **info
    )
    ff(
        folder,
        cancel,
        "-i",
        "mix.wav",
        "-map",
        "0:a:0",
        "-af",
        norm + ",aresample=48000,aformat=channel_layouts=mono,apad=whole_dur=60,atrim=duration=60",
        "-ar",
        "48000",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "master.tmp.m4a",
    )
    (folder / "master.tmp.m4a").replace(folder / "master.m4a")


def correlations(ref, actual, scenes):
    scores = []
    for shot in scenes:
        a, b = round(shot["voice_start"] * HZ), round(shot["voice_end"] * HZ)
        if not 0 <= a < b <= min(len(ref), len(actual)):
            raise ValueError("เสียงพากย์ไม่ครบตามไทม์ไลน์")
        x, y = ref[a:b], actual[a:b]
        value = np.mean(x * y) / max(1, rms(x) * rms(y))
        if not np.isfinite(value) or value < 0.75 or rms(x) < 40:
            raise ValueError(f"ตรวจไม่พบเสียงพากย์ตรงต้นฉบับ ฉาก {len(scores) + 1}")
        scores.append(round(float(value), 4))
    return scores
