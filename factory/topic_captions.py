"""Thai phrase breaks and per-word emphasis from Edge boundaries, not equal time slices."""

import difflib
import unicodedata
from functools import lru_cache
from pathlib import Path

from PIL import ImageFont

from .media import clean, stamp

FONT = Path(__file__).resolve().parents[1] / "web/fonts/NotoSansThai.ttf"
HEADER = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Narrator,Noto Sans Thai,84,&H00FFFFFF,&H003EDBFF,&H00151010,&H77000000,-1,0,0,0,100,100,0,0,1,5,3,5,85,85,380,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def tokens(shot):
    # Preserve subtitle orthography (e.g. years) when its spoken form is longer.
    text = " ".join(clean(shot["line"]).split())
    plain = text.replace(" ", "")
    positions = [i for i, c in enumerate(text) if c != " "] + [len(text)]
    words = shot["words"]
    src = "".join(w[2].replace(" ", "") for w in words)
    match = difflib.SequenceMatcher(None, src, plain, autojunk=False)
    cuts = {0: 0, len(src): len(plain)}
    for a, b, n in match.get_matching_blocks():
        for j in range(n):
            cuts[a + j] = b + j
    cuts[0] = 0
    parts = []
    start = offset = left = 0
    for i, (_, end, word) in enumerate(words):
        offset += len(word.replace(" ", ""))
        if offset not in cuts:
            continue
        right = positions[cuts[offset]]
        if right <= left or (right < len(text) and unicodedata.category(text[right]).startswith("M")):
            continue
        parts.append((words[start][0], end, text[left:right]))
        start = i + 1
        left = right
    if not parts or left != len(text):
        raise ValueError("จับคู่ซับกับเสียงไม่ได้")
    return parts


def phrases(parts, measure):
    # Find readable single/two-line units; prefer real pauses or explicit spaces.
    @lru_cache(None)
    def best(i):
        if i == len(parts):
            return 0, []
        answer = (float("inf"), [])
        for j in range(i + 1, len(parts) + 1):
            segment = parts[i:j]
            duration = segment[-1][1] - segment[0][0]
            if duration > 3.2 and j > i + 1:
                break
            text = "".join(t[2] for t in segment)
            split = None
            if measure(text.strip()) > 850:
                options = []
                for k in range(i + 1, j):
                    before = "".join(w[2] for w in parts[i:k])
                    after = "".join(w[2] for w in parts[k:j])
                    a, b = measure(before.strip()), measure(after.strip())
                    if max(a, b) <= 850:
                        options.append((abs(a - b) - (180 if before.endswith(" ") else 0), k))
                if not options:
                    break
                split = min(options)[1]
            following, remaining = best(j)
            cost = (
                following
                + 1.0
                + (duration - 1.8) ** 2
                + (0 if text.endswith(" ") or j == len(parts) else 0.5)
            )
            if cost < answer[0]:
                answer = (cost, [(i, j, split)] + remaining)
        return answer

    result = best(0)[1]
    if not result:
        raise ValueError("ข้อความซับยาวเกินจอ")
    return result


def ass_time(t):
    return stamp(round(t * 100) / 100).replace(",", ".")[1:-1]


def write(folder, plan):
    font = ImageFont.truetype(str(FONT), 72)
    font.set_variation_by_axes([700, 100])
    measure = lru_cache(4096)(font.getlength)
    ass = [HEADER]
    srt = []
    for shot in plan["scenes"]:
        parts = tokens(shot)
        key = shot["keyword"].strip()
        text = "".join(w[2] for w in parts)
        key_at = text.find(key)
        for i, j, split in phrases(parts, measure):
            words = [w[2] for w in parts[i:j]]
            if split:
                words[split - i - 1] = words[split - i - 1].rstrip() + "\n"
            words[-1] = words[-1].rstrip()
            begin = parts[i][0]
            end = min(parts[j][0] if j < len(parts) else shot["end"], parts[j - 1][1] + 0.14)
            srt.append(f"{len(srt) + 1}\n{stamp(begin)} --> {stamp(end)}\n{''.join(words)}\n\n")
            for active in range(i, j):
                a = parts[active][0]
                b = parts[active + 1][0] if active + 1 < j else end
                if b <= a:
                    continue
                rendered = r"{\an5\pos(540,1370)}"
                offset = sum(len(w[2]) for w in parts[:i])
                for k, word in enumerate(words, i):
                    highlight = (
                        key_at >= 0 and offset < key_at + len(key) and offset + len(parts[k][2]) > key_at
                    )
                    color = "26DAFF" if k == active else ("73EAFF" if highlight else "FFFFFF")
                    rendered += "{\\1c&H" + color + "&}" + word.replace("\n", r"\N")
                    offset += len(parts[k][2])
                ass.append(f"Dialogue: 0,{ass_time(a)},{ass_time(b)},Narrator,,0,0,0,,{rendered}\n")
    (folder / "sub.ass").write_text("".join(ass), encoding="utf8")
    (folder / "sub.srt").write_text("".join(srt), encoding="utf8")
