"""Artifix local clipper: faster-whisper transcription helper (decision 13.42).

Usage:
    python scripts/clipper/transcribe.py --check
    python scripts/clipper/transcribe.py VIDEO [--model small] [--device auto]

Prints one JSON line on stdout:
    {"language", "duration", "words": [{"start", "end", "word"}], "energy": [rms per second, 0..1]}

Setup (docs/local-gpu.md "Local AI clipper"): pip install faster-whisper.
CUDA on an RTX 4060 needs the cuBLAS and cuDNN 9 libraries for CUDA 12
(pip install nvidia-cublas-cu12 nvidia-cudnn-cu12==9.*). Runs on the CPU
when CUDA is missing.
"""

import argparse
import json
import os
import sys


def add_cuda_dll_dirs() -> None:
    """pip's nvidia-cublas-cu12 / nvidia-cudnn-cu12 wheels put their DLLs in
    site-packages/nvidia/<lib>/bin, which Windows does not search. Add those
    folders for this process, so no PATH change is needed (decision 13.44)."""
    if os.name != "nt":
        return
    import importlib.util

    spec = importlib.util.find_spec("nvidia")
    for root in (spec.submodule_search_locations or []) if spec else []:
        for name in os.listdir(root):
            bin_dir = os.path.join(root, name, "bin")
            if not os.path.isdir(bin_dir):
                continue
            os.environ["PATH"] = bin_dir + os.pathsep + os.environ.get("PATH", "")
            try:
                os.add_dll_directory(bin_dir)
            except OSError:
                pass


add_cuda_dll_dirs()


def check() -> int:
    try:
        import faster_whisper  # noqa: F401
    except Exception as error:  # pragma: no cover - reported to the admin
        print(json.dumps({"ok": False, "error": str(error)}))
        return 1
    cuda = False
    try:
        import ctranslate2

        cuda = ctranslate2.get_cuda_device_count() > 0
    except Exception:
        pass
    print(
        json.dumps(
            {
                "ok": True,
                "version": getattr(faster_whisper, "__version__", "unknown"),
                "cuda": cuda,
            }
        )
    )
    return 0


def energy_per_second(audio, rate: int = 16000):
    import numpy as np

    seconds = len(audio) // rate
    if seconds == 0:
        return []
    frames = np.asarray(audio[: seconds * rate], dtype=np.float32).reshape(seconds, rate)
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    peak = float(rms.max()) or 1.0
    return [round(float(v) / peak, 3) for v in rms]


def transcribe(path: str, model_size: str, device: str, language) -> int:
    from faster_whisper import WhisperModel, decode_audio

    if device == "auto":
        try:
            import ctranslate2

            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    audio = decode_audio(path, sampling_rate=16000)

    def run(on: str):
        compute = "int8_float16" if on == "cuda" else "int8"
        model = WhisperModel(model_size, device=on, compute_type=compute)
        segments, info = model.transcribe(
            audio,
            language=language,
            word_timestamps=True,
            vad_filter=True,
            beam_size=5,
        )
        found = []
        for segment in segments:  # decoding happens while iterating
            for w in segment.words or []:
                found.append(
                    {"start": round(w.start, 2), "end": round(w.end, 2), "word": w.word.strip()}
                )
        return found, info

    try:
        words, info = run(device)
    except RuntimeError as error:
        # The GPU could not run it (missing CUDA DLLs, out of VRAM while
        # ComfyUI holds the card): the CPU and system RAM take over.
        if device != "cuda":
            raise
        print(f"cuda failed, using the cpu: {error}", file=sys.stderr)
        words, info = run("cpu")
    print(
        json.dumps(
            {
                "language": info.language,
                "duration": round(float(info.duration), 2),
                "words": words,
                "energy": energy_per_second(audio),
            }
        )
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("video", nargs="?")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--model", default="small")
    parser.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    parser.add_argument("--language", default=None)
    args = parser.parse_args()
    if args.check:
        return check()
    if not args.video:
        parser.error("VIDEO is required")
    return transcribe(args.video, args.model, args.device, args.language)


if __name__ == "__main__":
    sys.exit(main())
