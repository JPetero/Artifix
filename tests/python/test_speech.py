"""Tests for comfyui/artifix_nodes/speech.py (decision 13.117).

Run: python3 -I tests/python/test_speech.py (tests/speech-captions.test.mjs
runs it when python3 is installed). No faster-whisper needed: the helper
process is a stand-in.
"""

import importlib.util
import json
import os
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
NODES = os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes")
spec = importlib.util.spec_from_file_location("speech", os.path.join(NODES, "speech.py"))
speech = importlib.util.module_from_spec(spec)
spec.loader.exec_module(speech)


class FindPythonTest(unittest.TestCase):
    def test_the_installers_clipper_environment_first(self):
        root = tempfile.mkdtemp()
        models = os.path.join(root, "ComfyUI_windows_portable", "ComfyUI", "models")
        os.makedirs(models)
        self.assertIsNone(speech.find_python(models, {}, lambda name: False))
        py = os.path.join(root, "venvs", "clipper", "Scripts", "python.exe")
        os.makedirs(os.path.dirname(py))
        open(py, "w").close()
        self.assertEqual(speech.find_python(models, {}, lambda name: True), py)

    def test_an_override_then_this_python_with_faster_whisper(self):
        root = tempfile.mkdtemp()
        models = os.path.join(root, "a", "b", "models")
        override = os.path.join(root, "py")
        open(override, "w").close()
        self.assertEqual(speech.find_python(models, {"ARTIFIX_WHISPER_PYTHON": override}, lambda n: False), override)
        import sys

        self.assertEqual(speech.find_python(models, {}, lambda name: name == "faster_whisper"), sys.executable)


class TranscribeTest(unittest.TestCase):
    def test_runs_the_helper_with_large_v3_and_reads_its_words(self):
        seen = {}

        def run(argv, **kwargs):
            seen["argv"] = argv
            out = json.dumps({"language": "en", "duration": 2.5, "words": [{"start": 0.1, "end": 0.4, "word": "Hello"}, {"bad": 1}], "energy": [1]})
            return subprocess.CompletedProcess(argv, 0, "loading...\n" + out + "\n", "")

        result = speech.transcribe("/py", "/in/a.mp4", "en", run)
        self.assertEqual(seen["argv"], ["/py", speech.SCRIPT, "/in/a.mp4", "--model", "large-v3", "--device", "auto", "--language", "en"])
        self.assertEqual(result["words"], [{"start": 0.1, "end": 0.4, "word": "Hello"}])
        self.assertEqual(result["language"], "en")

    def test_failures_say_why(self):
        fail = lambda argv, **kw: subprocess.CompletedProcess(argv, 1, "", "x\nNo module named faster_whisper\n")  # noqa: E731
        with self.assertRaisesRegex(RuntimeError, "No module named faster_whisper"):
            speech.transcribe("/py", "/a.mp4", None, fail)
        junk = lambda argv, **kw: subprocess.CompletedProcess(argv, 0, "not json", "")  # noqa: E731
        with self.assertRaisesRegex(RuntimeError, "did not answer"):
            speech.transcribe("/py", "/a.mp4", None, junk)

    def test_the_node_pack_carries_the_clippers_helper(self):
        with open(os.path.join(NODES, "transcribe.py")) as a, open(os.path.join(HERE, "..", "..", "scripts", "clipper", "transcribe.py")) as b:
            self.assertEqual(a.read(), b.read())


if __name__ == "__main__":
    unittest.main()
