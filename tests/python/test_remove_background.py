"""Tests for comfyui/artifix_nodes/remove_background.py (decision 13.111).

Run: python3 -I tests/python/test_remove_background.py (tests/remove-
background.test.mjs runs it when python3, numpy and Pillow are installed).
A stand-in model checks the pre- and post-processing; with ARTIFIX_BIREFNET
set to the BiRefNet ONNX file and onnxruntime installed, the real model runs.
"""

import importlib.util
import json
import os
import shutil
import subprocess
import tempfile
import unittest

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE = os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes", "remove_background.py")
spec = importlib.util.spec_from_file_location("remove_background", MODULE)
rb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rb)

REAL = os.environ.get("ARTIFIX_BIREFNET")


def picture(width=640, height=480):
    """A white square on a dark background."""
    image = Image.new("RGB", (width, height), (20, 30, 40))
    image.paste((240, 240, 240), (width // 4, height // 4, width * 3 // 4, height * 3 // 4))
    return image


class CutoutTest(unittest.TestCase):
    def test_input_is_normalised_1024_rgb(self):
        x = rb.to_input(picture())
        self.assertEqual(x.shape, (1, 3, 1024, 1024))
        self.assertEqual(x.dtype, np.float32)
        # The dark corner, ImageNet-normalised.
        self.assertAlmostEqual(float(x[0, 0, 0, 0]), (20 / 255 - 0.485) / 0.229, places=4)

    def test_logits_become_alpha_at_the_picture_size(self):
        seen = {}

        def stand_in(x):
            seen["shape"] = x.shape
            # Logits: bright pixels are the subject.
            return (x[:, :1] > 0).astype(np.float32) * 40 - 20

        out = rb.cutout(stand_in, picture())
        self.assertEqual(seen["shape"], (1, 3, 1024, 1024))
        self.assertEqual(out.mode, "RGBA")
        self.assertEqual(out.size, (640, 480))
        self.assertEqual(out.getpixel((320, 240))[3], 255)
        self.assertEqual(out.getpixel((10, 10))[3], 0)
        self.assertEqual(out.getpixel((320, 240))[:3], (240, 240, 240))

    def test_a_0_to_1_mask_is_used_as_it_is(self):
        alpha = rb.to_alpha(np.full((1, 1, 1024, 1024), 0.5, dtype=np.float32), (10, 10))
        self.assertEqual(alpha.getpixel((5, 5)), 128)

    def test_model_preference(self):
        root = tempfile.mkdtemp()
        os.makedirs(os.path.join(root, "birefnet"))
        self.assertIsNone(rb.find_model(root))
        lite = os.path.join(root, "birefnet", rb.MODEL_PREFERENCE[1])
        open(lite, "wb").close()
        self.assertEqual(rb.find_model(root), lite)
        full = os.path.join(root, "birefnet", rb.MODEL_PREFERENCE[0])
        open(full, "wb").close()
        self.assertEqual(rb.find_model(root), full)


@unittest.skipUnless(REAL and os.path.isfile(REAL or ""), "ARTIFIX_BIREFNET not set")
class RealModelTest(unittest.TestCase):
    def test_the_subject_stays_and_the_background_goes(self):
        run = rb.session_for(REAL)
        out = rb.cutout(run, picture(800, 600))
        self.assertGreater(out.getpixel((400, 300))[3], 200)
        self.assertLess(out.getpixel((15, 15))[3], 30)


def stand_in(x):
    """Bright pixels are the subject (logits)."""
    stand_in.calls += 1
    return (x[:, :1] > 0).astype(np.float32) * 40 - 20


stand_in.calls = 0


class VideoTest(unittest.TestCase):
    def test_masks_every_stride_frame_and_the_last_blending_between(self):
        frames = [np.asarray(picture(64, 48)) for _ in range(7)]
        stand_in.calls = 0
        out = list(rb.video_masks(stand_in, iter(frames), stride=3))
        self.assertEqual(len(out), 7)
        # Keyframes 0, 3, 6.
        self.assertEqual(stand_in.calls, 3)
        stand_in.calls = 0
        out = list(rb.video_masks(stand_in, iter(frames[:5]), stride=3))
        self.assertEqual(len(out), 5)
        self.assertEqual(stand_in.calls, 3)  # 0, 3 and the last (4)
        for frame, mask in out:
            self.assertEqual(mask.shape, (48, 64))

    def test_blending_is_linear_between_keyframes(self):
        black = np.zeros((48, 64, 3), np.uint8)
        white = np.full((48, 64, 3), 255, np.uint8)
        out = list(rb.video_masks(stand_in, iter([black, black, black, white]), stride=3))
        values = [round(float(mask.mean()), 2) for _, mask in out]
        self.assertEqual(values, [0.0, 0.33, 0.67, 1.0])

    def test_backgrounds(self):
        frame = np.asarray(picture(64, 48))
        mask = np.zeros((48, 64), np.float32)
        mask[12:36, 16:48] = 1
        green = rb.place(frame, mask, "green", rb.backdrop("green", (64, 48)))
        self.assertEqual(tuple(green[0, 0]), (0, 177, 64))
        self.assertEqual(tuple(green[24, 32]), (240, 240, 240))
        blur = rb.place(frame, mask, "blur", rb.backdrop("blur", (64, 48)))
        self.assertEqual(tuple(blur[24, 32]), (240, 240, 240))
        sky = Image.new("RGB", (300, 100), (10, 120, 250))
        fixed = rb.backdrop("image", (64, 48), sky)
        self.assertEqual(fixed.shape, (48, 64, 3))
        self.assertEqual(tuple(rb.place(frame, mask, "image", fixed)[0, 0]), (10, 120, 250))
        with self.assertRaises(ValueError):
            rb.backdrop("image", (64, 48), None)
        with self.assertRaises(ValueError):
            rb.backdrop("plaid", (64, 48))


FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")


def clip(folder, frames=12, size="160x120"):
    path = os.path.join(folder, "clip.mp4")
    subprocess.run(
        [FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=0x141e28:s={size}:r=12:d={frames / 12}",
         "-f", "lavfi", "-i", f"sine=f=440:d={frames / 12}",
         "-vf", "drawbox=x=iw/4:y=ih/4:w=iw/2:h=ih/2:color=0xf0f0f0:t=fill", "-shortest", "-pix_fmt", "yuv420p", path],
        check=True,
    )
    return path


def described(path):
    probe = subprocess.run(
        [FFPROBE, "-v", "error", "-count_frames", "-show_entries", "stream=codec_type,width,height,nb_read_frames",
         "-of", "json", path], capture_output=True, text=True, check=True,
    )
    return json.loads(probe.stdout)["streams"]


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg not installed")
class VideoRenderTest(unittest.TestCase):
    def test_a_clip_on_green_keeps_its_size_frames_and_sound(self):
        folder = tempfile.mkdtemp()
        source = clip(folder)
        output = os.path.join(folder, "out.mp4")
        progress = []
        stand_in.calls = 0
        done = rb.remove_video_background(stand_in, FFMPEG, source, output, "green", on_progress=progress.append, stride=3)
        self.assertEqual(done, 12)
        self.assertEqual(progress[-1], 12)
        self.assertEqual(stand_in.calls, 5)  # 0, 3, 6, 9 and the last
        streams = described(output)
        video = next(s for s in streams if s["codec_type"] == "video")
        self.assertEqual((video["width"], video["height"]), (160, 120))
        self.assertEqual(int(video["nb_read_frames"]), 12)
        self.assertIn("audio", [s["codec_type"] for s in streams])
        frame = subprocess.run(
            [FFMPEG, "-v", "error", "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
            capture_output=True, check=True,
        ).stdout
        pixels = np.frombuffer(frame, np.uint8).reshape(120, 160, 3)
        corner, centre = pixels[5, 5].astype(int), pixels[60, 80].astype(int)
        self.assertTrue(abs(corner[1] - 177) < 12 and corner[0] < 20, corner)
        self.assertTrue(all(c > 220 for c in centre), centre)

    @unittest.skipUnless(REAL and os.path.isfile(REAL or ""), "ARTIFIX_BIREFNET not set")
    def test_the_real_model_on_a_short_clip(self):
        folder = tempfile.mkdtemp()
        source = clip(folder, frames=4, size="320x240")
        output = os.path.join(folder, "out.mp4")
        done = rb.remove_video_background(rb.session_for(REAL), FFMPEG, source, output, "white", stride=3)
        self.assertEqual(done, 4)


if __name__ == "__main__":
    unittest.main()
