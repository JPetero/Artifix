"""Artifix movie creator: local narration with Piper (decision 13.44).

Usage:
    python scripts/movies/tts.py --check
    python scripts/movies/tts.py --model VOICE.onnx --text-file LINE.txt --out LINE.wav

Free and offline: a Piper voice (an .onnx file plus its .onnx.json) speaks
the text into a WAV file on this PC. No API, no account. Voices download
once from huggingface.co/rhasspy/piper-voices into the movie voices folder
(docs/local-gpu.md "Local movie creator"). Prints one JSON line on stdout.

Setup: pip install piper-tts (in the same Python as faster-whisper is fine).
"""

import argparse
import json
import sys
import wave


def check() -> int:
    try:
        import piper  # noqa: F401
    except Exception as error:  # pragma: no cover - reported to the admin
        print(json.dumps({"ok": False, "error": str(error)}))
        return 1
    print(json.dumps({"ok": True}))
    return 0


def speak(model: str, text: str, out: str) -> int:
    from piper import PiperVoice

    voice = PiperVoice.load(model)
    with wave.open(out, "wb") as wav_file:
        # piper-tts 1.3+ names it synthesize_wav; 1.2 wrote the header itself.
        if hasattr(voice, "synthesize_wav"):
            voice.synthesize_wav(text, wav_file)
        else:  # pragma: no cover - older piper-tts
            voice.synthesize(text, wav_file)
    with wave.open(out, "rb") as done:
        seconds = done.getnframes() / float(done.getframerate() or 1)
    print(json.dumps({"ok": True, "seconds": round(seconds, 3)}))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--model")
    parser.add_argument("--text-file")
    parser.add_argument("--out")
    args = parser.parse_args()
    if args.check:
        return check()
    if not (args.model and args.text_file and args.out):
        parser.error("--model, --text-file and --out are required")
    with open(args.text_file, encoding="utf-8") as handle:
        text = handle.read().strip()
    if not text:
        print(json.dumps({"ok": False, "error": "empty text"}))
        return 1
    try:
        return speak(args.model, text, args.out)
    except Exception as error:  # pragma: no cover - reported to the admin
        print(json.dumps({"ok": False, "error": str(error)}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
