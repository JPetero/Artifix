"""Captions from speech on the Artifix engine (decision 13.117).

ArtifixTranscribe runs transcribe.py (a copy of scripts/clipper/transcribe.py,
faster-whisper with word timestamps, decision 13.42) on a clip or voice line
in input/artifix, with the Python that has faster-whisper: the installer's
clipper environment (venvs/clipper, with the large-v3 model), or this
ComfyUI's own Python where faster-whisper is installed (rented engines). The
words come back in the job's history, so no file is written.
"""

import importlib.util
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "transcribe.py")
NAME = re.compile(r"^[\w][\w.\-]{0,120}$")
LANGUAGE = re.compile(r"^[a-z]{2,3}$")
MODEL = "large-v3"
TIMEOUT = 30 * 60


def find_python(models_dir, environ=None, has_module=None):
    """The Python to run faster-whisper with, or None."""
    environ = os.environ if environ is None else environ
    has_module = has_module or (lambda name: importlib.util.find_spec(name) is not None)
    candidates = []
    if environ.get("ARTIFIX_WHISPER_PYTHON"):
        candidates.append(environ["ARTIFIX_WHISPER_PYTHON"])
    # models_dir is <Root>/ComfyUI_windows_portable/ComfyUI/models.
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(models_dir))))
    candidates += [
        os.path.join(root, "venvs", "clipper", "Scripts", "python.exe"),
        os.path.join(root, "venvs", "clipper", "bin", "python"),
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    return sys.executable if has_module("faster_whisper") else None


def parse_words(stdout):
    """The helper's last JSON line, checked: language, duration and words."""
    lines = [line for line in stdout.strip().splitlines() if line.strip()]
    try:
        data = json.loads(lines[-1]) if lines else None
    except ValueError:
        data = None
    if not isinstance(data, dict) or not isinstance(data.get("words"), list):
        raise RuntimeError("The speech helper did not answer with words.")
    words = [
        {"start": float(w["start"]), "end": float(w["end"]), "word": str(w["word"])}
        for w in data["words"]
        if isinstance(w, dict) and {"start", "end", "word"} <= set(w)
    ]
    return {
        "language": str(data.get("language") or ""),
        "duration": float(data.get("duration") or 0),
        "words": words,
        "energy": [],
    }


def transcribe(python, media, language=None, run=subprocess.run):
    argv = [python, SCRIPT, media, "--model", MODEL, "--device", "auto"]
    if language:
        argv += ["--language", language]
    done = run(argv, capture_output=True, text=True, errors="replace", timeout=TIMEOUT)
    if done.returncode != 0:
        lines = (done.stderr or "").strip().splitlines()
        raise RuntimeError(f"Speech to text failed: {lines[-1] if lines else 'no output'}")
    return parse_words(done.stdout)


class ArtifixTranscribe:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {"media": ("STRING", {"default": ""})},
            "optional": {"language": ("STRING", {"default": ""})},
        }

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "artifix"

    def run(self, media, language=""):
        import folder_paths

        if not isinstance(media, str) or not NAME.match(media) or ".." in media:
            raise ValueError("The clip's name is invalid.")
        if language and not LANGUAGE.match(language):
            raise ValueError("The language is invalid.")
        input_dir = os.path.realpath(os.path.join(folder_paths.get_input_directory(), "artifix"))
        path = os.path.realpath(os.path.join(input_dir, media))
        if os.path.dirname(path) != input_dir or not os.path.isfile(path):
            raise ValueError("The clip was not uploaded.")
        python = find_python(folder_paths.models_dir)
        if not python:
            raise RuntimeError("Speech to text needs the Clipper part of the Artifix installer.")
        result = transcribe(python, path, language or None)
        return {"ui": {"artifix_transcript": [json.dumps(result)]}}
