import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import subprocess
import numpy as np
from factory import moral, series, topic_voice
from factory.engine import Engine


def example():
    actor = dict(name="พล",gender="ชาย",age=34,build="สูง 174 ซม.",face="รูปไข่ ผิวแทน",
                 hair="ผมสั้นดำ",clothes="เสื้อสีน้ำเงิน",accessories="แหวนเงิน",personality="ใจดี เสียงอุ่น",
                 signature="คิ้วหนา",reference_en="Phon, 34, short black hair, blue shirt, silver ring, tall.")
    return dict(summary="แม่ค้าตัดสินใจคืนเงินให้ลูกค้า",location="ร้านข้าวแกง",location_en="Thai food stall",
                cast={"CHAR-01":actor,"CHAR-02":dict(actor,name="แก้ว",gender="หญิง",reference_en="Kaew, red apron, brown eyes, short hair.")},
                scenes=[dict(atmosphere="ยามเย็น",action="ยื่นเงินคืน",camera="ข้ามไหล่",lighting="แสงอุ่น",
                             sound="เสียงตลาด",first="CHAR-01" if i!=1 else "CHAR-02",opening="เงินทอนเกินไหมครับ",
                             reply=reply,direction_en="Reverse angle from CHAR-01 to CHAR-02 as they return the money.")
                        for i,reply in enumerate(["เอ๊ะ จริงด้วยค่ะ","นั่นเงินค่าเทอมลูก","ซื่อสัตย์แม้ไม่มีใครมอง"])])


def speech(folder,index,text,voice,cancel,**opts):
    parts = text.split(", ")
    n = topic_voice.HZ * 3 * len(parts)
    pcm = (6000*np.sin(2*np.pi*(220+index*20)*np.arange(n)/topic_voice.HZ)).astype("<i2")
    return pcm,[(i*3,i*3+2.92,t) for i,t in enumerate(parts)],len(parts)*3


class MoralDrama(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.e = Engine(Path(tmp.name))
        self.e.cli = {"ready":True,"models":{series.MODEL:{}}}
        self.opts = {"title":"เงินทอนของแม่ค้า"}

    def test_title_only_draft_lock_and_later_render(self):
        sid = moral.queue(self.e,moral.Request(moral=self.opts,draft=True))["id"]
        with patch("factory.codex.execute",return_value=example()) as run:
            self.e.tick("ai")
            self.assertEqual(run.call_count,1)
        p = series.read_script(self.e,sid,1,"th")["plan"]
        self.assertEqual(p["title"],self.opts["title"])
        self.assertEqual(p["lesson"],"ซื่อสัตย์แม้ไม่มีใครมอง")
        self.assertEqual([(s["start"],s["end"]) for s in p["scenes"]],[(0,10),(10,20),(20,30)])
        for s in p["scenes"]:
            self.assertIn(p["negative"],s["prompt"])
            for k,c in p["cast"].items():
                self.assertIn(c["reference_en"],s["prompt"])
                self.assertIn(k,s["prompt"])
            self.assertIn(s["reply"],s["prompt"])
        self.assertTrue(series.board(self.e,sid)["episodes"][0]["moral"])
        moral.produce(self.e,sid,1)
        with self.assertRaises(ValueError):
            moral.produce(self.e,sid,1)

    def test_one_voice_unavailable(self):
        from factory import moral_video
        def outage(folder,index,text,voice,cancel,**kwargs):
            if "Premwadee" in voice:
                raise ValueError("Edge TTS unavailable")
            return speech(folder,index,text,voice,cancel)
        plan = moral.compose(example(),self.opts)
        with patch("factory.topic_voice.sentence",side_effect=outage):
            lines = moral_video.grouped_lines(self.e.root,plan,lambda: False)
            self.assertEqual(len(lines),6)
            self.assertTrue(plan["voices"]["CHAR-02"]["fallback"])
            plan["moral"]["fallback"]=False
            with self.assertRaisesRegex(ValueError,"Edge TTS"):
                moral_video.grouped_lines(self.e.root,plan,lambda: False)

    def test_pairing_and_custom_restrictions(self):
        opts = moral.Story(title="เพื่อนสองคน",pairing="women",avoid="No flashbacks.").model_dump()
        pair = example()
        with self.assertRaises(ValueError):
            moral.compose(pair,opts)
        pair["cast"]["CHAR-01"]["gender"]="หญิง"
        p = moral.compose(pair,opts)
        self.assertTrue(all("No flashbacks." in s["prompt"] for s in p["scenes"]))
        self.assertEqual(len(p["cast"]),2)
        pair["location_en"]="Unfinished sentence,"
        with self.assertRaises(ValueError):
            moral.compose(pair,opts)

    def test_reject_changed_cast_wrong_length_and_landscape(self):
        for mode in ["id","count","line","extra"]:
            data=example()
            if mode=="id": data["scenes"][1]["first"]="CHAR-03"
            if mode=="line": data["scenes"][2]["reply"]="English only"
            if mode=="count": data["scenes"].pop()
            if mode=="extra": data["cast"]["CHAR-03"]=data["cast"]["CHAR-02"]
            with self.assertRaises((ValueError,moral.jsonschema.ValidationError)):
                moral.compose(data,self.opts)
        sid=series.create(self.e,series.Project(name="แนวนอน",aspect="16:9"))["id"]
        with self.assertRaises(ValueError):
            moral.queue(self.e,moral.Request(sid=sid,moral=self.opts))

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"FFmpeg required")
    def test_automatic_render(self):
        sheet = self.e.root / "sheet.png"
        subprocess.run(["ffmpeg","-loglevel","error","-f","lavfi","-i","testsrc=size=1080x1280",
                        "-frames:v","1",str(sheet)],check=True)
        sid = moral.queue(self.e,moral.Request(moral=self.opts))["id"]
        with patch("factory.codex.execute",side_effect=[example(),sheet]) as run:
            self.e.tick("ai")
            self.e.tick("ai")
            self.assertEqual(run.call_count,2)
        with patch("factory.topic_voice.sentence",side_effect=speech) as speak:
            self.e.tick("render")
        with self.e.db() as db:
            self.assertEqual([tuple(r) for r in db.execute("select state,error from jobs order by id")],
                             [("COMPLETED","")]*3)
        self.assertEqual(speak.call_count,2)
        path = series.asset(self.e,sid,1,"clip.mp4")
        data = json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams",
                              "-of","json",str(path)]))
        video,audio = data["streams"]
        self.assertEqual((video["width"],video["height"],int(video["nb_frames"])),(720,1280,720))
        self.assertAlmostEqual(float(video["duration"]),30,places=2)
        self.assertEqual(audio["codec_type"],"audio")
        self.assertEqual(series.asset(self.e,sid,1,"sub.srt").read_text("utf8").count("-->"),6)
