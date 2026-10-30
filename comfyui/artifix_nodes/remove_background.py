"""Remove background on the Artifix engine (decision 13.111).

BiRefNet (github.com/ZhengPeng7/BiRefNet, MIT licence), from the official
ONNX export the installer puts in models/birefnet, run with onnxruntime: on
the GPU when onnxruntime-gpu finds CUDA, else on the CPU. The picture is
read at 1024x1024 with ImageNet normalisation, the model's mask (logits) is
turned into an alpha channel at the picture's own size, and the result is
saved as a PNG with transparency.

Video (13.112): every frame's subject is placed on a new background (green
screen, black, white, the clip blurred, or a picture such as the clip's Cast
location), keeping the clip's sound, as an H.264 MP4. On the CPU the model
runs on every third frame and the masks between are blended.

`cutout`, `place` and `video_masks` are pure (numpy and Pillow only) so they
are tested on their own.
"""

import glob
import os
import re
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageFilter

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
        run = lambda x: session.run(None, {name: x})[0]  # noqa: E731
        run.on_gpu = session.get_providers()[0] == "CUDAExecutionProvider"
        _sessions[path] = run
    return _sessions[path]


# video (13.112) ---------------------------------------------------------------

BACKGROUNDS = {"green": (0, 177, 64), "black": (0, 0, 0), "white": (255, 255, 255)}
MAX_FRAMES = 30 * 60
CPU_STRIDE = 3


def mask_of(run, frame):
    """A frame's subject mask, 0-1 float at the frame's size."""
    image = Image.fromarray(frame)
    alpha = to_alpha(run(to_input(image)), image.size)
    return np.asarray(alpha, dtype=np.float32) / 255.0


def video_masks(run, frames, stride=1):
    """
    (frame, mask) for each frame, in order. With stride > 1 the model runs on
    every stride-th frame and on the last; the masks between are blended.
    """
    previous = None  # (index, mask) of the last keyframe
    pending = []
    for index, frame in enumerate(frames):
        if previous is not None and index - previous[0] < stride:
            pending.append(frame)
            continue
        mask = mask_of(run, frame)
        if previous is not None:
            span = index - previous[0]
            for k, between in enumerate(pending, start=1):
                w = k / span
                yield between, previous[1] * (1 - w) + mask * w
        pending = []
        previous = (index, mask)
        yield frame, mask
    if pending:
        last = pending.pop()
        mask = mask_of(run, last)
        span = len(pending) + 1
        for k, between in enumerate(pending, start=1):
            w = k / span
            yield between, previous[1] * (1 - w) + mask * w
        yield last, mask


def backdrop(kind, frame_size, picture=None):
    """A fixed background for `kind`, or None when it follows each frame (blur)."""
    width, height = frame_size
    if kind in BACKGROUNDS:
        return np.full((height, width, 3), BACKGROUNDS[kind], dtype=np.float32)
    if kind == "image":
        if picture is None:
            raise ValueError("Pick a picture for the background.")
        picture = picture.convert("RGB")
        scale = max(width / picture.width, height / picture.height)
        size = (max(width, round(picture.width * scale)), max(height, round(picture.height * scale)))
        cover = picture.resize(size, Image.LANCZOS)
        left, top = (size[0] - width) // 2, (size[1] - height) // 2
        return np.asarray(cover.crop((left, top, left + width, top + height)), dtype=np.float32)
    if kind == "blur":
        return None
    raise ValueError("Unknown background.")


def place(frame, mask, kind, fixed=None):
    """The frame's subject over the background (8-bit RGB)."""
    if fixed is None:  # blur: the frame itself, softened
        radius = max(8, round(min(frame.shape[:2]) / 30))
        fixed = np.asarray(Image.fromarray(frame).filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32)
    a = mask[..., None]
    out = frame.astype(np.float32) * a + fixed * (1 - a)
    return (out + 0.5).clip(0, 255).astype(np.uint8)


def probe(ffmpeg, path):
    """(width, height, fps, has_audio) from FFmpeg's description of the file."""
    info = subprocess.run(
        [ffmpeg, "-hide_banner", "-nostdin", "-i", path], capture_output=True, text=True, errors="replace"
    ).stderr
    video = next((line for line in info.splitlines() if "Video:" in line), "")
    size = re.search(r"\b(\d{2,5})x(\d{2,5})\b", video)
    rate = re.search(r"([\d.]+) fps", video) or re.search(r"([\d.]+) tbr", video)
    if not size:
        raise ValueError("The clip could not be read.")
    return int(size.group(1)), int(size.group(2)), float(rate.group(1)) if rate else 30.0, "Audio:" in info


def remove_video_background(run, ffmpeg, source, output, kind, picture=None, on_progress=None, stride=None):
    """Decodes `source`, places each frame's subject on the background, encodes `output`."""
    width, height, fps, has_audio = probe(ffmpeg, source)
    if stride is None:
        stride = 1 if getattr(run, "on_gpu", False) else CPU_STRIDE
    fixed = backdrop(kind, (width, height), picture)
    frame_bytes = width * height * 3
    with tempfile.TemporaryFile() as log:
        decoder = subprocess.Popen(
            [ffmpeg, "-v", "error", "-nostdin", "-i", source, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
            stdout=subprocess.PIPE, stderr=log,
        )
        encode = [
            ffmpeg, "-v", "error", "-y", "-nostdin",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}", "-r", f"{fps:.3f}", "-i", "pipe:0",
        ]
        if has_audio:
            encode += ["-i", source, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k", "-shortest"]
        encode += [
            "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", output,
        ]
        encoder = subprocess.Popen(encode, stdin=subprocess.PIPE, stderr=log)

        def frames():
            for count in range(MAX_FRAMES):
                data = decoder.stdout.read(frame_bytes)
                if len(data) < frame_bytes:
                    return
                yield np.frombuffer(data, dtype=np.uint8).reshape(height, width, 3)
            raise ValueError("The clip is too long (30 minutes at most).")

        done = 0
        try:
            for frame, mask in video_masks(run, frames(), stride):
                encoder.stdin.write(place(frame, mask, kind, fixed).tobytes())
                done += 1
                if on_progress:
                    on_progress(done)
        finally:
            encoder.stdin.close()
            decoder.stdout.close()
            decoder.wait()
            encoder.wait()
        if encoder.returncode != 0 or done == 0:
            log.seek(0)
            lines = log.read().decode("utf-8", "replace").strip().splitlines()
            raise RuntimeError(f"The clip could not be made: {lines[-1] if lines else 'no frames'}")
    return done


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


class ArtifixRemoveVideoBackground:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "video": ("STRING", {"default": ""}),
                "background": (["green", "black", "white", "blur", "image"],),
            },
            "optional": {"picture": ("STRING", {"default": ""})},
        }

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "artifix"

    def run(self, video, background, picture=""):
        import uuid

        import comfy.utils
        import folder_paths

        input_dir = os.path.realpath(os.path.join(folder_paths.get_input_directory(), "artifix"))

        def uploaded(name, what):
            if not isinstance(name, str) or not NAME.match(name) or ".." in name:
                raise ValueError(f"The {what}'s name is invalid.")
            path = os.path.realpath(os.path.join(input_dir, name))
            if os.path.dirname(path) != input_dir or not os.path.isfile(path):
                raise ValueError(f"The {what} was not uploaded.")
            return path

        from .film_render import find_ffmpeg

        source = uploaded(video, "clip")
        image = None
        if background == "image":
            with Image.open(uploaded(picture, "picture")) as opened:
                image = opened.convert("RGB")
        model = find_model(folder_paths.models_dir)
        if not model:
            raise RuntimeError("The background model is missing. Run the latest Artifix installer.")
        ffmpeg = find_ffmpeg()
        if not ffmpeg:
            raise RuntimeError("FFmpeg was not found. Run the latest Artifix installer.")
        run = session_for(model)
        out_dir = os.path.join(folder_paths.get_output_directory(), "artifix")
        os.makedirs(out_dir, exist_ok=True)
        name = f"cutout-{uuid.uuid4().hex[:12]}.mp4"
        bar = comfy.utils.ProgressBar(1)
        remove_video_background(
            run, ffmpeg, source, os.path.join(out_dir, name), background, image,
            on_progress=lambda n: bar.update_absolute(n, n + 1),
        )
        return {"ui": {"gifs": [{"filename": name, "subfolder": "artifix", "type": "output", "format": "video/h264-mp4"}]}}
