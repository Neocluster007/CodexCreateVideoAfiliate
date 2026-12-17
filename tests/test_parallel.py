"""Use barriers instead of timing assumptions to verify concurrent queue claims."""

import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from test_factory import PLAN, SRT

from factory import media, progress
from factory.engine import Engine


class ParallelTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.e = e = Engine(Path(tmp.name))
        src = e.root / "fixture"
        src.write_bytes(b"sample")
        self.pid = e.create("demo", src, "test", SRT, "ECONOMY", "", 3)["id"]
        p = e.get(self.pid)
        p.update(plan=PLAN, revision=1)
        with e.db() as db:
            e.save(db, p)
            db.execute("UPDATE jobs SET state='COMPLETED'")
        e.action(self.pid, "render", index=-1)

    def test_legacy_jobs_migrate_and_pending_work_respects_limit(self):
        with self.e.db() as db:
            db.execute("UPDATE jobs SET lane='media' WHERE kind='RENDER'")
            db.execute("UPDATE jobs SET state='RUNNING' WHERE id=2")
        self.e.configure(render_workers=1)
        e = Engine(self.e.root)
        self.assertFalse(e.tick("media"))
        self.assertEqual(e.config()["render_workers"], 1)
        jobs = e.dashboard()["jobs"]
        self.assertEqual(
            [(j["id"], j["lane"]) for j in jobs if j["state"] == "QUEUED"],
            [(2, "render"), (3, "render"), (4, "render")],
        )
        with patch.object(media, "render"):
            self.assertTrue(e.tick("render"))
        self.assertEqual(e.get(self.pid)["outputs"][0]["path"], "out-2")

    def test_preparation_and_two_renders_overlap_with_independent_progress(self):
        e = self.e
        e.configure(paused=True)
        e.create("other", None, "other", SRT, "BALANCED", "", 3)
        entered = threading.Barrier(4, timeout=8)
        release = threading.Event()

        def work(value):
            progress.report("test", value, 100)
            entered.wait()
            release.wait(8)

        def render(folder, p, h, out, *args):
            work(int(out.name.split("-")[1]) * 10)

        with (
            patch.object(media, "render", side_effect=render),
            patch.object(e, "prepare", side_effect=lambda *_: work(75)),
            ThreadPoolExecutor(max_workers=3) as pool,
        ):
            futures = [pool.submit(e.tick, lane) for lane in ("media", "render", "render")]
            try:
                entered.wait()
                self.assertFalse(e.tick("render"))
                e.configure(render_workers=1)
                self.assertFalse(e.tick("render"))
                jobs = e.dashboard(group="editing")["jobs"]
                self.assertEqual(
                    {j["id"]: j["progress"]["percent"] for j in jobs if j["state"] == "RUNNING"},
                    {2: 20, 3: 30, 5: 75},
                )
                self.assertFalse(e.tick("cleanup"))
            finally:
                release.set()
            for f in futures:
                self.assertTrue(f.result())
        self.assertEqual({o["path"] for o in e.get(self.pid)["outputs"]}, {"out-2", "out-3"})
        self.assertEqual(e.progress, {})
        self.assertEqual(e.dashboard()["job_groups"]["editing"], {})
        self.assertEqual(e.dashboard(group="editing")["job_groups"]["editing"]["QUEUED"], 1)

    def test_cancel_only_one_render_and_skip_project_busy_writing_plan(self):
        e = self.e
        other = e.create("other", None, "other", SRT, "ECONOMY", "", 1)["id"]
        with e.db() as db:
            db.execute("UPDATE jobs SET state='RUNNING' WHERE id=1")
        self.assertFalse(e.tick("render"))
        with patch.object(e, "prepare") as prepare:
            self.assertTrue(e.tick("media"))
            self.assertEqual(prepare.call_args.args[0]["id"], other)
        with e.db() as db:
            db.execute("UPDATE jobs SET state='COMPLETED' WHERE id=1")
        inside = threading.Barrier(3, timeout=8)
        done = threading.Event()

        def render(*args):
            inside.wait()
            done.wait(8)

        with (
            patch.object(media, "render", side_effect=render),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            futures = [pool.submit(e.tick, "render") for _ in range(2)]
            try:
                inside.wait()
                e.control("cancel", 2)
            finally:
                done.set()
            for f in futures:
                self.assertTrue(f.result())
        self.assertEqual([o["path"] for o in e.get(self.pid)["outputs"]], ["out-3"])
        self.assertEqual(e.dashboard()["totals"]["CANCELLED"], 1)
