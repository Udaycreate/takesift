"""Stdlib-only unit tests for tools/transcribe_local.py."""

from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import transcribe_local as tl  # noqa: E402


class _FakeModel:
    def __init__(self, segments):
        self._segments = segments
        self.calls = []

    def transcribe(self, path, **kwargs):
        self.calls.append((path, kwargs))
        return iter(self._segments), SimpleNamespace(language="en", duration=6.2)


class TranscribeLocalTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="takesift-tr-test-")
        self.root = Path(self.tmp.name)
        (self.root / "cam1").mkdir()
        (self.root / "cam2").mkdir()
        (self.root / "cam1" / "studio-main.mp4").write_bytes(b"fake")
        (self.root / "cam1" / "notes.txt").write_text("skip", encoding="utf-8")
        (self.root / "cam2" / "desk-vo.wav").write_bytes(b"fake")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_normalize_and_render_srt_vtt(self) -> None:
        raw = [
            SimpleNamespace(start=0.0, end=2.4567, text="  Hello   world  "),
            SimpleNamespace(start=2.5, end=2.5, text="Zero-len --> arrow"),
            SimpleNamespace(start=3.0, end=4.0, text="   "),
            {"start": 4.1, "end": 6.2, "text": "नमस्ते friends"},
        ]
        cues = tl.normalize_segments(raw)
        self.assertEqual(len(cues), 3)
        self.assertEqual(cues[1]["end_ms"], 2501)

        srt = tl.render_srt(cues)
        self.assertIn("00:00:00,000 --> 00:00:02,457\r\nHello world", srt)
        self.assertIn("नमस्ते friends", srt)

        vtt = tl.render_vtt(cues)
        self.assertTrue(vtt.startswith("WEBVTT\n\n"))
        self.assertIn("Zero-len -> arrow", vtt)
        self.assertNotIn("Zero-len --> arrow", vtt)

        # Empty cues produce valid empty outputs
        self.assertEqual(tl.render_srt([]), "")
        self.assertEqual(tl.render_vtt([]), "WEBVTT\n")

    def test_discover_inputs_and_deduplication(self) -> None:
        found, common = tl.discover_inputs(
            [self.root / "cam1", self.root / "cam1" / "studio-main.mp4"],
            recursive=False,
        )
        self.assertEqual([p.name for p in found], ["studio-main.mp4"])
        self.assertEqual(common, (self.root / "cam1").resolve())

        rec, rec_common = tl.discover_inputs([self.root], recursive=True)
        self.assertEqual([p.name for p in rec], ["studio-main.mp4", "desk-vo.wav"])
        self.assertEqual(rec_common, self.root.resolve())

    def test_plan_outputs_blocks_collisions_and_overwrite(self) -> None:
        dup = self.root / "cam2" / "studio-main.mp4"
        dup.write_bytes(b"fake2")
        inputs, common = tl.discover_inputs([self.root], recursive=True)
        out = self.root / "captions"

        with self.assertRaisesRegex(ValueError, "collision"):
            tl.plan_outputs(inputs, out_dir=out, fmt="srt", keep_structure=False, common_dir=common)

        # --keep-structure separates cam1/studio-main.srt and cam2/studio-main.srt cleanly
        plan = tl.plan_outputs(inputs, out_dir=out, fmt="both", keep_structure=True, common_dir=common)
        self.assertEqual(len(plan), 3)
        self.assertEqual(plan[0]["outputs"]["srt"], out / "cam1" / "studio-main.srt")
        self.assertEqual(plan[2]["outputs"]["vtt"], out / "cam2" / "studio-main.vtt")

        existing = out / "cam1" / "studio-main.srt"
        existing.parent.mkdir(parents=True, exist_ok=True)
        existing.write_text("old", encoding="utf-8")
        with self.assertRaisesRegex(FileExistsError, "overwrite"):
            tl.plan_outputs(inputs, out_dir=out, fmt="srt", keep_structure=True, common_dir=common, overwrite=False)

        allowed = tl.plan_outputs(inputs, out_dir=out, fmt="srt", keep_structure=True, common_dir=common, overwrite=True)
        self.assertEqual(len(allowed), 3)

    def test_dry_run_cli_and_fake_transcribe_compat_with_engine_js(self) -> None:
        cli = Path(__file__).resolve().parents[1] / "tools" / "transcribe_local.py"
        dry = subprocess.run(
            [
                sys.executable,
                str(cli),
                str(self.root),
                "-r",
                "--out",
                str(self.root / "caps"),
                "--format",
                "both",
                "--device",
                "cpu",
                "--dry-run",
                "--json",
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(dry.returncode, 0, dry.stderr)
        data = json.loads(dry.stdout)
        self.assertTrue(data["dry_run"])
        self.assertEqual(data["device"], "cpu")
        self.assertEqual(data["compute_type"], "int8")
        self.assertEqual(len(data["items"]), 2)

        # Fake transcription backend writes real SRT/VTT and validates against TakeSift engine.js
        inputs, common = tl.discover_inputs([self.root / "cam1" / "studio-main.mp4"])
        plan = tl.plan_outputs(inputs, out_dir=self.root / "out", fmt="both", common_dir=common)
        fake = _FakeModel(
            [
                SimpleNamespace(start=0.0, end=3.2, text="Solar microgrids keep local lights on."),
                SimpleNamespace(start=3.4, end=6.1, text="One shared battery powers 12 households."),
            ]
        )
        results = tl.transcribe_plan(
            plan,
            model_name="tiny",
            device="cpu",
            language="en",
            initial_prompt="Solar microgrids",
            model_loader=lambda *args: fake,
        )
        self.assertEqual(results[0]["cue_count"], 2)
        self.assertEqual(fake.calls[0][1]["language"], "en")
        self.assertEqual(fake.calls[0][1]["initial_prompt"], "Solar microgrids")

        srt_path = Path(results[0]["outputs"]["srt"])
        vtt_path = Path(results[0]["outputs"]["vtt"])
        self.assertTrue(srt_path.is_file() and vtt_path.is_file())

        engine_js = Path(__file__).resolve().parents[1] / "engine.js"
        if shutil.which("node") and engine_js.is_file():
            for p in (srt_path, vtt_path):
                chk = subprocess.run(
                    [
                        "node",
                        "-e",
                        (
                            "const fs=require('node:fs'); "
                            "const E=require(process.argv[1]); "
                            "const cues=E.parse(fs.readFileSync(process.argv[2],'utf8')); "
                            "if(cues.length!==2) process.exit(1);"
                        ),
                        str(engine_js),
                        str(p),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(chk.returncode, 0, chk.stderr)


if __name__ == "__main__":
    unittest.main()
