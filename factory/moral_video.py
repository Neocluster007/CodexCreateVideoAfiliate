"""A voiced film-still edit, with three immutable 240-frame scenes."""
import json
import shutil
import tempfile
from pathlib import Path

import numpy as np

from . import codex, edge_voice, media, progress, series, series_brand, topic_captions, topic_voice
from .topic_mix import ff
from .topic_voice import HZ, save_wave


def underscore(track):
    # Quiet plucked chords, a minor turn at 10 s and resolution at 20 s.
    for start, chord in enumerate(((50,57,62,65),(46,53,60,65),(43,50,58,62),
                                   (45,52,58,61),(50,57,62,66),(55,59,62,69))):
        for index, note in enumerate(chord):
            offset = round((start*5 + index*.34)*HZ)
            t = np.arange(min(HZ*5,len(track)-offset)) / HZ
            phase = 2*np.pi*440*(2**((note-69)/12))*t
            track[offset:offset+len(t)] += (np.sin(phase)+.15*np.sin(2*phase))*500*(
                1-np.exp(-t*32))*np.exp(-t*.8)*np.minimum(1,(len(t)/HZ-t)*5)


def grouped_lines(folder,plan,cancel):
    """One take per performer. Split only at verified word boundaries."""
    result = {}
    plan["voices"] = {}
    lines = [d for scene in plan["scenes"] for d in scene["dialogue"]]
    for n,(key,actor) in enumerate(plan["cast"].items()):
        voice = edge_voice.PAIRS["th"][int(actor["gender"]=="หญิง")]
        indices = [i for i,d in enumerate(lines) if d["id"]==key]
        phrases = [topic_voice.speech_text(lines[i]["text"],"th") for i in indices]
        text = " ".join(p if i==len(phrases)-1 or p.endswith(("!", "?", ".",",")) else p+","
                        for i,p in enumerate(phrases))
        progress.report("พากย์บท "+actor["name"],n,2)
        requested = voice
        try:
            try:
                pcm, words, _ = topic_voice.sentence(folder,n,text,voice,cancel,rate="+0%")
            except ValueError as exc:
                if "Edge TTS" not in str(exc):
                    raise
                if not plan["moral"].get("fallback",True):
                    raise ValueError(f"Edge TTS ไม่สามารถพากย์บท {actor['name']} ได้ ลองใหม่ภายหลัง") from exc
                voice = edge_voice.PAIRS["th"][int(actor["gender"]!="หญิง")]
                progress.report("ใช้เสียงสำรองสำหรับ "+actor["name"],n,2)
                pcm, words, _ = topic_voice.sentence(folder,n,text,voice,cancel,rate="+0%")
        except topic_voice.TakeTooLong:
            continue
        finally:
            plan["voices"][key] = dict(voice=voice, fallback=voice!=requested)
        cuts = edge_voice.boundaries(phrases,words)
        if cuts is None:
            continue
        points = [0,*(round(t*HZ/edge_voice.HZ) for t in cuts),len(pcm)]
        for i,begin,end in zip(indices,points[:-1],points[1:],strict=True):
            local = [(max(0,a-begin/HZ),min(end/HZ,b)-begin/HZ,w)
                     for a,b,w in words if begin <= (a+b)*HZ/2 < end]
            if local and end-begin > HZ*.12:
                result[i]=(pcm[begin:end],local)
    return result


def voices(folder, plan, cancel):
    grouped = grouped_lines(folder,plan,cancel)
    track = np.zeros(30*HZ)
    shots, cuts = [], []
    for i,scene in enumerate(plan["scenes"]):
        takes = []
        for j,line in enumerate(scene["dialogue"]):
            progress.report("พากย์บทสนทนาภาษาไทย",2*i+j,6)
            voice = plan["voices"][line["id"]]["voice"]
            if 2*i+j in grouped:
                pcm,words = grouped[2*i+j]
            else:
                pcm, words, _ = topic_voice.sentence(folder,2*i+j,line["text"],voice,cancel,rate="+0%")
            takes.append((pcm,words,line))
        seconds = sum(len(x[0]) for x in takes)/HZ
        speed = max(.93,seconds/9.12)
        if speed > 1.28:
            raise ValueError(f"บทสนทนาฉาก {i+1} ยาวเกินเวลา 10 วินาที")
        spare = 10-seconds/speed
        lead = min(.42 if i==0 else .78,spare*.18)
        start = 10*i+lead
        for j,(pcm,words,line) in enumerate(takes):
            original = len(pcm)
            # Preserve a repeatable timbre for each character when both use the same Thai voice.
            same = plan["cast"]["CHAR-01"]["gender"] == plan["cast"]["CHAR-02"]["gender"]
            pitch = (1.055 if line["id"]=="CHAR-02" else .955) if same else 1
            if plan["voices"][line["id"]]["fallback"]:
                pitch *= 1.175 if plan["cast"][line["id"]]["gender"]=="หญิง" else .855
            line["pitch"] = round(pitch,4)
            if abs(speed-1) > .01 or pitch!=1:
                save_wave(folder/"take.wav",pcm)
                out,_ = ff(folder,cancel,"-i","take.wav","-af",f"asetrate={round(HZ*pitch)},aresample={HZ},atempo={speed/pitch:.6f}",
                           "-f","s16le","pipe:1",binary=True)
                pcm = np.frombuffer(out,dtype="<i2")
            samples = pcm.astype(float)
            if len(samples)<HZ*.04 or not np.max(np.abs(samples)):
                raise ValueError("ไม่พบเสียงบทพูด")
            samples *= min(3,3500/max(1,np.mean(samples**2)**.5),27000/np.max(np.abs(samples)))
            offset = round(start*HZ)
            end = (offset+len(samples))/HZ
            if end > (i+1)*10-.03:
                raise ValueError("เสียงเกินช่วงฉาก ระบบจะไม่ตัดท้ายคำพูด")
            track[offset:offset+len(samples)] = samples
            times = [[max(start,start+a*len(samples)/original),min(end,start+b*len(samples)/original),w]
                     for a,b,w in words]
            shots.append(dict(line=line["text"],keyword="",words=times,start=start,end=end))
            line.update(start=round(start,3),end=round(end,3))
            if j==0:
                gap = min(2.55,max(.26,(spare-lead)*.48))
                cuts.append(max(1,min(239,round((end+gap*.5-10*i)*24))))
                start = end+gap
    save_wave(folder/"narration.wav",track)
    if plan["moral"]["music"]:
        underscore(track)
    track[-HZ:] *= np.linspace(1,0,HZ)
    save_wave(folder/"mix.wav",track)
    topic_captions.write(folder,dict(scenes=shots))
    return cuts


def compose(folder,cuts,subtitles,branded,cancel):
    # Static film stills with real cuts on speaker turns. No generated filter expressions.
    filters = ["[0:v]split=6"+"".join(f"[src{i}]" for i in range(6))]
    for i in range(6):
        n = cuts[i//2] if i%2==0 else 240-cuts[i//2]
        filters.append(
            f"[src{i}]crop=iw/3*0.96:ih/2*0.96:iw*({i%3}+0.02)/3:ih*({i//3}+0.02)/2,"
            "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,"
            f"loop=loop={n-1}:size=1:start=0,trim=end_frame={n},setpts=N/(24*TB)[shot{i}]")
    filters.append("".join(f"[shot{i}]" for i in range(6))+
                   "concat=n=6:v=1:a=0,fps=24,tpad=stop_mode=clone:stop_duration=0.1,trim=end_frame=720"+
                   (",ass=sub.ass:fontsdir=fonts" if subtitles else "")+",format=yuv420p[movie]")
    if branded:
        filters.append("[movie][2:v]overlay=0:0,format=yuv420p[logo]")
    ff(folder,cancel,"-framerate","24","-i","cast.png","-i","mix.wav",
       *(["-i","watermark.png"] if branded else []),
       "-filter_complex",";".join(filters),"-map","[logo]" if branded else "[movie]",
       "-map","1:a","-c:v","libx264","-preset","veryfast","-crf","18","-threads","4",
       "-c:a","aac","-b:a","160k","-t","30","-movflags","+faststart","movie.mp4",
       measurement=("ตัดภาพตามบทพูด 3 ฉาก",30))
    ff(folder,cancel,"-ss","0.3","-i","movie.mp4","-frames:v","1","-q:v","2","cover.jpg")


def render(engine,job,row,story,plan,brand,cancel):
    root = engine.root / row["series"]
    folder = root / f"story-{story}"
    output = root / f"out-{job['id']}"
    if (folder.resolve()!=folder.absolute() or output.resolve()!=output.absolute()
            or not folder.is_dir() or (folder/"cast.png").is_symlink()):
        raise ValueError("โฟลเดอร์ฉากไม่ถูกต้อง")
    if output.exists():
        series.validate_output(output,30,cancel)
        return record_voices(engine,job,output)
    if shutil.disk_usage(root).free < 300*1024**2:
        raise ValueError("ต้องมีพื้นที่ว่างอย่างน้อย 300 MB")
    cuts = voices(folder,plan,cancel)
    (folder/"fonts").mkdir(exist_ok=True)
    shutil.copyfile(topic_captions.FONT,folder/"fonts/thai.ttf")
    series_brand.layer(engine,brand,folder,720,1280)
    compose(folder,cuts,plan["moral"]["subtitles"],bool(brand),cancel)
    info,_ = media.inspect(folder,cancel,"movie.mp4")
    if (info["width"],info["height"])!=(720,1280) or abs(info["duration"]-30)>.045 or not info["audio"]:
        raise ValueError("วิดีโอไม่ผ่านการตรวจความยาว ขนาด หรือเสียง")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        stage=Path(tmp)
        for name in ("cover.jpg","sub.srt","sub.ass","narration.wav"):
            shutil.copyfile(folder/name,stage/name)
        (stage/"plan.json").write_text(series.pack(plan),encoding="utf8")
        (folder/"movie.mp4").replace(stage/"clip.mp4")
        series.validate_output(stage,30,cancel)
        if cancel():
            raise codex.Cancelled()
        stage.rename(output)
    record_voices(engine,job,output)


def record_voices(engine,job,folder):
    info = json.loads((folder/"plan.json").read_text("utf8"))["voices"]
    with engine.db() as db:
        db.execute("UPDATE series_versions SET plan=json_set(plan,'$.voices',json(?)) WHERE render=?",
                   (series.pack(info),job["id"]))
