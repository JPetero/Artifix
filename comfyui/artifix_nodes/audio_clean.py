"""Take the hiss out of MiniMax H3's sound (decision 13.161).

H3's soundtrack carries a steady hiss under rain, traffic and voices. FFmpeg's
FFT denoiser (afftdn) at 7 dB of reduction, with noise tracking, was the
owner's pick by ear on the raincoat clip: 4 left hiss, 12 also took the rain.
The sound goes through FFmpeg as raw 32-bit float and comes back the same
length. `filter_graph` and `command` are pure.
"""

import subprocess

DEFAULT_REDUCTION = 7


def filter_graph(reduction):
    reduction = max(0.0, min(30.0, float(reduction)))
    return f"highpass=f=40,afftdn=nr={reduction:g}:nf=-45:tn=1"


def command(ffmpeg, sample_rate, channels, reduction):
    raw = ["-f", "f32le", "-ar", str(int(sample_rate)), "-ac", str(int(channels))]
    return [ffmpeg, "-v", "error", "-nostdin", *raw, "-i", "pipe:0", "-af", filter_graph(reduction), *raw, "pipe:1"]


def clean(ffmpeg, samples, sample_rate, reduction):
    """`samples`: float32 numpy array (frames, channels). Returns the same shape."""
    import numpy as np

    frames, channels = samples.shape
    done = subprocess.run(
        command(ffmpeg, sample_rate, channels, reduction),
        input=np.ascontiguousarray(samples, dtype="<f4").tobytes(),
        capture_output=True,
    )
    if done.returncode != 0:
        lines = done.stderr.decode(errors="replace").strip().splitlines()
        raise RuntimeError(f"The sound could not be cleaned: {lines[-1] if lines else 'FFmpeg failed'}")
    out = np.frombuffer(done.stdout, dtype="<f4").reshape(-1, channels)
    if len(out) >= frames:
        return out[:frames]
    return np.concatenate([out, np.zeros((frames - len(out), channels), dtype="<f4")])


class ArtifixCleanAudio:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "audio": ("AUDIO",),
                "reduction": ("FLOAT", {"default": DEFAULT_REDUCTION, "min": 0, "max": 30, "step": 0.5}),
            }
        }

    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "run"
    CATEGORY = "artifix"

    def run(self, audio, reduction):
        import torch

        from .film_render import find_ffmpeg

        ffmpeg = find_ffmpeg()
        if not ffmpeg or reduction <= 0:
            return (audio,)
        wave = audio["waveform"]
        rate = audio["sample_rate"]
        cleaned = [
            torch.from_numpy(clean(ffmpeg, item.transpose(0, 1).float().cpu().numpy(), rate, reduction).copy()).transpose(0, 1)
            for item in wave
        ]
        return ({"waveform": torch.stack(cleaned).to(wave.dtype), "sample_rate": rate},)
