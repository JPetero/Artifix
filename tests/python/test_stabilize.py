"""Tests for comfyui/artifix_nodes/stabilize.py (decision 13.120).

Run: python3 -I tests/python/test_stabilize.py (tests/stabilize.test.mjs runs
it when python3, numpy and Pillow are installed). The render test makes a
shaky clip with FFmpeg and checks the steady one is steadier.
"""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes"))
import stabilize  # noqa: E402

FFMPEG = shutil.which("ffmpeg")


class CommandsTest(unittest.TestCase):
    def test_vidstab_two_passes_with_a_relative_transforms_file(self):
        runs = stabilize.commands("ffmpeg", "/in/a.mp4", "/out/b.mp4", True, True)
        self.assertEqual(len(runs), 2)
        self.assertIn("vidstabdetect", " ".join(runs[0]))
        self.assertIn("result=shake.trf", " ".join(runs[0]))
        second = " ".join(runs[1])
        self.assertIn("vidstabtransform=input=shake.trf:smoothing=20:optzoom=1", second)
        self.assertIn("0:a:0", second)
        self.assertEqual(runs[1][-1], "/out/b.mp4")

    def test_deshake_without_vidstab_and_no_audio(self):
        runs = stabilize.commands("ffmpeg", "/in/a.mp4", "/out/b.mp4", False, False)
        self.assertEqual(len(runs), 1)
        self.assertIn("deshake", " ".join(runs[0]))
        self.assertIn("-an", runs[0])


def shaky(folder):
    """A textured picture jittered a few pixels every frame."""
    path = os.path.join(folder, "shaky.mp4")
    subprocess.run(
        [FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=400x300:r=24:d=2",
         "-f", "lavfi", "-i", "sine=f=330:d=2",
         "-vf", "crop=320:240:x='40+12*sin(n*2.1)':y='30+9*cos(n*1.7)'", "-shortest", "-pix_fmt", "yuv420p", path],
        check=True,
    )
    return path


def jitter(path):
    """Mean frame-to-frame difference: higher is shakier."""
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", path, "-vf", "crop=200:150:60:45", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
        capture_output=True, check=True,
    ).stdout
    frames = np.frombuffer(raw, np.uint8).reshape(-1, 150, 200).astype(np.float32)
    return float(np.abs(np.diff(frames, axis=0)).mean())


@unittest.skipUnless(FFMPEG, "ffmpeg not installed")
class RenderTest(unittest.TestCase):
    def test_a_shaky_clip_comes_out_steadier_with_its_sound(self):
        folder = tempfile.mkdtemp()
        source = shaky(folder)
        output = os.path.join(folder, "steady.mp4")
        method = stabilize.stabilize(FFMPEG, source, output)
        self.assertIn(method, ("vidstab", "deshake"))
        self.assertLess(jitter(output), jitter(source) * 0.8)
        info = subprocess.run([FFMPEG, "-hide_banner", "-i", output], capture_output=True, text=True).stderr
        self.assertIn("Audio:", info)
        self.assertIn("320x240", info)


if __name__ == "__main__":
    unittest.main()
