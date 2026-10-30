"""Tests for comfyui/artifix_nodes/capabilities.py (decision 13.116).

Run: python3 -I tests/python/test_capabilities.py (tests/engine-features.test.mjs
runs it when python3 is installed). Plain unittest, no ComfyUI.
"""

import importlib.util
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE = os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes", "capabilities.py")
spec = importlib.util.spec_from_file_location("capabilities", MODULE)
caps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(caps)


class CapabilitiesTest(unittest.TestCase):
    def test_everything_present(self):
        out = caps.capabilities(
            "/m", lambda: "/usr/bin/ffmpeg", lambda d: f"{d}/birefnet/x.onnx",
            lambda: ["CUDAExecutionProvider", "CPUExecutionProvider"], lambda d: "/py",
        )
        self.assertEqual(out, {"version": 1, "ffmpeg": True, "onnxruntime": True, "onnxGpu": True, "birefnet": True, "whisper": True})

    def test_nothing_present(self):
        out = caps.capabilities("/m", lambda: None, lambda d: None, lambda: None)
        self.assertEqual(out, {"version": 1, "ffmpeg": False, "onnxruntime": False, "onnxGpu": False, "birefnet": False, "whisper": False})

    def test_cpu_only_onnxruntime(self):
        out = caps.capabilities("/m", lambda: None, lambda d: None, lambda: ["CPUExecutionProvider"])
        self.assertTrue(out["onnxruntime"])
        self.assertFalse(out["onnxGpu"])

    def test_providers_reads_the_installed_onnxruntime(self):
        found = caps.onnx_providers()
        self.assertTrue(found is None or "CPUExecutionProvider" in found)


if __name__ == "__main__":
    unittest.main()
