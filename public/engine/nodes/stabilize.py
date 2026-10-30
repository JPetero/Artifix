"""Stabilise a shaky clip on the Artifix engine (decision 13.120).

FFmpeg's vid.stab in two passes when this FFmpeg has it: vidstabdetect
measures the shake, vidstabtransform smooths the camera path over about
two-thirds of a second and zooms just enough to hide the moving edges.
Without vid.stab, FFmpeg's built-in deshake does one pass. The clip keeps
its resolution, frame rate and sound.

The passes run in a temporary folder with a plain relative file name, so
no Windows path has to be escaped inside a filter. `commands` is pure.
"""

import os
import subprocess
import tempfile

try:
    from .remove_background import NAME, probe
except ImportError:  # loaded on its own (tests)
    from remove_background import NAME, probe

SMOOTHING = 20
TRANSFORMS = "shake.trf"


def has_vidstab(ffmpeg):
    filters = subprocess.run(
        [ffmpeg, "-hide_banner", "-filters"], capture_output=True, text=True, errors="replace"
    ).stdout
    return "vidstabdetect" in filters and "vidstabtransform" in filters


def commands(ffmpeg, source, output, vidstab, has_audio):
    """The FFmpeg runs, in order, from inside the work folder."""
    audio = ["-map", "0:v:0", "-map", "0:a:0", "-c:a", "aac", "-b:a", "192k"] if has_audio else ["-an"]
    encode = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
    if vidstab:
        return [
            [ffmpeg, "-v", "error", "-y", "-nostdin", "-i", source,
             "-vf", f"vidstabdetect=shakiness=6:accuracy=12:result={TRANSFORMS}", "-f", "null", "-"],
            [ffmpeg, "-v", "error", "-y", "-nostdin", "-i", source,
             "-vf", f"vidstabtransform=input={TRANSFORMS}:smoothing={SMOOTHING}:optzoom=1:interpol=bicubic,unsharp=5:5:0.6:3:3:0.3",
             *audio, *encode, output],
        ]
    return [
        [ffmpeg, "-v", "error", "-y", "-nostdin", "-i", source,
         "-vf", "deshake=rx=32:ry=32:edge=mirror", *audio, *encode, output],
    ]


def stabilize(ffmpeg, source, output):
    """Runs the passes; answers which method was used."""
    _, _, _, has_audio = probe(ffmpeg, source)
    vidstab = has_vidstab(ffmpeg)
    source, output = os.path.abspath(source), os.path.abspath(output)
    with tempfile.TemporaryDirectory() as work:
        for argv in commands(ffmpeg, source, output, vidstab, has_audio):
            done = subprocess.run(argv, cwd=work, capture_output=True, text=True, errors="replace")
            if done.returncode != 0:
                lines = done.stderr.strip().splitlines()
                raise RuntimeError(f"The clip could not be stabilised: {lines[-1] if lines else 'FFmpeg failed'}")
    return "vidstab" if vidstab else "deshake"


class ArtifixStabilize:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"video": ("STRING", {"default": ""})}}

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "artifix"

    def run(self, video):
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
        name = f"steady-{uuid.uuid4().hex[:12]}.mp4"
        stabilize(ffmpeg, source, os.path.join(out_dir, name))
        return {"ui": {"gifs": [{"filename": name, "subfolder": "artifix", "type": "output", "format": "video/h264-mp4"}]}}
