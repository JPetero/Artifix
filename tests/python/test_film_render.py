"""Tests for comfyui/artifix_nodes/film_render.py (decision 13.106).

Run: python3 -I tests/python/test_film_render.py (tests/film-render.test.mjs
runs it when python3 is installed). Plain unittest, no ComfyUI. The render
test makes its own clips with FFmpeg and is skipped without it.
"""

import importlib.util
import json
import os
import shutil
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE = os.path.join(HERE, "..", "..", "comfyui", "artifix_nodes", "film_render.py")
spec = importlib.util.spec_from_file_location("film_render", MODULE)
film_render = importlib.util.module_from_spec(spec)
spec.loader.exec_module(film_render)

FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")


def film(**over):
    base = {
        "version": 1,
        "width": 720,
        "height": 1280,
        "fps": 30,
        "total": 5.5,
        "clips": [
            {"file": "a.mp4", "kind": "video", "start": 0, "from": 0, "length": 3, "out": "slide", "overlap": 0.5, "volume": 0.5},
            {"file": "b.mp4", "kind": "video", "start": 2.5, "from": 0.5, "length": 2, "out": "black", "dip_out": 0.25, "speed": 1.25},
            {"file": "s.png", "kind": "image", "start": 4.5, "length": 1, "motion": "zoom-in", "dip_in": 0.25},
        ],
        "overlays": [{"file": "cap.png", "start": 0.5, "end": 2}],
        "voices": [{"file": "n.wav", "at": 1}],
        "music": {"file": "m.wav", "volume": 0.35, "duck": True},
        "grade": {"brightness": 1.05, "contrast": 1.1, "saturation": 1.2, "warmth": 0.3},
    }
    base.update(over)
    return base


class Folder:
    def __init__(self, names):
        self.dir = tempfile.mkdtemp()
        for name in names:
            open(os.path.join(self.dir, name), "wb").close()

    def resolve(self, name):
        path = os.path.realpath(os.path.join(self.dir, name))
        return path if os.path.dirname(path) == os.path.realpath(self.dir) else None


NAMES = ["a.mp4", "b.mp4", "s.png", "cap.png", "n.wav", "m.wav"]


class ParseTest(unittest.TestCase):
    def setUp(self):
        self.folder = Folder(NAMES)

    def test_a_good_film_parses(self):
        parsed = film_render.parse_spec(json.dumps(film()), self.folder.resolve)
        self.assertEqual(len(parsed["clips"]), 3)
        self.assertEqual(parsed["clips"][2]["motion"], "zoom-in")
        self.assertTrue(parsed["music"]["duck"])

    def test_files_stay_inside_the_folder(self):
        for name in ["../etc/passwd", "/etc/passwd", "a/b.mp4", "missing.mp4", "", "..a.mp4"]:
            bad = film()
            bad["clips"][0]["file"] = name
            with self.assertRaises(film_render.SpecError, msg=name):
                film_render.parse_spec(bad, self.folder.resolve)

    def test_bad_values_are_refused(self):
        cases = [
            film(version=2),
            film(width=99999),
            film(total=float("nan")),
            film(clips=[]),
            film(clips=[{**film()["clips"][0], "out": "explode"}]),
            film(clips=[{**film()["clips"][0], "motion": "spin"}]),
            film(clips=[{**film()["clips"][0], "overlap": 2.9}]),
            film(clips=[{**film()["clips"][0], "speed": 8}]),
            film(clips=[{**film()["clips"][0], "volume": 3}]),
        ]
        for case in cases:
            with self.assertRaises(film_render.SpecError):
                film_render.parse_spec(case, self.folder.resolve)
        with self.assertRaises(film_render.SpecError):
            film_render.parse_spec("{not json", self.folder.resolve)

    def test_the_command_joins_and_mixes_in_film_time(self):
        parsed = film_render.parse_spec(film(), self.folder.resolve)
        argv = film_render.build_command(parsed, "ffmpeg", "out.mp4", lambda p: p.endswith("a.mp4"))
        graph = argv[argv.index("-filter_complex") + 1]
        self.assertIn("xfade=transition=slideleft:duration=0.500:offset=2.500", graph)
        # Clip b at 1.25x reads 2.5 s of its video into 2 s of film (13.119).
        self.assertIn("setpts=(PTS-STARTPTS)/1.2500", graph)
        b = argv.index(parsed["clips"][1]["path"])
        self.assertEqual(argv[b - 2], "2.500")
        self.assertIn("concat=n=2:v=1:a=0", graph)
        self.assertIn("zoompan=", graph)
        held = film_render.parse_spec(film(clips=[{**film()["clips"][2], "motion": "hold"}]), self.folder.resolve)
        hold_graph = film_render.build_command(held, "ffmpeg", "o.mp4", lambda p: False)
        self.assertIn("zoompan=z='1'", hold_graph[hold_graph.index("-filter_complex") + 1])
        self.assertIn("overlay=0:0:enable='between(t,0.500,2.000)'", graph)
        self.assertIn("adelay=1000:all=1", graph)
        self.assertIn("sidechaincompress", graph)
        faded = film_render.parse_spec(film(music={"file": "m.wav", "volume": 0.35, "duck": True, "fade_in": 1, "fade_out": 2}), self.folder.resolve)
        faded_graph = film_render.build_command(faded, "ffmpeg", "o.mp4", lambda p: False)
        faded_graph = faded_graph[faded_graph.index("-filter_complex") + 1]
        self.assertIn("afade=t=in:st=0:d=1.000", faded_graph)
        self.assertIn("afade=t=out:st=3.500:d=2.000", faded_graph)
        self.assertIn("loudnorm=I=-14", graph)
        self.assertIn("colorbalance", graph)
        # Clip a's own sound at half level (13.122).
        self.assertIn("volume=0.500", graph)
        muted = film_render.parse_spec(film(clips=[{**film()["clips"][0], "volume": 0}]), self.folder.resolve)
        quiet = film_render.build_command(muted, "ffmpeg", "out.mp4", lambda p: True)
        self.assertNotIn("[ca0]", quiet[quiet.index("-filter_complex") + 1])
        # Only the clip with sound feeds clip audio.
        self.assertIn("[ca0]", graph)
        self.assertNotIn("[ca1]", graph)
        self.assertEqual(argv[-1], "out.mp4")
        self.assertIn("+faststart", argv)


class OverlayListTest(unittest.TestCase):
    def test_a_concat_list_over_the_whole_film_with_blanks_in_the_gaps(self):
        listed = film_render.overlay_list(
            [{"path": "C:\\in\\b.png", "start": 2, "end": 3}, {"path": "/in/a'.png", "start": 0.5, "end": 1.5}], 4, "/w/blank.png"
        )
        self.assertEqual(
            listed,
            "ffconcat version 1.0\n"
            "file '/w/blank.png'\nduration 0.500\n"
            "file '/in/a'\\''.png'\nduration 1.000\n"
            "file '/w/blank.png'\nduration 0.500\n"
            "file 'C:/in/b.png'\nduration 1.000\n"
            "file '/w/blank.png'\nduration 1.000\n"
            "file '/w/blank.png'\n",
        )
        self.assertTrue(film_render.overlays_in_sequence([{"start": 0, "end": 1}, {"start": 1, "end": 2}]))
        self.assertFalse(film_render.overlays_in_sequence([{"start": 0, "end": 2}, {"start": 1, "end": 3}]))


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg not installed")
class OverlaySequenceRenderTest(unittest.TestCase):
    def test_overlays_show_only_in_their_stretch_and_hundreds_stay_one_input(self):
        folder = tempfile.mkdtemp()
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=160x120:r=24:d=3", "-pix_fmt", "yuv420p", os.path.join(folder, "a.mp4")], check=True)
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=160x120,format=rgba", "-frames:v", "1", os.path.join(folder, "w.png")], check=True)
        resolve = lambda name: os.path.join(folder, name) if os.path.isfile(os.path.join(folder, name)) else None  # noqa: E731
        # 300 tiny stretches of the white image between 1 s and 2 s.
        overlays = [{"file": "w.png", "start": round(1 + i / 300, 4), "end": round(1 + (i + 1) / 300, 4)} for i in range(300)]
        spec = film(total=3, width=160, height=120, clips=[{"file": "a.mp4", "kind": "video", "start": 0, "length": 3}],
                    overlays=overlays, voices=[], music=None, grade=None)
        parsed = film_render.parse_spec(spec, resolve)
        output = os.path.join(folder, "out.mp4")
        film_render.render(parsed, FFMPEG, output)

        def brightness(t):
            raw = subprocess.run([FFMPEG, "-v", "error", "-ss", str(t), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], capture_output=True, check=True).stdout
            return sum(raw) / len(raw)

        self.assertLess(brightness(0.5), 30)
        self.assertGreater(brightness(1.5), 220)
        self.assertLess(brightness(2.5), 30)
        argv = film_render.build_command(parsed, "ffmpeg", "o.mp4", lambda p: False, overlay_sequence="/w/list.ffconcat")
        self.assertLess(len(" ".join(argv)), 4000)


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg not installed")
class PipRenderTest(unittest.TestCase):
    def test_a_round_pip_shows_in_its_box_only_in_its_stretch(self):
        folder = tempfile.mkdtemp()
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=160x120:r=24:d=3", "-pix_fmt", "yuv420p", os.path.join(folder, "a.mp4")], check=True)
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=96x64:r=24:d=0.5", "-f", "lavfi", "-i", "sine=f=500:d=0.5",
                        "-shortest", "-pix_fmt", "yuv420p", os.path.join(folder, "p.mp4")], check=True)
        resolve = lambda name: os.path.join(folder, name) if os.path.isfile(os.path.join(folder, name)) else None  # noqa: E731
        pip = {"file": "p.mp4", "kind": "video", "start": 1, "end": 2, "x": 100, "y": 60, "width": 40, "height": 40, "circle": True, "sound": True}
        spec = film(total=3, width=160, height=120, clips=[{"file": "a.mp4", "kind": "video", "start": 0, "length": 3}],
                    overlays=[], voices=[], music=None, grade=None, pips=[pip])
        parsed = film_render.parse_spec(spec, resolve)
        output = os.path.join(folder, "out.mp4")
        film_render.render(parsed, FFMPEG, output)

        def pixel(t, x, y):
            raw = subprocess.run([FFMPEG, "-v", "error", "-ss", str(t), "-i", output, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], capture_output=True, check=True).stdout
            i = (y * 160 + x) * 3
            return raw[i], raw[i + 1], raw[i + 2]

        self.assertLess(pixel(0.5, 120, 80)[0], 40)  # before: black
        self.assertGreater(pixel(1.25, 120, 80)[0], 180)  # in the box: red
        self.assertGreater(pixel(1.8, 120, 80)[0], 180)  # the 0.5 s video holds its last frame
        self.assertLess(pixel(1.25, 101, 61)[0], 60)  # the circle's cut corner
        self.assertLess(pixel(1.25, 20, 20)[0], 40)  # outside the box
        self.assertLess(pixel(2.5, 120, 80)[0], 40)  # after: black
        info = subprocess.run([FFMPEG, "-hide_banner", "-i", output], capture_output=True, text=True).stderr
        self.assertIn("Audio:", info)

    def test_boxes_must_fit_the_frame(self):
        folder = Folder(["p.mp4"])
        bad = {"file": "p.mp4", "kind": "video", "start": 0, "end": 1, "x": 150, "y": 0, "width": 40, "height": 40}
        with self.assertRaises(film_render.SpecError):
            film_render.parse_spec(film(width=160, height=120, pips=[bad]), folder.resolve)


@unittest.skipUnless(FFMPEG and FFPROBE, "ffmpeg not installed")
class RenderTest(unittest.TestCase):
    def test_renders_an_mp4_of_the_film_length_with_sound(self):
        folder = tempfile.mkdtemp()

        def make(name, *args):
            subprocess.run([FFMPEG, "-v", "error", "-y", *args, os.path.join(folder, name)], check=True)

        make("a.mp4", "-f", "lavfi", "-i", "testsrc=s=704x1280:r=24:d=3", "-f", "lavfi", "-i", "sine=f=440:d=3", "-shortest", "-pix_fmt", "yuv420p")
        make("b.mp4", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=3", "-pix_fmt", "yuv420p")
        make("s.png", "-f", "lavfi", "-i", "color=c=blue:s=640x480", "-frames:v", "1")
        make("cap.png", "-f", "lavfi", "-i", "color=c=white@0.0:s=720x1280,format=rgba", "-frames:v", "1")
        make("n.wav", "-f", "lavfi", "-i", "sine=f=660:d=1")
        make("m.wav", "-f", "lavfi", "-i", "sine=f=220:d=2")

        def resolve(name):
            path = os.path.join(folder, name)
            return path if os.path.isfile(path) else None

        parsed = film_render.parse_spec(film(), resolve)
        output = os.path.join(folder, "film.mp4")
        progress = []
        encoder = film_render.render(parsed, FFMPEG, output, progress.append)
        self.assertIn(encoder, ("libx264", "h264_nvenc"))
        probe = subprocess.run(
            [FFPROBE, "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", output],
            capture_output=True, text=True, check=True,
        )
        info = json.loads(probe.stdout)
        kinds = sorted(s["codec_type"] for s in info["streams"])
        self.assertEqual(kinds, ["audio", "video"])
        video = next(s for s in info["streams"] if s["codec_type"] == "video")
        self.assertEqual((video["width"], video["height"]), (720, 1280))
        self.assertAlmostEqual(float(info["format"]["duration"]), 5.5, delta=0.15)
        self.assertTrue(progress and progress[-1] > 0.9)


if __name__ == "__main__":
    unittest.main()
