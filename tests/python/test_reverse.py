"""Tests for comfyui/artifix_nodes/reverse.py (decision 13.123).

Run: python3 -I tests/python/test_reverse.py (tests/reverse.test.mjs runs it).
The render test checks the frames really run backwards with FFmpeg.
"""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes"))
import reverse  # noqa: E402

FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")


class CommandTest(unittest.TestCase):
    def test_reverse_and_boomerang_plans(self):
        back = reverse.command("ffmpeg", "/a.mp4", "/b.mp4", "reverse", True)
        self.assertIn("reverse", back)
        self.assertIn("areverse", back)
        boom = " ".join(reverse.command("ffmpeg", "/a.mp4", "/b.mp4", "boomerang", True))
        self.assertIn("concat=n=2:v=1:a=0", boom)
        self.assertIn("concat=n=2:v=0:a=1", boom)
        silent = reverse.command("ffmpeg", "/a.mp4", "/b.mp4", "boomerang", False)
        self.assertNotIn("[a]", silent)
        with self.assertRaises(ValueError):
            reverse.command("ffmpeg", "/a.mp4", "/b.mp4", "spin", True)


def brightness_track(path):
    """The mean brightness of each frame."""
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", path, "-vf", "scale=8:8", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
        capture_output=True, check=True,
    ).stdout
    return [sum(raw[i : i + 64]) / 64 for i in range(0, len(raw), 64)]


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg not installed")
class RenderTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp()
        # Brightening over 1 s, with sound.
        self.source = os.path.join(self.folder, "fade.mp4")
        subprocess.run(
            [FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=64x64:r=12:d=1",
             "-f", "lavfi", "-i", "sine=f=440:d=1", "-vf", "fade=t=in:st=0:d=1", "-shortest", "-pix_fmt", "yuv420p", self.source],
            check=True,
        )

    def test_reverse_runs_backwards(self):
        out = os.path.join(self.folder, "back.mp4")
        reverse.reverse(FFMPEG, self.source, out, "reverse")
        track = brightness_track(out)
        self.assertGreater(track[0], track[-1] + 50)

    def test_boomerang_is_twice_as_long_and_comes_back(self):
        out = os.path.join(self.folder, "boom.mp4")
        reverse.reverse(FFMPEG, self.source, out, "boomerang")
        track = brightness_track(out)
        self.assertEqual(len(track), 2 * len(brightness_track(self.source)))
        middle = len(track) // 2
        self.assertGreater(track[middle - 1], track[0] + 50)
        self.assertGreater(track[middle], track[-1] + 50)
        info = subprocess.run([FFMPEG, "-hide_banner", "-i", out], capture_output=True, text=True).stderr
        self.assertIn("Audio:", info)


if __name__ == "__main__":
    unittest.main()
