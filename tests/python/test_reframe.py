"""Tests for comfyui/artifix_nodes/reframe.py (decision 13.118).

Run: python3 -I tests/python/test_reframe.py (tests/reframe.test.mjs runs it
when python3, numpy and Pillow are installed). A stand-in model finds the
bright square; the real BiRefNet runs when ARTIFIX_BIREFNET is set.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes"))
import reframe  # noqa: E402
import remove_background  # noqa: E402

FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")
REAL = os.environ.get("ARTIFIX_BIREFNET")


def stand_in(x):
    stand_in.calls += 1
    return (x[:, :1] > 0).astype(np.float32) * 40 - 20


stand_in.calls = 0


class PureTest(unittest.TestCase):
    def test_crop_sizes(self):
        self.assertEqual(reframe.crop_size(1920, 1080, "9:16"), (608, 1080))
        self.assertEqual(reframe.crop_size(1920, 1080, "1:1"), (1080, 1080))
        self.assertEqual(reframe.crop_size(1920, 1080, "16:9"), (1920, 1080))
        self.assertEqual(reframe.crop_size(720, 1280, "16:9"), (720, 404))
        with self.assertRaises(KeyError):
            reframe.crop_size(10, 10, "2:1")

    def test_subject_centre(self):
        mask = np.zeros((100, 200), np.float32)
        mask[40:60, 150:170] = 1
        self.assertEqual(reframe.subject_centre(mask, (0, 0)), (159.5, 49.5))
        self.assertEqual(reframe.subject_centre(np.zeros((100, 200), np.float32), (7, 8)), (7, 8))

    def test_camera_path_fills_smooths_and_stays_inside(self):
        path = reframe.camera_path([(0, 100.0), (10, 200.0)], 11, 1, 0, 1000)
        self.assertEqual(path[5], 150.0)
        smooth = reframe.camera_path([(0, 0.0), (5, 0.0), (6, 600.0), (10, 600.0)], 11, 5, 0, 1000)
        self.assertLess(smooth[5], 300)  # the jump is eased
        self.assertGreater(smooth[5], 0)
        held = reframe.camera_path([(0, -50.0), (4, 5000.0)], 5, 1, 100, 900)
        self.assertEqual((held[0], held[-1]), (100, 900))
        self.assertEqual(reframe.camera_path([], 3, 1, 100, 300), [200.0] * 3)
        self.assertEqual(reframe.camera_path([(0, 1.0)], 0, 1, 0, 1), [])


def moving_square(folder, frames=24):
    """A 320x180 clip whose bright square moves from the left to the right."""
    path = os.path.join(folder, "wide.mp4")
    subprocess.run(
        [FFMPEG, "-v", "error", "-y",
         "-f", "lavfi", "-i", f"color=c=0x141e28:s=320x180:r=12:d={frames / 12}",
         "-f", "lavfi", "-i", f"color=c=0xf0f0f0:s=60x60:r=12:d={frames / 12}",
         "-f", "lavfi", "-i", f"sine=f=440:d={frames / 12}",
         "-filter_complex", "[0][1]overlay=x='20+t*100':y=60:shortest=1[v]",
         "-map", "[v]", "-map", "2:a", "-shortest", "-pix_fmt", "yuv420p", path],
        check=True,
    )
    return path


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg not installed")
class RenderTest(unittest.TestCase):
    def test_a_wide_clip_becomes_vertical_and_follows_the_square(self):
        folder = tempfile.mkdtemp()
        source = moving_square(folder)
        output = os.path.join(folder, "tall.mp4")
        stand_in.calls = 0
        done = reframe.reframe_video(stand_in, FFMPEG, source, output, "9:16", stride=4)
        self.assertEqual(done, 24)
        self.assertEqual(stand_in.calls, 7)  # frames 0, 4, ..., 20 and the last
        probe = json.loads(subprocess.run(
            [FFPROBE, "-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "json", output],
            capture_output=True, text=True, check=True,
        ).stdout)["streams"]
        video = next(s for s in probe if s["codec_type"] == "video")
        self.assertEqual((video["width"], video["height"]), (100, 180))
        self.assertIn("audio", [s["codec_type"] for s in probe])

        def bright_share(t):
            raw = subprocess.run(
                [FFMPEG, "-v", "error", "-ss", str(t), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
                capture_output=True, check=True,
            ).stdout
            return (np.frombuffer(raw, np.uint8) > 200).mean()

        # The square stays in the tall crop as it crosses the wide frame.
        for t in (0.1, 1.0, 1.9):
            self.assertGreater(bright_share(t), 0.1, t)

    @unittest.skipUnless(REAL and os.path.isfile(REAL or ""), "ARTIFIX_BIREFNET not set")
    def test_the_real_model(self):
        folder = tempfile.mkdtemp()
        source = moving_square(folder, frames=6)
        output = os.path.join(folder, "square.mp4")
        self.assertEqual(reframe.reframe_video(remove_background.session_for(REAL), FFMPEG, source, output, "1:1", stride=6), 6)


if __name__ == "__main__":
    unittest.main()
