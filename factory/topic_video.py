"""Render only validated production assets. No FFmpeg expressions come from prompts."""

import hashlib
import json
import shutil
import tempfile
from pathlib import Path

import numpy as np

from . import codex, media, progress, series_brand, topic_captions, topic_frames, topic_mix
from .series import pack
from .topic import check
from .topic_mix import ff

FPS = 30
SIZE = "1080x1920"


def bounds(scenes, i):
    before = 0 if i == 0 else (8 if i in (3, 11) else 5)
    after = 0 if i == 12 else (8 if i + 1 in (3, 11) else 5)
    return round(scenes[i]["start"] * FPS) - before, round(scenes[i]["end"] * FPS) + after


def shot(folder, scenes, i, cancel):
    path = folder / f"frame_{i + 1:03}.jpg"
    if not topic_frames.validate(path):
        raise ValueError(f"ไม่พบภาพประกอบที่สมบูรณ์ ฉาก {i + 1}")
    a, b = bounds(scenes, i)
    count = b - a
    movement = scenes[i]["movement"]
    key = hashlib.sha256(path.read_bytes() + pack([movement, count]).encode()).hexdigest()[:16]
    target = folder / f"motion-{i}-{key}.mp4"
    if not target.exists():
        ease = f"(0.5-0.5*cos(PI*on/{count - 1}))"
        zoom = {
            "in": f"1.02+0.115*{ease}",
            "out": f"1.145-0.12*{ease}",
            "left": "1.155",
            "right": "1.155",
        }[movement]
        pos = {"left": f"(0.94-0.88*{ease})", "right": f"(0.06+0.88*{ease})"}.get(movement, "0.5")
        vf = (
            "scale=3240:5760:force_original_aspect_ratio=increase:flags=bicubic,crop=3240:5760,format=yuv444p,"
            f"zoompan=z='{zoom}':x='(iw-iw/zoom)*{pos}':y='(ih-ih/zoom)*0.46':d={count}:s={SIZE}:fps=30,setsar=1"
        )
        ff(
            folder,
            cancel,
            "-i",
            path.name,
            "-vf",
            vf,
            "-an",
            "-frames:v",
            count,
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "15",
            "-threads",
            "3",
            "-pix_fmt",
            "yuv420p",
            "scene.tmp.mp4",
        )
        (folder / "scene.tmp.mp4").replace(target)
    return target


def assemble(folder, files, scenes, cancel, branded=False):
    args = []
    graph = []
    for i, file in enumerate(files):
        args += ["-threads", "1", "-i", file.name]
        graph.append(f"[{i}:v]settb=AVTB,setpts=PTS-STARTPTS,format=yuv444p[v{i}]")
    current = "v0"
    for i in range(1, len(scenes)):
        start = bounds(scenes, i)[0]
        overlap = bounds(scenes, i - 1)[1] - start
        graph.append(
            f"[{current}][v{i}]xfade=transition=fade:duration={overlap / FPS:.6f}:offset={start / FPS:.6f}[x{i}]"
        )
        current = f"x{i}"
    graph.append(
        f"[{current}]fps=30,tpad=stop_mode=clone:stop_duration=0.15,trim=end_frame=1800,ass=sub.ass:fontsdir=fonts,fade=t=in:d=0.25,fade=t=out:st=59:d=1,format=yuv420p[out]"
    )
    if branded:
        graph.append(f"[out][{len(files) + 1}:v]overlay=0:0:format=auto,format=yuv420p[branded]")
    ff(
        folder,
        cancel,
        *args,
        "-i",
        "master.m4a",
        *(["-i", "watermark.png"] if branded else []),
        "-filter_complex",
        ";".join(graph),
        "-map",
        "[branded]" if branded else "[out]",
        "-map",
        f"{len(files)}:a:0",
        "-c:a",
        "copy",
        "-c:v",
        "libx264",
        "-threads",
        "4",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-movflags",
        "+faststart",
        "-t",
        "60",
        "movie.mp4",
        measurement=("ประกอบภาพ ซับ และเสียงพากย์", 60),
    )


def verify(folder, plan, cancel):
    info, _ = media.inspect(folder, cancel, "movie.mp4")
    streams = json.loads(
        media.run(
            folder, ["ffprobe", "-v", "error", "-show_streams", "-of", "json", "movie.mp4"], cancel
        )[0]
    )["streams"]
    v = next(t for t in streams if t["codec_type"] == "video")
    a = next((t for t in streams if t["codec_type"] == "audio"), {})
    if (
        (
            v["codec_name"],
            v["width"],
            v["height"],
            v["r_frame_rate"],
            v["pix_fmt"],
            a.get("codec_name"),
            a.get("sample_rate"),
        )
        != ("h264", 1080, 1920, "30/1", "yuv420p", "aac", "48000")
        or abs(info["duration"] - 60) > 0.08
        or int(v.get("nb_frames", 0)) != 1800
    ):
        raise ValueError("ขนาด ความยาว หรือสตรีม MP4 ไม่ตรงตามข้อกำหนด")
    ff(folder, cancel, "-i", "movie.mp4", "-map", "0:a:0", "-ac", "1", "-ar", "48000", "decoded.wav")
    voice = topic_mix.pcm(folder / "narration.wav")
    scores = topic_mix.correlations(voice, topic_mix.pcm(folder / "decoded.wav"), plan["scenes"])
    level = topic_mix.measure(folder, "movie.mp4", cancel)
    if abs(level["input_i"] + 14) > 1.7 or level["input_tp"] > -1:
        raise ValueError("ระดับเสียง MP4 ไม่ผ่านเกณฑ์")
    # Confirm each displayed shot has nontrivial detail above the subtitle area.
    for i, scene in enumerate(plan["scenes"]):
        raw, _ = ff(
            folder,
            cancel,
            "-ss",
            (scene["start"] + scene["end"]) / 2,
            "-i",
            "movie.mp4",
            "-frames:v",
            "1",
            "-vf",
            "crop=1080:1100:0:0,scale=128:128,format=gray",
            "-f",
            "rawvideo",
            "pipe:1",
            binary=True,
        )
        if len(raw) != 128 * 128 or np.frombuffer(raw, dtype=np.uint8).std() < 5:
            raise ValueError(f"ตรวจภาพฉาก {i + 1} ไม่ผ่าน")
    return {
        "duration": info["duration"],
        "fps": 30,
        "size": SIZE,
        "narration_seconds": len(voice) / 48000,
        "voice_correlations": scores,
        "lufs": level["input_i"],
        "true_peak": level["input_tp"],
        "scenes": len(scores),
    }


def render(folder, output, plan, cancel, *, engine=None, brand=None):
    check(plan)
    if (
        folder.resolve() != folder.absolute()
        or output.resolve() != output.absolute()
        or not folder.is_dir()
    ):
        raise ValueError("พื้นที่จัดเก็บฉากไม่ถูกต้อง")
    if output.exists():
        if (output / "quality.json").is_file() and (output / "clip.mp4").is_file():
            return
        raise ValueError("มีไฟล์ปลายทางไม่ครบ")
    if shutil.disk_usage(folder).free < 2 * 1024**3:
        raise ValueError("ต้องการพื้นที่เรนเดอร์อย่างน้อย 2 GB")
    progress.report("จัดซับตามเสียงจริง", 1, 100)
    topic_captions.write(folder, plan)
    (folder / "fonts").mkdir(exist_ok=True)
    shutil.copyfile(topic_captions.FONT, folder / "fonts/thai.ttf")
    if not (folder / "master.m4a").is_file():
        progress.report("ผสมเสียงพากย์ ดนตรี และเอฟเฟกต์", 4, 100)
        topic_mix.mix(folder, plan, cancel)
    scenes = plan["scenes"]
    files = []
    for i in range(13):
        progress.report(f"จัดการเคลื่อนไหว ฉาก {i + 1}/13", 7 + i * 4, 100)
        files.append(shot(folder, scenes, i, cancel))
    series_brand.layer(engine, brand, folder, 1080, 1920)
    assemble(folder, files, scenes, cancel, bool(brand))
    progress.report("ตรวจภาพและเทียบเสียงพากย์ครบทุกฉาก", 97, 100)
    report = verify(folder, plan, cancel)
    ff(folder, cancel, "-ss", "1", "-i", "movie.mp4", "-frames:v", "1", "-q:v", "2", "cover.jpg")
    if cancel():
        raise codex.Cancelled()
    with tempfile.TemporaryDirectory(dir=folder.parent) as tmp:
        stage = Path(tmp)
        for name in ["cover.jpg", "sub.ass", "sub.srt", "narration.wav"]:
            shutil.copyfile(folder / name, stage / name)
        (stage / "quality.json").write_text(pack(report))
        (stage / "plan.json").write_text(pack(plan))
        (folder / "movie.mp4").replace(stage / "clip.mp4")
        stage.rename(output)
    for path in files:
        path.unlink(missing_ok=True)
