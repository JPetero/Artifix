"""Tests for comfyui/artifix_nodes/remove_background.py (decision 13.111).

Run: python3 -I tests/python/test_remove_background.py (tests/remove-
background.test.mjs runs it when python3, numpy and Pillow are installed).
A stand-in model checks the pre- and post-processing; with ARTIFIX_BIREFNET
set to the BiRefNet ONNX file and onnxruntime installed, the real model runs.
"""

import importlib.util
import os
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


if __name__ == "__main__":
    unittest.main()
