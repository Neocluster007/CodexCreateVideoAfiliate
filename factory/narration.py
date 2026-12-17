"""Fit a continuous narration to four-second scenes without cutting through words."""

import sys
from array import array
from itertools import accumulate

from . import codex, series_audio

SECOND = series_audio.SAMPLE  # bytes, mono s16le
SLOT = SECOND * 4
WINDOW = SECOND // 100


class BadTake(ValueError):
    """An unusable recording cannot be repaired by retrying FFmpeg."""


def _pauses(pcm):
    samples = array("h", pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    step = WINDOW // 2
    peaks = []
    for i in range(0, len(samples), step):
        chunk = samples[i : i + step]
        peaks.append(max(max(chunk), -min(chunk)))
    threshold = max(45, min(400, sorted(peaks)[int(0.9 * len(peaks))] * 0.025))
    voiced = [i for i, peak in enumerate(peaks) if peak > threshold]
    if len(voiced) < 10:
        raise BadTake("เสียงพากย์เบาหรือสั้นเกินไป")
    gaps = [(a + 1, b) for a, b in zip(voiced, voiced[1:], strict=False) if b - a - 1 >= 18]
    return voiced[0], gaps, voiced[-1] + 1


def _boundaries(lines, start, gaps, end):
    # Match pauses in order. Longer pauses beat short breaths, and text length
    # helps disambiguate extra/missing pauses without inventing hard cuts.
    weights = [max(3, sum(c.isalnum() for c in text)) ** 0.65 for text in lines]
    unit = (end - start) / len(lines)
    paths = [(0, [])] * (len(gaps) + 1)
    for i, weight in enumerate(accumulate(weights[:-1]), 1):
        target = start + weight / sum(weights) * (end - start)
        prev, paths = paths, [(0, [])]
        for j, (left, right) in enumerate(gaps):
            distance = abs((left + right) / 2 - target) / unit
            reward = 1 + min(1, (right - left) / 65) - distance
            score, cuts = prev[j]
            paths.append(
                max(
                    paths[-1],
                    prev[j + 1],
                    (score + reward, cuts + [(i, left, right)]),
                    key=lambda p: p[0],
                )
            )
    return paths[-1][1]


def _fit(chunk, count):
    size = SLOT * count
    # Leave a little space on either side. A run with no detectable pauses
    # stays continuous, even across frame changes.
    target = size - SECOND // 4
    tempo = len(chunk) / target
    if tempo > 1.8:
        raise BadTake("บทพากย์ยาวเกินช่วงภาพ กรุณาลองพากย์ใหม่")
    if tempo > 1 or (count > 1 and tempo < 0.96):
        chunk = series_audio.audio(chunk, count * 4 + 1, max(0.8, tempo), pcm=True)
    padding = bytes(SECOND // 8)
    if len(chunk) + len(padding) > size:
        raise BadTake("ปรับความยาวเสียงให้ตรงภาพไม่ได้ กรุณาลองพากย์ใหม่")
    return (padding + chunk).ljust(size, b"\0")


def align(wav, lines, indices, cancel):
    pcm = series_audio.audio(wav, 151)
    start, gaps, end = _pauses(pcm)
    if end - start < len(lines) * 25:
        raise BadTake("เสียงพากย์สั้นผิดปกติ อาจได้รับเสียงไม่ครบตอน")
    cuts = _boundaries(lines, start, gaps, end)
    # Legacy caches can leave holes. Never splice cached audio into mid-speech.
    for i in range(1, len(lines)):
        if indices[i] != indices[i - 1] + 1 and not any(c[0] == i for c in cuts):
            raise BadTake("ไม่พบจังหวะพักสำหรับต่อกับเสียงเดิม กรุณาลองพากย์ใหม่")
    track = bytearray()
    previous = 0
    for index, left, right in cuts + [(len(lines), end, end)]:
        if cancel():
            raise codex.Cancelled()
        chunk = pcm[max(0, start - 5) * WINDOW : (left + 5) * WINDOW]
        track.extend(_fit(chunk, index - previous))
        start, previous = right, index
    return bytes(track), len(cuts) + 1
