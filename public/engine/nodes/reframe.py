"""Auto reframe on the Artifix engine (decision 13.118).

A clip of one shape cropped to the film's (16:9, 9:16 or 1:1) with the crop
following the subject: BiRefNet (remove_background.py) masks a sampled
frame every few frames, each mask's centre of mass is the subject's place,
and that path is filled in and smoothed over about a second so the virtual
camera glides. The crop keeps the clip's resolution and its sound.

`crop_size`, `subject_centre` and `camera_path` are pure, tested on their own.
"""

import os
import subprocess
import tempfile

import numpy as np

try:
    from .remove_background import NAME, mask_of, probe
except ImportError:  # loaded on its own (tests)
    from remove_background import NAME, mask_of, probe

ASPECTS = {"16:9": (16, 9), "9:16": (9, 16), "1:1": (1, 1)}
GPU_STRIDE = 4
CPU_STRIDE = 12
MAX_FRAMES = 30 * 60


def crop_size(width, height, aspect):
    """The largest even crop of the aspect inside width x height."""
    a, b = ASPECTS[aspect]
    crop_w, crop_h = width, round(width * b / a)
    if crop_h > height:
        crop_w, crop_h = round(height * a / b), height
    return max(2, crop_w // 2 * 2), max(2, crop_h // 2 * 2)


def subject_centre(mask, fallback):
    """(x, y) of the mask's centre of mass, or `fallback` when it is empty."""
    total = float(mask.sum())
    if total < mask.size * 0.002:
        return fallback
    ys, xs = np.indices(mask.shape)
    return float((xs * mask).sum() / total), float((ys * mask).sum() / total)


def camera_path(keys, frames, window, low, high):
    """
    Each frame's crop centre on one axis: the keyframes' (index, value)
    filled in linearly, smoothed by a moving average of `window` frames,
    then held inside [low, high] so the crop stays in the picture.
    """
    if frames <= 0:
        return []
    if not keys:
        return [min(high, max(low, (low + high) / 2))] * frames
    index = np.array([k for k, _ in keys], dtype=np.float64)
    value = np.array([v for _, v in keys], dtype=np.float64)
    path = np.interp(np.arange(frames), index, value)
    window = max(1, min(int(window), frames))
    if window > 1:
        padded = np.pad(path, (window // 2, window - 1 - window // 2), mode="edge")
        path = np.convolve(padded, np.ones(window) / window, mode="valid")
    return [float(min(high, max(low, v))) for v in path]


def _frames(ffmpeg, source, width, height, log):
    decoder = subprocess.Popen(
        [ffmpeg, "-v", "error", "-nostdin", "-i", source, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
        stdout=subprocess.PIPE, stderr=log,
    )
    size = width * height * 3
    try:
        for _ in range(MAX_FRAMES):
            data = decoder.stdout.read(size)
            if len(data) < size:
                return
            yield np.frombuffer(data, dtype=np.uint8).reshape(height, width, 3)
        raise ValueError("The clip is too long (30 minutes at most).")
    finally:
        decoder.stdout.close()
        decoder.wait()


def reframe_video(run, ffmpeg, source, output, aspect, on_progress=None, stride=None):
    """Crops `source` to `aspect` following its subject; answers the frame count."""
    if aspect not in ASPECTS:
        raise ValueError("Unknown shape.")
    width, height, fps, has_audio = probe(ffmpeg, source)
    crop_w, crop_h = crop_size(width, height, aspect)
    if stride is None:
        stride = GPU_STRIDE if getattr(run, "on_gpu", False) else CPU_STRIDE
    with tempfile.TemporaryFile() as log:
        # Pass 1: where the subject is, on every stride-th frame and the last.
        keys_x, keys_y = [], []
        centre = (width / 2, height / 2)
        count = 0
        last = None
        for index, frame in enumerate(_frames(ffmpeg, source, width, height, log)):
            count = index + 1
            last = frame
            if index % stride == 0:
                centre = subject_centre(mask_of(run, frame), centre)
                keys_x.append((index, centre[0]))
                keys_y.append((index, centre[1]))
        if count == 0:
            raise RuntimeError("The clip has no frames.")
        if (count - 1) % stride:
            centre = subject_centre(mask_of(run, last), centre)
            keys_x.append((count - 1, centre[0]))
            keys_y.append((count - 1, centre[1]))
        window = round(fps)
        xs = camera_path(keys_x, count, window, crop_w / 2, width - crop_w / 2)
        ys = camera_path(keys_y, count, window, crop_h / 2, height - crop_h / 2)

        # Pass 2: crop every frame on the path.
        encode = [
            ffmpeg, "-v", "error", "-y", "-nostdin",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{crop_w}x{crop_h}", "-r", f"{fps:.3f}", "-i", "pipe:0",
        ]
        if has_audio:
            encode += ["-i", source, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k", "-shortest"]
        encode += ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output]
        encoder = subprocess.Popen(encode, stdin=subprocess.PIPE, stderr=log)
        done = 0
        try:
            for index, frame in enumerate(_frames(ffmpeg, source, width, height, log)):
                if index >= count:
                    break
                left = int(round(xs[index] - crop_w / 2))
                top = int(round(ys[index] - crop_h / 2))
                left = min(max(0, left), width - crop_w)
                top = min(max(0, top), height - crop_h)
                encoder.stdin.write(np.ascontiguousarray(frame[top : top + crop_h, left : left + crop_w]).tobytes())
                done += 1
                if on_progress:
                    on_progress(done)
        finally:
            encoder.stdin.close()
            encoder.wait()
        if encoder.returncode != 0 or done == 0:
            log.seek(0)
            lines = log.read().decode("utf-8", "replace").strip().splitlines()
            raise RuntimeError(f"The clip could not be reframed: {lines[-1] if lines else 'no frames'}")
    return done


class ArtifixReframe:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"video": ("STRING", {"default": ""}), "aspect": (list(ASPECTS),)}}

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "artifix"

    def run(self, video, aspect):
        import uuid

        import comfy.utils
        import folder_paths

        from .film_render import find_ffmpeg
        from .remove_background import find_model, session_for

        if not isinstance(video, str) or not NAME.match(video) or ".." in video:
            raise ValueError("The clip's name is invalid.")
        input_dir = os.path.realpath(os.path.join(folder_paths.get_input_directory(), "artifix"))
        source = os.path.realpath(os.path.join(input_dir, video))
        if os.path.dirname(source) != input_dir or not os.path.isfile(source):
            raise ValueError("The clip was not uploaded.")
        model = find_model(folder_paths.models_dir)
        if not model:
            raise RuntimeError("Reframing needs the BiRefNet model. Run the latest Artifix installer.")
        ffmpeg = find_ffmpeg()
        if not ffmpeg:
            raise RuntimeError("FFmpeg was not found. Run the latest Artifix installer.")
        out_dir = os.path.join(folder_paths.get_output_directory(), "artifix")
        os.makedirs(out_dir, exist_ok=True)
        name = f"reframe-{uuid.uuid4().hex[:12]}.mp4"
        bar = comfy.utils.ProgressBar(1)
        reframe_video(
            session_for(model), ffmpeg, source, os.path.join(out_dir, name), aspect,
            on_progress=lambda n: bar.update_absolute(n, n + 1),
        )
        return {"ui": {"gifs": [{"filename": name, "subfolder": "artifix", "type": "output", "format": "video/h264-mp4"}]}}
