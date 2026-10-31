"""Face pass for video (decision 13.140), the video form of face_fix.py.

At 480p a face in a medium shot is about 130 px tall and each eye about
13 px wide: Wan draws the eyes as soft blobs with doubled lids, a little
differently every frame, and any upscale then sharpens those guesses into
layered irises that shimmer. ArtifixVideoFaceCrops follows the main face
through the clip (YuNet on every frame, the face nearest the last one) and
cuts one fixed-size square per frame around it, its centre smoothed over
time so the crop does not jitter, scaled to `crop_size`. The graph redraws
that crop clip with the video model at a low denoise, all frames at once so
the eyes stay the same from frame to frame, starting from the same square
of the sharp start image. ArtifixVideoFacePaste scales each redrawn square
back into the finished (upscaled, smoothed) frames with a soft edge; it
follows the boxes by position in the clip, so it pastes into a clip with
more frames (frame smoothing) as well. No face found: one placeholder crop,
and the paste returns the frames unchanged.
"""

import json

import cv2
import numpy as np
import torch

from .face_fix import _detector_path, _resize, feather_mask


def main_face_track(frames_rgb, detector, min_face, max_face_ratio):
    """The main face's box [x, y, w, h] per frame (None where it is not found)."""
    track, last = [], None
    for rgb in frames_rgb:
        height, width = rgb.shape[:2]
        detector.setInputSize((width, height))
        _, faces = detector.detect(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
        boxes = [
            [float(v) for v in face[:4]]
            for face in ([] if faces is None else faces)
            if min_face <= max(face[2], face[3]) and face[2] <= width * max_face_ratio
        ]
        if not boxes:
            track.append(None)
            continue
        if last is None:  # the biggest face starts the track
            box = max(boxes, key=lambda b: b[2] * b[3])
        else:  # then the face nearest the last one
            box = min(boxes, key=lambda b: (b[0] + b[2] / 2 - last[0]) ** 2 + (b[1] + b[3] / 2 - last[1]) ** 2)
        last = (box[0] + box[2] / 2, box[1] + box[3] / 2)
        track.append(box)
    return track


def track_squares(track, width, height, padding, window=9):
    """One square side for the clip and a smoothed square per frame: [x0, y0, side]."""
    found = [i for i, box in enumerate(track) if box is not None]
    if len(found) < max(1, len(track) // 2):
        return []
    side = int(min(width, height, max(max(track[i][2], track[i][3]) for i in found) * (1 + 2 * padding)))
    side -= side % 2
    index = np.arange(len(track))
    cx = np.interp(index, found, [track[i][0] + track[i][2] / 2 for i in found])
    cy = np.interp(index, found, [track[i][1] + track[i][3] / 2 for i in found])
    if len(track) >= window:  # a moving average, edges padded with the end values
        kernel = np.ones(window) / window
        pad = window // 2
        cx = np.convolve(np.pad(cx, pad, mode="edge"), kernel, mode="valid")
        cy = np.convolve(np.pad(cy, pad, mode="edge"), kernel, mode="valid")
    squares = []
    for x, y in zip(cx, cy):
        x0 = int(round(min(max(0, x - side / 2), width - side)))
        y0 = int(round(min(max(0, y - side / 2), height - side)))
        squares.append([x0, y0, side])
    return squares


class ArtifixVideoFaceCrops:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "detector": ("STRING", {"default": "face_detection_yunet_2023mar.onnx"}),
                "crop_size": ("INT", {"default": 512, "min": 256, "max": 1024, "step": 16}),
                "padding": ("FLOAT", {"default": 0.5, "min": 0.1, "max": 2.0, "step": 0.05}),
                "min_face": ("INT", {"default": 16, "min": 8, "max": 512}),
                "max_face_ratio": ("FLOAT", {"default": 0.5, "min": 0.05, "max": 1.0, "step": 0.05}),
            },
            "optional": {"start_image": ("IMAGE",)},
        }

    RETURN_TYPES = ("IMAGE", "IMAGE", "STRING")
    RETURN_NAMES = ("crops", "start", "boxes")
    FUNCTION = "crop"
    CATEGORY = "artifix"

    def crop(self, image, detector, crop_size, padding, min_face, max_face_ratio, start_image=None):
        frames = image[..., :3]
        count, height, width = frames.shape[0], frames.shape[1], frames.shape[2]
        rgb = (frames.cpu().numpy() * 255).clip(0, 255).astype(np.uint8)
        yunet = cv2.FaceDetectorYN.create(_detector_path(detector), "", (width, height), 0.6, 0.3, 5000)
        squares = track_squares(main_face_track(rgb, yunet, min_face, max_face_ratio), width, height, padding)
        if not squares:
            first = _resize(frames[:1], crop_size, crop_size)
            return (first, first, json.dumps({"width": width, "height": height, "squares": []}))
        crops = torch.cat(
            [
                _resize(frames[i : i + 1, y0 : y0 + side, x0 : x0 + side], crop_size, crop_size)
                for i, (x0, y0, side) in enumerate(squares)
            ],
            dim=0,
        )
        x0, y0, side = squares[0]
        if start_image is not None:  # the sharp start frame, at the clip's size
            still = _resize(start_image[:1, ..., :3].to(frames), width, height)
            start = _resize(still[:, y0 : y0 + side, x0 : x0 + side], crop_size, crop_size)
        else:
            start = crops[:1]
        boxes = {"width": width, "height": height, "squares": squares, "frames": count}
        return (crops, start, json.dumps(boxes))


class ArtifixVideoFacePaste:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "crops": ("IMAGE",),
                "boxes": ("STRING", {"forceInput": True}),
            }
        }

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "paste"
    CATEGORY = "artifix"

    def paste(self, image, crops, boxes):
        info = json.loads(boxes or "{}")
        squares = info.get("squares") or []
        if not squares:
            return (image,)
        count, height, width = image.shape[0], image.shape[1], image.shape[2]
        scale = width / float(info["width"])
        mask = None
        out = image[..., :3].clone()
        for i in range(count):
            # Position in the clip: frame smoothing adds frames between the boxes'.
            t = i / max(1, count - 1)
            s = t * (len(squares) - 1)
            a, b = squares[int(np.floor(s))], squares[int(np.ceil(s))]
            f = s - np.floor(s)
            x0 = int(round((a[0] + (b[0] - a[0]) * f) * scale))
            y0 = int(round((a[1] + (b[1] - a[1]) * f) * scale))
            side = min(int(round(a[2] * scale)), width, height)
            x0, y0 = min(max(0, x0), width - side), min(max(0, y0), height - side)
            c = int(round(t * (crops.shape[0] - 1)))
            patch = _resize(crops[c : c + 1, ..., :3].to(out), side, side)
            if mask is None or mask.shape[1] != side:
                mask = torch.from_numpy(feather_mask(side, 0.2)).to(out)[None, ..., None]
            region = out[i : i + 1, y0 : y0 + side, x0 : x0 + side, :]
            out[i : i + 1, y0 : y0 + side, x0 : x0 + side, :] = region * (1 - mask) + patch * mask
        return (out.clamp(0, 1),)
