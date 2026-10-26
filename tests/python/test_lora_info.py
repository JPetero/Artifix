"""Tests for comfyui/artifix_nodes/lora_info.py (decision 13.63).

Run: python3 -I tests/python/test_lora_info.py (tests/local-gpu-video.test.mjs
runs it when python3 is installed). Plain unittest, no ComfyUI or torch.
"""

import hashlib
import importlib.util
import json
import os
import struct
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE = os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes", "lora_info.py")
spec = importlib.util.spec_from_file_location("lora_info", MODULE)
lora_info = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lora_info)


def write_safetensors(path, header, payload=b"\0" * 64):
    body = json.dumps(header).encode("utf-8")
    with open(path, "wb") as handle:
        handle.write(struct.pack("<Q", len(body)))
        handle.write(body)
        handle.write(payload)


class LoraInfoTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.dir.cleanup()

    def test_shapes_and_metadata_without_changing_the_file(self):
        path = os.path.join(self.dir.name, "mia.safetensors")
        write_safetensors(
            path,
            {
                "__metadata__": {"ss_base_model_version": "wan2.1_t2v_14B"},
                "diffusion_model.blocks.0.self_attn.q.lora_A.weight": {
                    "dtype": "BF16",
                    "shape": [32, 5120],
                    "data_offsets": [0, 32],
                },
            },
        )
        before = hashlib.sha256(open(path, "rb").read()).hexdigest()
        mtime = os.stat(path).st_mtime
        info = lora_info.lora_info("mia.safetensors", path)
        self.assertEqual(
            info["tensors"]["diffusion_model.blocks.0.self_attn.q.lora_A.weight"],
            [32, 5120],
        )
        self.assertEqual(info["metadata"]["ss_base_model_version"], "wan2.1_t2v_14B")
        self.assertEqual(hashlib.sha256(open(path, "rb").read()).hexdigest(), before)
        self.assertEqual(os.stat(path).st_mtime, mtime)

    def test_rejects_bad_files(self):
        short = os.path.join(self.dir.name, "short.safetensors")
        open(short, "wb").write(b"abc")
        with self.assertRaises(lora_info.LoraInfoError):
            lora_info.lora_info("short.safetensors", short)
        bad = os.path.join(self.dir.name, "bad.safetensors")
        with open(bad, "wb") as handle:
            handle.write(struct.pack("<Q", 10))
            handle.write(b"{not json}")
        with self.assertRaises(lora_info.LoraInfoError):
            lora_info.lora_info("bad.safetensors", bad)
        huge = os.path.join(self.dir.name, "huge.safetensors")
        open(huge, "wb").write(struct.pack("<Q", 2**40))
        with self.assertRaises(lora_info.LoraInfoError):
            lora_info.lora_info("huge.safetensors", huge)
        ckpt = os.path.join(self.dir.name, "old.ckpt")
        open(ckpt, "wb").write(b"x" * 16)
        with self.assertRaises(lora_info.LoraInfoError) as caught:
            lora_info.lora_info("old.ckpt", ckpt)
        self.assertEqual(caught.exception.status, 415)


if __name__ == "__main__":
    unittest.main(verbosity=1)
