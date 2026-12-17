"""Deterministic local media operations. The director never supplies filter syntax."""

import json
import os
import re
import subprocess
import time

from . import layout, progress
from .codex import Cancelled, stop
from .director import parse_subs


def run(
    folder,
    args,
    cancelled=lambda: False,
    timeout=7200,
    measurement=None,
    binary=False,
    *,
    production=False,
):
    program, *args = args
    cmd = [
        program,
        "-hide_banner",
        "-protocol_whitelist",
        "file,pipe",
        "-format_whitelist",
        "image2,jpeg_pipe,png_pipe,wav,mov,mp4,m4a,3gp,3g2,mj2"
        if production
        else "mov,matroska,webm,avi,flv,mpeg,mpegts,asf,ogg,mp4,m4a,3gp,3g2,mj2",
        *map(str, args),
    ]
    if program == "ffmpeg":
        # Bound decoder and filter pools when several processes share the CPU.
        cmd[1:1] = ["-threads", "2", "-filter_threads", "2"]
    if measurement:
        progress.report(measurement[0], 0, measurement[1])
        cmd[1:1] = ["-progress", "pipe:1"]
    p = subprocess.Popen(
        cmd,
        cwd=folder,
        stdin=subprocess.DEVNULL,
        stdout=-1,
        stderr=-1,
        start_new_session=os.name != "nt",
    )
    until = time.monotonic() + timeout
    try:
        while True:
            if cancelled():
                raise Cancelled()
            if time.monotonic() > until:
                raise TimeoutError("FFmpeg timed out")
            try:
                out, err = p.communicate(timeout=0.5)
                break
            except subprocess.TimeoutExpired as exc:
                if measurement:
                    progress.ffmpeg(exc.output, *measurement)
                continue
    finally:
        if p.poll() is None:
            stop(p)
    if p.returncode:
        raise ValueError(program + " failed: " + err.decode(errors="replace")[-400:])
    return (out if binary else out.decode(errors="replace")), err.decode(errors="replace")


def ff(folder, cancel, *args, measurement=None):
    return run(folder, ["ffmpeg", "-y", "-nostats", *args], cancel, measurement=measurement)


def inspect(folder, cancel, source="source"):
    raw, _ = run(
        folder,
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", source],
        cancel,
    )
    info = json.loads(raw)
    streams = info["streams"]
    video = next(
        (
            s
            for s in streams
            if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")
        ),
        None,
    )
    duration = float(info["format"].get("duration", 0))
    if not video or not 0 < duration <= 86400 or video["width"] * video["height"] > 34000000:
        raise ValueError("Unsupported video or duration")
    subs = []
    tracks = [s for s in streams if s["codec_type"] == "subtitle"]
    for track in sorted(tracks, key=lambda s: s.get("tags", {}).get("language") not in ("tha", "th")):
        try:
            data, _ = ff(
                folder, cancel, "-i", source, "-map", f"0:{track['index']}", "-f", "srt", "pipe:1"
            )
            subs = parse_subs(data)
            if subs:
                break
        except ValueError:
            continue  # bitmap subtitle tracks cannot be transcribed locally
    return {
        "duration": duration,
        "width": video["width"],
        "height": video["height"],
        "codec": video["codec_name"],
        "stream": video["index"],
        "audio": any(s["codec_type"] == "audio" for s in streams),
        "sub_tracks": len(tracks),
    }, subs


def extract_audio(folder, cancel, source="source"):
    ff(folder, cancel, "-v", "error", "-i", source, "-vn", "-ac", "1", "-ar", "16000", "audio.wav")


def speech_file(folder, kind, cancel, source="source"):
    if kind == "audio":
        extract_audio(folder, cancel, source)
        return folder / "audio.wav"
    ff(
        folder,
        cancel,
        "-v",
        "error",
        "-i",
        source,
        "-vf",
        "fps=1,scale=320:-2",
        "-c:v",
        "libx264",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "aac",
        "speech.mp4",
    )
    return folder / "speech.mp4"


def signals(folder, meta, mode, cancel, source="source"):
    _, log = ff(
        folder,
        cancel,
        "-i",
        source,
        "-map",
        f"0:{meta['stream']}",
        "-an",
        "-vf",
        # Keep the progress clock advancing even across long shots with no scene boundary.
        "fps=3,scale=256:-2,split[clock][scenes];"
        "[scenes]select='gt(scene,0.30)',showinfo,nullsink;[clock]null",
        "-f",
        "null",
        "-",
        measurement=("ตรวจฉาก", meta["duration"]),
    )
    cuts = [round(float(x), 2) for x in re.findall(r"pts_time:([0-9.]+)", log)]
    quiet, peaks = [], []
    if meta["audio"]:
        _, audio = ff(
            folder,
            cancel,
            "-i",
            source,
            "-vn",
            "-af",
            "aresample=16000,silencedetect=n=-35dB:d=0.5,asetnsamples=n=16000,"
            "astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level",
            "-f",
            "null",
            "-",
            measurement=("วิเคราะห์เสียง", meta["duration"]),
        )
        quiet = [round(float(x), 2) for x in re.findall(r"silence_end: ([0-9.]+)", audio)]
        energy = [
            (float(db), float(t))
            for t, db in re.findall(
                r"pts_time:([0-9.]+).*?Overall.RMS_level=(-?[0-9.]+|\-inf)", audio, re.DOTALL
            )
        ]
        peaks = [[round(t, 2), round(db, 1)] for db, t in sorted(energy, reverse=True)[:16] if db > -80]
    n = {"ECONOMY": 0, "BALANCED": 3, "PREMIUM": 7}[mode]
    d = meta["duration"]
    times = []
    for k in range(min(n, max(1, int(d // 4)))):
        progress.report("เลือกภาพประกอบ", k, min(n, max(1, int(d // 4))))
        center = (k + 0.5) * d / min(n, max(1, int(d // 4)))
        candidates = [v + 0.2 for v in cuts if abs(v - center) < d / (2 * n) and v + 0.2 < d]
        t = round(min(candidates, key=lambda v: abs(v - center)) if candidates else center, 3)
        file = folder / f"frame{len(times)}.jpg"
        ff(
            folder,
            cancel,
            "-ss",
            t,
            "-i",
            source,
            "-map",
            f"0:{meta['stream']}",
            "-frames:v",
            "1",
            "-vf",
            "scale=448:448:force_original_aspect_ratio=decrease",
            "-q:v",
            "4",
            file.name,
        )
        if file.exists():
            times.append(t)
    return {
        "scene_sec": cuts[:: max(1, (len(cuts) + 59) // 60)],
        "peaks_sec_db": peaks,
        "silence_ends_sec": quiet[:30],
        "frame_sec": times,
    }


def stamp(t):
    sec, ms = divmod(round(t * 1000), 1000)
    minutes, sec = divmod(sec, 60)
    h, minutes = divmod(minutes, 60)
    return f"{h:02d}:{minutes:02d}:{sec:02d},{ms:03d}"


def clean(s):
    return re.sub(r"[{}<>\\\r\n\x00-\x1f]", " ", s).strip()


def subtitles(rows, h):
    corrections = {v["id"]: v["text"] for v in h["corrections"]}
    blocks = []
    for i, a, b, s in rows:
        start = max(a, h["start"]) - h["start"]
        end = min(b, h["end"]) - h["start"]
        if end > start:
            blocks.append(
                f"{len(blocks) + 1}\n{stamp(start)} --> {stamp(end)}\n{clean(corrections.get(i, s))}\n\n"
            )
    return "".join(blocks)


def preview_frame(folder, source, stream, second):
    data, _ = run(
        folder,
        [
            "ffmpeg",
            "-v",
            "error",
            "-ss",
            second,
            "-i",
            source,
            "-map",
            f"0:{stream}",
            "-frames:v",
            "1",
            "-vf",
            "scale=640:640:force_original_aspect_ratio=decrease",
            "-c:v",
            "mjpeg",
            "-q:v",
            "4",
            "-f",
            "image2pipe",
            "pipe:1",
        ],
        binary=True,
        timeout=20,
    )
    if not data:
        raise ValueError("ไม่พบเฟรมตัวอย่าง")
    return data


def motion_point(folder, source, stream, h, cancel):
    progress.report("หาจุดเคลื่อนไหวในไฮไลต์")
    duration = min(24, h["end"] - h["start"])
    start = round((h["start"] + h["end"] - duration) / 2, 3)
    raw, _ = run(
        folder,
        [
            "ffmpeg",
            "-v",
            "error",
            "-ss",
            start,
            "-i",
            source,
            "-t",
            duration,
            "-map",
            f"0:{stream}",
            "-vf",
            "fps=2,scale=96:54,format=gray",
            "-an",
            "-f",
            "rawvideo",
            "pipe:1",
        ],
        cancel,
        timeout=120,
        binary=True,
    )
    return layout.movement(raw)


def render(folder, project, h, output, cancel, source="source", options=None):
    opts = layout.RenderOptions.model_validate(options or {})
    w, height = opts.dimensions
    output.mkdir(exist_ok=True)
    (output / "sub.srt").write_text(subtitles(project["rows"], h), encoding="utf8")
    font = "Tahoma" if os.name == "nt" else "Garuda"
    style = {"bold": "Bold=1", "yellow": "PrimaryColour=&H0000FFFF", "clean": "Bold=0"}[
        h["subtitle_style"]
    ]
    framing = h["framing"] if opts.framing == "plan" else opts.framing
    x, y = layout.anchor_point(opts.anchor if opts.framing == "crop" else "center")
    if opts.framing == "crop" and opts.anchor == "motion":
        x, y = motion_point(folder, source, project["meta"]["stream"], h, cancel)
    track = None
    if opts.people:
        track = project.get("person_tracks", {}).get(f"{h['start']}:{h['end']}")
        if not track:
            raise ValueError("ยังไม่มีข้อมูลโฟกัสคน")
        x, y = [layout.track_axis(track, axis, h["end"] - h["start"]) for axis in (0, 1)]
    if framing == "crop":
        fit = (
            f"scale={w}:{height}:force_original_aspect_ratio=increase,"
            f"crop={w}:{height}:'clip(iw*{x}-ow/2,0,iw-ow)':'clip(ih*{y}-oh/2,0,ih-oh)'"
        )
    else:
        fit = f"scale={w}:{height}:force_original_aspect_ratio=decrease,pad={w}:{height}:(ow-iw)/2:(oh-ih)/2"
    filters = f"fps=30,{fit},setsar=1"
    zoom = h["zoom"] if opts.zoom else "none"
    if zoom != "none":
        z = {"slow": "min(1+in*0.00035,1.12)", "punch": "if(between(in,15,50),1.12,1)"}[zoom]
        filters += f",zoompan=z='{z}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=1:s={w}x{height}:fps=30"
    if opts.subtitles and (output / "sub.srt").stat().st_size:
        filters += f",subtitles=sub.srt:force_style='FontName={font},FontSize=13,MarginV=32,Outline=1.3,{style}'"
    if opts.show_title or (opts.show_hook and h.get("hook", "").strip()):
        (output / "title.ass").write_text(
            layout.title_track(
                h["title"] if opts.show_title else "",
                w,
                height,
                font,
                h.get("hook", "") if opts.show_hook else "",
            ),
            encoding="utf8",
        )
        filters += ",ass=title.ass"
    if opts.watermark:
        (output / "watermark.ass").write_text(
            layout.watermark_track(opts, w, height, font), encoding="utf8"
        )
        filters += ",ass=watermark.ass"
    details = {
        **h,
        "render": opts.model_dump(),
        "applied": {"framing": framing, "focus": track or [x, y], "zoom": zoom},
    }
    (output / "plan.json").write_text(json.dumps(details, ensure_ascii=False, indent=2), encoding="utf8")
    ff(
        output,
        cancel,
        "-ss",
        h["start"],
        "-i",
        folder / source,
        "-t",
        round(h["end"] - h["start"], 3),
        "-map",
        f"0:{project['meta']['stream']}",
        "-map",
        "0:a:0?",
        "-vf",
        filters,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "21",
        "-pix_fmt",
        "yuv420p",
        "-threads",
        "4",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        "clip.mp4",
        measurement=("เรนเดอร์คลิป", h["end"] - h["start"]),
    )
    progress.report("สร้างภาพปก")
    ff(
        output,
        cancel,
        "-ss",
        min(0.4, (h["end"] - h["start"]) / 3),
        "-i",
        "clip.mp4",
        "-frames:v",
        "1",
        "-q:v",
        "2",
        "cover.jpg",
    )
    if not (output / "cover.jpg").exists():
        raise ValueError("Could not extract cover frame")
