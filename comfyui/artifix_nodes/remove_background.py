"""Remove background on the Artifix engine (decision 13.111).

BiRefNet (github.com/ZhengPeng7/BiRefNet, MIT licence), from the official
ONNX export the installer puts in models/birefnet, run with onnxruntime: on
the GPU when onnxruntime-gpu finds CUDA, else on the CPU. The picture is
read at 1024x1024 with ImageNet normalisation, the model's mask (logits) is
turned into an alpha channel at the picture's own size, and the result is
saved as a PNG with transparency.

`cutout` is pure (numpy and Pillow only) so it is tested on its own.
"""

import glob
import os
import re

import numpy as np
from PIL import Image

SIZE = 1024
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
NAME = re.compile(r"^[\w][\w.\-]{0,120}$")
MAX_PIXELS = 40_000_000

# The bigger general model wins when the owner adds it; the lite one ships.
MODEL_PREFERENCE = ("BiRefNet-general-epoch_244.onnx", "BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx")


def to_input(image):
    """The model's input: 1x3x1024x1024 float32, ImageNet-normalised RGB."""
    rgb = image.convert("RGB").resize((SIZE, SIZE), Image.BILINEAR)
    x = (np.asarray(rgb, dtype=np.float32) / 255.0 - MEAN) / STD
    return x.transpose(2, 0, 1)[None].astype(np.float32)


def to_alpha(output, size):
    """The model's mask (logits, or 0-1) as an 8-bit alpha at `size`."""
    mask = np.asarray(output, dtype=np.float32).reshape(SIZE, SIZE)
    if mask.min() < 0 or mask.max() > 1:
        mask = 1.0 / (1.0 + np.exp(-np.clip(mask, -60, 60)))
    alpha = Image.fromarray((mask * 255.0 + 0.5).astype(np.uint8), "L")
    return alpha.resize(size, Image.BILINEAR)


def cutout(run, image):
    """The picture with its background transparent. `run(x)` runs the model."""
    image = image.convert("RGB")
    alpha = to_alpha(run(to_input(image)), image.size)
    out = image.convert("RGBA")
    out.putalpha(alpha)
    return out


def find_model(models_dir):
    for name in MODEL_PREFERENCE:
        path = os.path.join(models_dir, "birefnet", name)
        if os.path.isfile(path):
            return path
    found = sorted(glob.glob(os.path.join(models_dir, "birefnet", "*.onnx")))
    return found[0] if found else None


_sessions = {}


def session_for(path):
    """One onnxruntime session per model file, GPU first."""
    if path not in _sessions:
        import onnxruntime as ort

        try:  # onnxruntime-gpu finds CUDA through PyTorch's own libraries.
            import torch  # noqa: F401

            if hasattr(ort, "preload_dlls"):
                ort.preload_dlls()
        except Exception:
            pass
        available = ort.get_available_providers()
        providers = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in available]
        session = ort.InferenceSession(path, providers=providers or None)
        name = session.get_inputs()[0].name
        _sessions[path] = lambda x: session.run(None, {name: x})[0]
    return _sessions[path]


class ArtifixRemoveBackground:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"image": ("STRING", {"default": ""})}}

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "artifix"

    def run(self, image):
        import uuid

        import folder_paths

        if not isinstance(image, str) or not NAME.match(image) or ".." in image:
            raise ValueError("The picture's name is invalid.")
        input_dir = os.path.realpath(os.path.join(folder_paths.get_input_directory(), "artifix"))
        path = os.path.realpath(os.path.join(input_dir, image))
        if os.path.dirname(path) != input_dir or not os.path.isfile(path):
            raise ValueError("The picture was not uploaded.")
        model = find_model(folder_paths.models_dir)
        if not model:
            raise RuntimeError("The background model is missing. Run the latest Artifix installer.")
        try:
            run = session_for(model)
        except ImportError as error:
            raise RuntimeError("onnxruntime is missing. Run the latest Artifix installer.") from error
        with Image.open(path) as source:
            if source.width * source.height > MAX_PIXELS:
                raise ValueError("The picture is too large.")
            result = cutout(run, source)
        out_dir = os.path.join(folder_paths.get_output_directory(), "artifix")
        os.makedirs(out_dir, exist_ok=True)
        name = f"cutout-{uuid.uuid4().hex[:12]}.png"
        result.save(os.path.join(out_dir, name), optimize=True)
        return {"ui": {"images": [{"filename": name, "subfolder": "artifix", "type": "output"}]}}
