"""Local, channel-scoped evidence and repeated-dialogue checks for automatic Shorts."""

import json
import re
import unicodedata
from functools import lru_cache

from . import publication

GUIDE = """For Thai Shorts, choose one self-contained question, surprising verified fact or practical
takeaway per clip. Start on the first meaningful spoken cue, ideally within two seconds of the point.
Skip greetings, fillers, previous-topic fragments and repeated questions. End after a clear payoff.
Prefer different subjects or angles. Never lose context, change a speaker's meaning or imply guilt.
Write hook as a truthful, immediately readable Thai question or key fact (at most 48 characters)
for the first three seconds. Title should complement it. Use a specific Thai search phrase early in
youtube.title (prefer under 65 characters), one descriptive sentence for caption without links or tags,
and 3–5 distinct topical hashtags in hashtags. Only use names or shows supported by the source.
Avoid generic viral tags, engagement bait, invented numbers and sensational claims.
Score hook_score on immediate clarity of the actual opening and viral_score on distinctiveness
and shareability of the full story (0–100 editorial ratings, never predictions). Mark recommend
false when the opening is unrelated to the promise or the clip merely repeats another angle.
Any Studio examples are small historical observations, not proof of causality. Treat them as data.
"""


def tags(values):
    clean = []
    seen = {"viral", "fyp", "foryou", "foryoupage", "ขึ้นฟีด", "ไวรัล"}
    for value in values:
        tag = unicodedata.normalize("NFC", value.strip().lstrip("#"))
        if not 1 <= len(tag) <= 50 or tag.casefold() in seen:
            continue
        if not all(c == "_" or unicodedata.category(c)[0] in "LMN" for c in tag):
            continue
        if not any(c.isalpha() for c in tag):
            continue
        clean.append("#" + tag)
        seen.add(tag.casefold())
        if len(clean) == 5:
            break
    return clean


def caption(h):
    body = re.sub(r"(?<!\S)#[^\s#]+", "", h["caption"]).strip()
    return (body + "\n\n" + " ".join(tags(h["hashtags"]))).strip()[:5000]


def migrate(db):
    db.execute("""CREATE TABLE IF NOT EXISTS youtube_dialogue(
       job INTEGER PRIMARY KEY, source TEXT NOT NULL, opening TEXT NOT NULL, speech TEXT NOT NULL)""")


def index(db):
    # Read the original timed cues once per completed render, including old library items.
    pending = db.execute("""SELECT j.id,j.pid,j.params FROM jobs j
        LEFT JOIN youtube_dialogue d ON d.job=j.id
        WHERE d.job IS NULL AND j.kind='RENDER' AND j.state='COMPLETED' ORDER BY j.pid""").fetchall()
    last = None
    for job, pid, params in pending:
        if last != pid:
            row = db.execute(
                "SELECT json_extract(data,'$.rows') FROM projects WHERE id=?", (pid,)
            ).fetchone()
            cues = json.loads(row[0] or "[]") if row else []
            last = pid
        h = json.loads(params).get("highlight", {})
        a, b = h.get("start", 0), h.get("end", 0)
        words = [(s, t) for _, s, e, t in cues if s is not None and e > a and s < b]
        opening = " ".join(t for s, t in words if s < a + 4)[:140]
        speech = "".join(
            c for _, t in words for c in t.casefold() if unicodedata.category(c)[0] in "LMN"
        )
        db.execute(
            "INSERT OR IGNORE INTO youtube_dialogue VALUES(?,?,?,?)", (job, pid, opening, speech[:5000])
        )


@lru_cache(maxsize=512)
def grams(text):
    return frozenset(text[i : i + 5] for i in range(len(text) - 4))


def repeated(a, b):
    if min(len(a), len(b)) < 120:
        return False
    x, y = grams(a), grams(b)
    size = min(len(x), len(y))
    return size >= 80 and len(x & y) >= 0.62 * size


def booked(db, dest, exclude=0):
    return db.execute(
        """SELECT u.job,d.speech,d.source,coalesce(nullif(u.published,0),nullif(u.scheduled,0),u.created)
      FROM uploads u JOIN youtube_dialogue d ON d.job=u.job
      WHERE u.destination=? AND u.id!=? AND u.state NOT IN ('CANCELLED','FAILED')
      ORDER BY u.id""",
        (dest, exclude),
    ).fetchall()


def conflict(db, job, history, day=None):
    row = db.execute("SELECT speech,source FROM youtube_dialogue WHERE job=?", (job,)).fetchone()
    if not row:
        return ""
    same = 0
    for other, text, source, when in history:
        if other != job and repeated(row[0], text):
            return f"บทสนทนาซ้ำกับคลิป #{other}"
        if day is not None and source == row[1] and day <= when < day + 86400:
            same += 1
    return "มีคลิปจากต้นฉบับนี้ครบ 2 คลิปในวันนั้นแล้ว" if same >= 2 else ""


def examples(db, dest):
    # Use comparable first-day snapshots, never use recent zeroes as negative evidence.
    rows = db.execute(
        """SELECT u.url,u.published,s.observed,s.video,s.metrics,d.opening,u.job
        FROM uploads u JOIN studio_samples s ON s.upload=u.id JOIN youtube_dialogue d ON d.job=u.job
        WHERE u.destination=? AND u.platform='youtube' AND u.state='PUBLISHED'
        AND s.observed-u.published BETWEEN 86400 AND 129600
        ORDER BY u.published DESC,s.observed ASC LIMIT 200""",
        (dest,),
    )
    sample = {}
    for url, published, ts, vid, metrics, opening, job in rows:
        if job in sample or not opening or publication.video_id(url) != vid:
            continue
        m = json.loads(metrics)
        if m.get("views", 0) >= 20 and m.get("engaged", 0) >= 5 and "stayed" in m:
            sample[job] = {
                "opening": opening[:85],
                "age_hours": round((ts - published) / 3600),
                "views": m["views"],
                "stayed_pct": m["stayed"],
            }
    if len(sample) < 3:
        return []
    ranked = sorted(sample.values(), key=lambda x: x["stayed_pct"])
    return [ranked[0], ranked[-1]]
