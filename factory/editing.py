"""One global policy for new downloaded sources, with a snapshot per project."""

import json
from typing import Literal

from pydantic import BaseModel, Field

from . import videos
from .layout import RenderOptions


class EditingRule(BaseModel, extra="forbid"):
    workflow: Literal["MANUAL", "REVIEW", "AUTO"] = "MANUAL"
    count: int = Field(3, ge=1, le=12)
    minimum: int = Field(30, ge=1, le=3600)
    maximum: int = Field(90, ge=1, le=3600)
    score: int = Field(75, ge=0, le=100)
    preferences: str = Field("", max_length=1500)
    render: RenderOptions = Field(default_factory=RenderOptions)


def current(db):
    row = db.execute("SELECT value FROM config WHERE key='editing_rule'").fetchone()
    return json.loads(row[0]) if row else None


def schedule(engine, db, rule, job=None):
    if not rule or rule["workflow"] == "MANUAL":
        return 0
    rows = db.execute(
        """SELECT d.video FROM downloads d JOIN jobs j ON d.job=j.id
        LEFT JOIN jobs a ON a.id=d.import_job
        WHERE j.state='COMPLETED' AND d.downloaded_at IS NOT NULL AND d.cleaned_at IS NULL
        AND d.project IS NULL AND d.sha IS NOT NULL AND (? IS NULL OR j.id=?)
        AND (a.id IS NULL OR a.state IN ('CANCELLED','FAILED')) ORDER BY j.id""",
        (job, job),
    ).fetchall()
    count = 0
    for row in rows:
        video = row["video"]
        if not videos.present(engine, video):
            continue
        jid = engine.submit(db, "", "AUTO_IMPORT", {"video": video, "rule": rule})
        db.execute("UPDATE downloads SET import_job=? WHERE video=?", (jid, video))
        count += 1
    return count


def save(engine, model, include_existing=False):
    rule = model.model_dump()
    if rule["minimum"] > rule["maximum"]:
        raise ValueError("ความยาวสูงสุดต้องไม่น้อยกว่าความยาวขั้นต่ำ")
    with engine.db() as db:
        db.execute(
            "INSERT OR REPLACE INTO config VALUES('editing_rule',?)",
            (json.dumps(rule, ensure_ascii=False),),
        )
        if rule["workflow"] == "MANUAL":
            db.execute("""UPDATE jobs SET state='CANCELLED',cancel=1
                WHERE kind='AUTO_IMPORT' AND state='QUEUED'""")
        return {"queued": schedule(engine, db, rule) if include_existing else 0}


def select(plan, rule):
    """Filter validated, score-ranked, cue-aligned highlights. Never fabricate boundaries."""
    return [
        h
        for h in plan["highlights"]
        if h["score"] >= rule["score"]
        and rule["minimum"] <= round(h["end"] - h["start"], 3) <= rule["maximum"]
    ][: rule["count"]]


def decide(db, p, plan, initial):
    rule = p.get("editing_rule")
    if (
        not initial
        or not rule
        or not (p["managed"] or p.get("auto_upload"))
        or not p["rows"]
        or p["rows"][0][1] is None
    ):
        p.pop("selection", None)
        return plan, False
    accepted = select(plan, rule)
    enabled = (current(db) or {}).get("workflow")
    auto = bool(accepted and enabled == "AUTO" and rule["workflow"] == "AUTO")
    p["selection"] = {"eligible": len(accepted), "total": len(plan["highlights"]), "automatic": auto}
    # If nothing matches, leave the full draft for a human decision. No render or cleanup.
    return ({"highlights": accepted} if accepted else plan), auto


def automation(engine, enabled):
    """Apply the saved preferences, including downloads that arrived before Start."""
    with engine.lock:
        saved = engine.config().get("editing_rule")
        if not saved:
            raise ValueError("บันทึกเกณฑ์ตัดต่อก่อนเริ่มระบบ")
        model = EditingRule.model_validate({**saved, "workflow": "AUTO" if enabled else "MANUAL"})
        return save(engine, model, include_existing=enabled)
