"""Live per-phase measurements, scoped to the worker running each job."""

import re
from contextvars import ContextVar

sink = ContextVar("progress_sink", default=None)


def report(stage, done=None, total=None):
    notify = sink.get()
    if notify is not None:
        percent = None
        if done is not None and total and 0 <= done <= total:
            percent = min(99, int(100 * done / total))
        notify({"stage": stage, "percent": percent})


def ffmpeg(data, stage, duration):
    stamps = re.findall(rb"out_time_(?:us|ms)=(\d+)\s", (data or b"")[-2048:])
    if stamps:
        report(stage, int(stamps[-1]), round(duration * 1_000_000))


def download(data):
    for line in reversed((data or b"")[-2048:].splitlines()):
        fields = line.strip().split(b"|")
        if len(fields) != 8 or fields[0] != b"AICF":
            continue
        _, vcodec, acodec, size, total, index, count, status = fields
        if status == b"finished":
            report("เตรียมไฟล์และรวมภาพกับเสียง")
            return
        if status != b"downloading":
            continue
        stage = (
            "ดาวน์โหลดเสียง"
            if vcodec == b"none"
            else "ดาวน์โหลดภาพ"
            if acodec == b"none"
            else "ดาวน์โหลดไฟล์"
        )
        if size.isdigit() and total.isdigit() and int(total):
            report(stage, int(size), int(total))
        elif index.isdigit() and count.isdigit() and int(count):
            report(stage + " · จำนวนส่วน", int(index), int(count))
        else:
            report(stage + (" · %.1f MB" % (int(size) / 1e6) if size.isdigit() else ""))
        return


def describe(job, live):
    state = job["state"]
    if state == "COMPLETED":
        return {"stage": "เสร็จแล้ว", "percent": 100}
    if state == "QUEUED":
        return {"stage": "รอเริ่มงาน", "percent": 0}
    if state == "RUNNING":
        return live.get(job["id"], {"stage": "กำลังเริ่ม", "percent": None})
    return None
