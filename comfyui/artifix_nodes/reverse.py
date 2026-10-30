"""Reverse and boomerang a clip on the Artifix engine (decision 13.123).

"reverse" plays the clip backwards, sound too. "boomerang" plays it forward
then backwards, so it lasts twice as long. FFmpeg's reverse/areverse hold
the clip in memory, so clips are capped at 60 seconds (film clips are
15 s at most). `commands` is pure.
"""

import os
import subprocess

try:
    from .remove_background import NAME, probe
except ImportError:  # loaded on its own (tests)
    from remove_background import NAME, probe

MODES = ("reverse", "boomerang")
MAX_SECONDS = 60


def command(ffmpeg, source, output, mode, has_audio):
    if mode not in MODES:
        raise ValueError("Unknown mode.")
    encode = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
    head = [ffmpeg, "-v", "error", "-y", "-nostdin", "-t", str(MAX_SECONDS), "-i", source]
    if mode == "reverse":
        audio = ["-af", "areverse", "-c:a", "aac", "-b:a", "192k"] if has_audio else ["-an"]
        return [*head, "-vf", "reverse", *audio, *encode, output]
    graph = "[0:v]split[f][b];[b]reverse[r];[f][r]concat=n=2:v=1:a=0[v]"
    maps = ["-map", "[v]"]
    if has_audio:
        graph += ";[0:a]asplit[fa][ba];[ba]areverse[ra];[fa][ra]concat=n=2:v=0:a=1[a]"
        maps += ["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]
    return [*head, "-filter_complex", graph, *maps, *encode, output]


def reverse(ffmpeg, source, output, mode):
    _, _, _, has_audio = probe(ffmpeg, source)
    done = subprocess.run(
        command(ffmpeg, source, output, mode, has_audio), capture_output=True, text=True, errors="replace"
    )
    if done.returncode != 0:
        lines = done.stderr.strip().splitlines()
        raise RuntimeError(f"The clip could not be reversed: {lines[-1] if lines else 'FFmpeg failed'}")


class ArtifixReverse:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"video": ("STRING", {"default": ""}), "mode": (list(MODES),)}}

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "artifix"

    def run(self, video, mode):
        import uuid

        import folder_paths

        from .film_render import find_ffmpeg

        if not isinstance(video, str) or not NAME.match(video) or ".." in video:
            raise ValueError("The clip's name is invalid.")
        input_dir = os.path.realpath(os.path.join(folder_paths.get_input_directory(), "artifix"))
        source = os.path.realpath(os.path.join(input_dir, video))
        if os.path.dirname(source) != input_dir or not os.path.isfile(source):
            raise ValueError("The clip was not uploaded.")
        ffmpeg = find_ffmpeg()
        if not ffmpeg:
            raise RuntimeError("FFmpeg was not found. Run the latest Artifix installer.")
        out_dir = os.path.join(folder_paths.get_output_directory(), "artifix")
        os.makedirs(out_dir, exist_ok=True)
        name = f"{mode}-{uuid.uuid4().hex[:12]}.mp4"
        reverse(ffmpeg, source, os.path.join(out_dir, name), mode)
        return {"ui": {"gifs": [{"filename": name, "subfolder": "artifix", "type": "output", "format": "video/h264-mp4"}]}}
