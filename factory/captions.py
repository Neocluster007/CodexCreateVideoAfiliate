"""Read original timed captions from YouTube JSON3 without inventing speech or timings."""

import json
from pathlib import Path


def parse_json3(text):
    events = json.loads(text)["events"]
    rows = []
    for event in events:
        line = " ".join("".join(seg.get("utf8", "") for seg in event.get("segs", [])).split())
        if not line:
            continue
        start, duration = event.get("tStartMs"), event.get("dDurationMs")
        if not isinstance(start, int) or not isinstance(duration, int) or start < 0 or duration <= 0:
            continue
        a, b = start / 1000, (start + duration) / 1000
        if rows and a < rows[-1][1]:
            raise ValueError("Unordered captions")
        if rows and a == rows[-1][1]:
            rows[-1][3] += " " + line
            rows[-1][2] = max(rows[-1][2], b)
            continue
        if rows:
            # In rolling captions the previous line remains visible after the next starts.
            rows[-1][2] = min(rows[-1][2], a)
        rows.append([len(rows) + 1, a, b, line])
    return rows


def read_track(folder, name, parse):
    path = Path(folder) / name
    if not path.is_file() or path.is_symlink() or path.stat().st_size > 8000000:
        return []
    try:
        return parse(path.read_text(encoding="utf-8-sig", errors="replace"))
    except (TypeError, AttributeError, KeyError, ValueError, OverflowError):
        return []
