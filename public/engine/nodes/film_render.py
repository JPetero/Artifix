"""Full-quality film export on the Artifix engine (decision 13.106).

The browser sends a film as a structured description (never FFmpeg
arguments): clips with their trims and transitions, caption images, voice
lines, music and the colour grade, all placed in film time by Artifix's
timeline code. This module checks it, builds one FFmpeg command and runs it:
exact frames, the same transitions as the preview (xfade), loudness
normalised to -14 LUFS for social platforms, H.264 with NVENC when the GPU
has it, a proper MP4 with its index at the front.

Every file must be a plain name inside ComfyUI's input/artifix folder, where
/upload/image puts the browser's uploads. `build_command` is pure (no
ComfyUI imports) so it is tested on its own.
"""

import json
import math
import os
import re
import shutil
import subprocess
import tempfile

SPEC_VERSION = 1
MAX_CLIPS = 40
# Overlays go to FFmpeg as one image sequence (13.132), so many are cheap.
MAX_OVERLAYS = 5000
MAX_VOICES = 40
MAX_SIDE = 3840
MAX_SECONDS = 15 * 60
NAME = re.compile(r"^[\w][\w.\-]{0,120}$")

# Artifix transition → xfade transition (cuts and dips use concat + fade).
XFADE = {"fade": "fade", "slide": "slideleft", "zoom": "zoomin", "whip": "smoothleft"}
MOTIONS = {"zoom-in", "zoom-out", "pan-left", "pan-right", "hold"}


class SpecError(ValueError):
    pass


def _num(value, low, high, name):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise SpecError(f"{name} is not a number.")
    if value < low or value > high:
        raise SpecError(f"{name} is out of range.")
    return float(value)


def _file(value, resolve):
    if not isinstance(value, str) or not NAME.match(value) or ".." in value:
        raise SpecError("A file name is invalid.")
    path = resolve(value)
    if not path or not os.path.isfile(path):
        raise SpecError(f"{value} was not uploaded.")
    return path


def parse_spec(raw, resolve):
    """The checked film: every number in range, every file inside the input folder."""
    try:
        spec = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError as error:
        raise SpecError("The film description is not JSON.") from error
    if not isinstance(spec, dict) or spec.get("version") != SPEC_VERSION:
        raise SpecError("This film needs a newer Artifix engine. Update it with the latest installer.")
    width = int(_num(spec.get("width"), 64, MAX_SIDE, "width")) // 2 * 2
    height = int(_num(spec.get("height"), 64, MAX_SIDE, "height")) // 2 * 2
    fps = int(_num(spec.get("fps", 30), 10, 60, "fps"))
    total = _num(spec.get("total"), 0.1, MAX_SECONDS, "total")
    clips = spec.get("clips")
    if not isinstance(clips, list) or not 1 <= len(clips) <= MAX_CLIPS:
        raise SpecError("A film needs 1 to 40 clips.")
    out = {"width": width, "height": height, "fps": fps, "total": total, "clips": []}
    for clip in clips:
        if not isinstance(clip, dict):
            raise SpecError("A clip is invalid.")
        kind = clip.get("kind")
        if kind not in ("video", "image"):
            raise SpecError("A clip is invalid.")
        transition = clip.get("out", "cut")
        if transition not in ("cut", "black", *XFADE):
            raise SpecError("A transition is invalid.")
        motion = clip.get("motion")
        if motion is not None and motion not in MOTIONS:
            raise SpecError("A still motion is invalid.")
        length = _num(clip.get("length"), 0.1, MAX_SECONDS, "length")
        out["clips"].append(
            {
                "path": _file(clip.get("file"), resolve),
                "kind": kind,
                "start": _num(clip.get("start"), 0, MAX_SECONDS, "start"),
                "from": _num(clip.get("from", 0), 0, MAX_SECONDS, "from"),
                "length": length,
                "out": transition,
                "overlap": _num(clip.get("overlap", 0), 0, length / 2 + 0.001, "overlap"),
                "dip_in": _num(clip.get("dip_in", 0), 0, length, "dip_in"),
                "dip_out": _num(clip.get("dip_out", 0), 0, length, "dip_out"),
                "motion": motion,
                "zoom": _num(clip.get("zoom", 0.15), 0, 1, "zoom"),
                # Clip speed (13.119): video seconds per film second.
                "speed": _num(clip.get("speed", 1), 0.5, 2, "speed") if kind == "video" else 1.0,
                # The clip's own sound level (13.122); 0 leaves it out.
                "volume": _num(clip.get("volume", 1), 0, 2, "volume"),
            }
        )
    overlays = spec.get("overlays", [])
    voices = spec.get("voices", [])
    if not isinstance(overlays, list) or len(overlays) > MAX_OVERLAYS:
        raise SpecError("Too many captions.")
    if not isinstance(voices, list) or len(voices) > MAX_VOICES:
        raise SpecError("Too many voice lines.")
    out["overlays"] = [
        {
            "path": _file(o.get("file"), resolve),
            "start": _num(o.get("start"), 0, MAX_SECONDS, "start"),
            "end": _num(o.get("end"), 0, MAX_SECONDS, "end"),
        }
        for o in overlays
        if isinstance(o, dict)
    ]
    out["voices"] = [
        {"path": _file(v.get("file"), resolve), "at": _num(v.get("at"), 0, MAX_SECONDS, "at")}
        for v in voices
        if isinstance(v, dict)
    ]
    music = spec.get("music")
    out["music"] = (
        {
            "path": _file(music.get("file"), resolve),
            "volume": _num(music.get("volume", 0.35), 0, 1, "volume"),
            "duck": bool(music.get("duck", True)),
            # Fades at the film's start and end (13.138).
            "fade_in": _num(music.get("fade_in", 0), 0, 5, "fade_in"),
            "fade_out": _num(music.get("fade_out", 0), 0, 5, "fade_out"),
        }
        if isinstance(music, dict)
        else None
    )
    out["pips"] = _parse_pips(spec.get("pips", []), resolve, width, height, total)
    grade = spec.get("grade")
    out["grade"] = (
        {
            "brightness": _num(grade.get("brightness", 1), 0.5, 1.5, "brightness"),
            "contrast": _num(grade.get("contrast", 1), 0.5, 1.5, "contrast"),
            "saturation": _num(grade.get("saturation", 1), 0, 2, "saturation"),
            "warmth": _num(grade.get("warmth", 0), -1, 1, "warmth"),
        }
        if isinstance(grade, dict)
        else None
    )
    return out


MAX_PIPS = 10


def _parse_pips(pips, resolve, width, height, total):
    """Picture-in-picture items (13.134): boxes in pixels inside the frame."""
    if not isinstance(pips, list) or len(pips) > MAX_PIPS:
        raise SpecError("Too many picture-in-picture items.")
    out = []
    for pip in pips:
        if not isinstance(pip, dict) or pip.get("kind") not in ("video", "image"):
            raise SpecError("A picture-in-picture item is invalid.")
        w = int(_num(pip.get("width"), 2, width, "width")) // 2 * 2
        h = int(_num(pip.get("height"), 2, height, "height")) // 2 * 2
        out.append(
            {
                "path": _file(pip.get("file"), resolve),
                "kind": pip["kind"],
                "start": _num(pip.get("start"), 0, total, "start"),
                "end": _num(pip.get("end"), 0, total, "end"),
                "x": int(_num(pip.get("x"), 0, width - w, "x")),
                "y": int(_num(pip.get("y"), 0, height - h, "y")),
                "width": w,
                "height": h,
                "circle": pip.get("circle") is True,
                "sound": pip.get("sound") is True and pip["kind"] == "video",
            }
        )
    return [p for p in out if p["end"] > p["start"]]


def _music_fades(music, total):
    """afade filters for the music's fade in and out (13.138)."""
    fades = ""
    if music.get("fade_in", 0) > 0:
        fades += f",afade=t=in:st=0:d={_t(min(music['fade_in'], total))}"
    if music.get("fade_out", 0) > 0:
        length = min(music["fade_out"], total)
        fades += f",afade=t=out:st={_t(total - length)}:d={_t(length)}"
    return fades


def _t(value):
    return f"{value:.3f}"


def _still_filter(clip, width, height, fps):
    """A still with the preview's zoom or pan (13.95), as zoompan."""
    frames = max(1, round(clip["length"] * fps))
    zoom = clip["zoom"]
    p = f"(on/{max(1, frames - 1)})"
    motion = clip["motion"]
    if motion == "zoom-in":
        z = f"1+{zoom}*{p}"
    elif motion == "zoom-out":
        z = f"1+{zoom}*(1-{p})"
    elif motion == "hold":  # a freeze frame (13.125)
        z = "1"
    else:
        z = f"{1 + zoom}"
    margin = zoom / 2 / (1 + zoom)
    shift = {"pan-left": margin, "pan-right": -margin}.get(motion, 0)
    x = f"(iw-iw/zoom)/2-({shift}*(1-2*{p}))*iw/zoom" if shift else "(iw-iw/zoom)/2"
    # Contain in the frame first, at twice the size so zooming stays sharp.
    return (
        f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=decrease,"
        f"pad={width * 2}:{height * 2}:(ow-iw)/2:(oh-ih)/2:black,"
        f"zoompan=z='{z}':x='{x}':y='(ih-ih/zoom)/2':d={frames}:s={width}x{height}:fps={fps}"
    )


def _grade_filter(grade):
    if not grade:
        return ""
    parts = []
    b = grade["brightness"]
    if b != 1:
        parts.append(f"colorchannelmixer=rr={b:.3f}:gg={b:.3f}:bb={b:.3f}")
    if grade["contrast"] != 1 or grade["saturation"] != 1:
        parts.append(f"eq=contrast={grade['contrast']:.3f}:saturation={grade['saturation']:.3f}")
    w = grade["warmth"]
    if w:
        # The preview's orange/blue soft-light wash, as a midtone balance.
        s = 0.25 * w
        parts.append(f"colorbalance=rm={s:.3f}:gm={s * 0.2:.3f}:bm={-s:.3f}")
    return ",".join(parts)


def overlays_in_sequence(overlays):
    """True when the overlays never overlap, so one image sequence carries them."""
    ordered = sorted(overlays, key=lambda o: o["start"])
    return all(a["end"] <= b["start"] + 1e-6 for a, b in zip(ordered, ordered[1:]))


def overlay_list(overlays, total, blank):
    """
    An FFmpeg concat list (decision 13.132) of the overlay images over the
    whole film: each image for its stretch, `blank` (a transparent frame of
    the same size) in the gaps and after the last. One input instead of one
    per image keeps the command short on Windows too.
    """

    def quote(path):
        return path.replace("\\", "/").replace("'", "'\\''")

    def entry(path, seconds):
        return f"file '{quote(path)}'\nduration {seconds:.3f}\n"

    lines = ["ffconcat version 1.0\n"]
    at = 0.0
    for overlay in sorted(overlays, key=lambda o: o["start"]):
        start, end = max(at, overlay["start"]), min(total, overlay["end"])
        if end <= start:
            continue
        if start > at:
            lines.append(entry(blank, start - at))
        lines.append(entry(overlay["path"], end - start))
        at = end
    lines.append(entry(blank, max(0.04, total - at)))
    # The concat demuxer only honours the last duration when the file repeats.
    lines.append(f"file '{quote(blank)}'\n")
    return "".join(lines)


def build_command(film, ffmpeg, output, has_audio, encoder="libx264", overlay_sequence=None):
    """
    The FFmpeg argv for a parsed film. `has_audio(path)` says if a video has
    sound; `overlay_sequence` is a concat list file of the overlays, used
    instead of one input per overlay (13.132).
    """
    width, height, fps, total = film["width"], film["height"], film["fps"], film["total"]
    args = [ffmpeg, "-hide_banner", "-y", "-nostdin"]
    graph = []
    inputs = 0

    def add_input(*opts):
        nonlocal inputs
        args.extend(opts)
        inputs += 1
        return inputs - 1

    clip_audio = []
    for i, clip in enumerate(film["clips"]):
        if clip["kind"] == "video":
            speed = clip["speed"]
            # The clip reads length x speed seconds of its video (13.119).
            index = add_input("-ss", _t(clip["from"]), "-t", _t(clip["length"] * speed), "-i", clip["path"])
            retime = f"setpts=(PTS-STARTPTS)/{speed:.4f}," if speed != 1 else ""
            chain = (
                f"[{index}:v]{retime}scale={width}:{height}:force_original_aspect_ratio=decrease,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,fps={fps}"
            )
        else:
            index = add_input("-i", clip["path"])
            chain = f"[{index}:v]{_still_filter(clip, width, height, fps)}"
        chain += f",setsar=1,format=yuv420p,trim=duration={_t(clip['length'])},setpts=PTS-STARTPTS"
        if clip["dip_in"] > 0:
            chain += f",fade=t=in:st=0:d={_t(clip['dip_in'])}"
        if clip["dip_out"] > 0:
            chain += f",fade=t=out:st={_t(clip['length'] - clip['dip_out'])}:d={_t(clip['dip_out'])}"
        graph.append(f"{chain}[v{i}]")
        if clip["kind"] == "video" and clip["volume"] > 0 and has_audio(clip["path"]):
            fades = ""
            previous = film["clips"][i - 1] if i else None
            if previous and previous["overlap"] > 0:
                fades += f",afade=t=in:d={_t(previous['overlap'])}"
            if clip["overlap"] > 0:
                fades += f",afade=t=out:st={_t(clip['length'] - clip['overlap'])}:d={_t(clip['overlap'])}"
            delay = round(clip["start"] * 1000)
            tempo = f",atempo={speed:.4f}" if speed != 1 else ""
            level = f",volume={clip['volume']:.3f}" if clip["volume"] != 1 else ""
            graph.append(
                f"[{index}:a]aresample=48000,asetpts=PTS-STARTPTS{tempo}{level}{fades},adelay={delay}:all=1[ca{i}]"
            )
            clip_audio.append(f"[ca{i}]")

    # Join the clips in film time: xfade where they overlap, concat at cuts.
    current = "[v0]"
    for i in range(1, len(film["clips"])):
        before = film["clips"][i - 1]
        label = f"[j{i}]"
        if before["overlap"] > 0 and before["out"] in XFADE:
            graph.append(
                f"{current}[v{i}]xfade=transition={XFADE[before['out']]}:"
                f"duration={_t(before['overlap'])}:offset={_t(film['clips'][i]['start'])}{label}"
            )
        else:
            graph.append(f"{current}[v{i}]concat=n=2:v=1:a=0{label}")
        current = label

    grade = _grade_filter(film["grade"])
    if grade:
        graph.append(f"{current}{grade}[graded]")
        current = "[graded]"

    # Picture in picture (13.134): under the logo and captions.
    for k, pip in enumerate(film.get("pips", [])):
        span = pip["end"] - pip["start"]
        if pip["kind"] == "video":
            index = add_input("-t", _t(span), "-i", pip["path"])
        else:
            index = add_input("-loop", "1", "-t", _t(span), "-i", pip["path"])
        w, h = pip["width"], pip["height"]
        chain = (
            f"[{index}:v]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},"
            f"fps={fps},format=rgba"
        )
        if pip["circle"]:
            chain += (
                ",geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)'"
                ":a='if(lte(hypot(X-W/2,Y-H/2),W/2),255,0)'"
            )
        chain += f",setpts=PTS-STARTPTS+{pip['start']:.3f}/TB[pip{k}]"
        graph.append(chain)
        label = f"[pv{k}]"
        graph.append(
            f"{current}[pip{k}]overlay={pip['x']}:{pip['y']}:format=auto"
            f":enable='between(t,{_t(pip['start'])},{_t(pip['end'])})'{label}"
        )
        current = label
        if pip["sound"] and has_audio(pip["path"]):
            delay = round(pip["start"] * 1000)
            graph.append(
                f"[{index}:a]aresample=48000,asetpts=PTS-STARTPTS,atrim=duration={_t(span)},"
                f"adelay={delay}:all=1[pa{k}]"
            )
            clip_audio.append(f"[pa{k}]")

    if overlay_sequence:
        index = add_input("-f", "concat", "-safe", "0", "-i", overlay_sequence)
        graph.append(f"{current}[{index}:v]overlay=0:0:format=auto[overlaid]")
        current = "[overlaid]"
    for k, overlay in enumerate([] if overlay_sequence else film["overlays"]):
        index = add_input("-loop", "1", "-t", _t(total), "-i", overlay["path"])
        label = f"[o{k}]"
        graph.append(
            f"{current}[{index}:v]overlay=0:0:enable='between(t,{_t(overlay['start'])},{_t(overlay['end'])})'{label}"
        )
        current = label
    graph.append(f"{current}trim=duration={_t(total)},format=yuv420p[vout]")

    # Sound: clip audio and voices at their times, music under them (ducked
    # under the voices), then loudness normalised for social platforms.
    voices = []
    for k, voice in enumerate(film["voices"]):
        index = add_input("-i", voice["path"])
        delay = round(voice["at"] * 1000)
        graph.append(f"[{index}:a]aresample=48000,adelay={delay}:all=1[vo{k}]")
        voices.append(f"[vo{k}]")
    beds = list(clip_audio)
    if voices:
        if len(voices) > 1:
            graph.append(f"{''.join(voices)}amix=inputs={len(voices)}:normalize=0[voices]")
        else:
            graph.append(f"{voices[0]}anull[voices]")
    music = film["music"]
    if music:
        index = add_input("-stream_loop", "-1", "-i", music["path"])
        graph.append(
            f"[{index}:a]aresample=48000,atrim=duration={_t(total)},volume={music['volume']:.3f}"
            f"{_music_fades(music, total)}[bed]"
        )
        if voices and music["duck"]:
            graph.append("[voices]asplit=2[voice][key]")
            graph.append("[bed][key]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=400[music]")
        else:
            graph.append("[bed]anull[music]")
        beds.append("[music]")
    if voices:
        beds.append("[voice]" if music and music["duck"] else "[voices]")
    if beds:
        mix = f"{''.join(beds)}amix=inputs={len(beds)}:normalize=0" if len(beds) > 1 else f"{beds[0]}anull"
        graph.append(
            f"{mix},apad,atrim=duration={_t(total)},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]"
        )
    else:
        graph.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={_t(total)}[aout]")

    args += ["-filter_complex", ";".join(graph), "-map", "[vout]", "-map", "[aout]"]
    if encoder == "h264_nvenc":
        args += ["-c:v", "h264_nvenc", "-preset", "p6", "-rc", "vbr", "-cq", "19", "-b:v", "0"]
    else:
        args += ["-c:v", "libx264", "-preset", "medium", "-crf", "18"]
    args += [
        "-pix_fmt", "yuv420p", "-r", str(fps),
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart", "-t", _t(total), output,
    ]
    return args


def find_ffmpeg():
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def make_has_audio(ffmpeg):
    cache = {}

    def has_audio(path):
        if path not in cache:
            probe = subprocess.run(
                [ffmpeg, "-hide_banner", "-nostdin", "-i", path],
                capture_output=True,
                text=True,
                errors="replace",
            )
            cache[path] = "Audio:" in probe.stderr
        return cache[path]

    return has_audio


def render(film, ffmpeg, output, on_progress=None):
    """Runs the render, NVENC first when this FFmpeg has it, else libx264."""
    has_audio = make_has_audio(ffmpeg)
    encoders = subprocess.run(
        [ffmpeg, "-hide_banner", "-encoders"], capture_output=True, text=True, errors="replace"
    ).stdout
    tries = (["h264_nvenc"] if "h264_nvenc" in encoders else []) + ["libx264"]
    with tempfile.TemporaryDirectory() as work:
        sequence = None
        if film["overlays"] and overlays_in_sequence(film["overlays"]):
            from PIL import Image

            blank = os.path.join(work, "blank.png")
            Image.new("RGBA", (film["width"], film["height"]), (0, 0, 0, 0)).save(blank)
            sequence = os.path.join(work, "overlays.ffconcat")
            with open(sequence, "w", encoding="utf-8") as handle:
                handle.write(overlay_list(film["overlays"], film["total"], blank))
        return _render_with(film, ffmpeg, output, on_progress, has_audio, tries, sequence)


def _render_with(film, ffmpeg, output, on_progress, has_audio, tries, sequence):
    error = ""
    for encoder in tries:
        argv = build_command(film, ffmpeg, output, has_audio, encoder, sequence)
        argv[1:1] = ["-progress", "pipe:1", "-nostats", "-loglevel", "error"]
        # FFmpeg's messages go to a file, so a full pipe never stalls it.
        with tempfile.TemporaryFile("w+", errors="replace") as log, subprocess.Popen(
            argv, stdout=subprocess.PIPE, stderr=log, text=True, errors="replace"
        ) as process:
            for line in process.stdout:
                if on_progress and line.startswith("out_time_us="):
                    try:
                        on_progress(min(1.0, int(line.split("=", 1)[1]) / 1e6 / film["total"]))
                    except ValueError:
                        pass
            if process.wait() == 0:
                return encoder
            log.seek(0)
            lines = log.read().strip().splitlines()
            error = lines[-1] if lines else "FFmpeg failed."
    raise RuntimeError(f"The film could not be rendered: {error}")


class ArtifixRenderFilm:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"film": ("STRING", {"multiline": True, "default": ""})}}

    RETURN_TYPES = ()
    FUNCTION = "run"
    OUTPUT_NODE = True
    CATEGORY = "artifix"

    def run(self, film):
        import uuid

        import comfy.utils
        import folder_paths

        input_dir = os.path.realpath(os.path.join(folder_paths.get_input_directory(), "artifix"))

        def resolve(name):
            path = os.path.realpath(os.path.join(input_dir, name))
            return path if os.path.dirname(path) == input_dir else None

        parsed = parse_spec(film, resolve)
        ffmpeg = find_ffmpeg()
        if not ffmpeg:
            raise RuntimeError("FFmpeg was not found. Run the latest Artifix installer.")
        out_dir = os.path.join(folder_paths.get_output_directory(), "artifix")
        os.makedirs(out_dir, exist_ok=True)
        name = f"film-{uuid.uuid4().hex[:12]}.mp4"
        bar = comfy.utils.ProgressBar(1000)
        render(parsed, ffmpeg, os.path.join(out_dir, name), lambda p: bar.update_absolute(int(p * 1000)))
        return {"ui": {"gifs": [{"filename": name, "subfolder": "artifix", "type": "output", "format": "video/h264-mp4"}]}}
