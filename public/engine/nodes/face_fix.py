"""Face repair (decision 13.91), our own nodes after the usual "detailer" idea.

Small faces get few pixels, so a full-image render leaves them soft or
slightly wrong. ArtifixFaceCrops finds faces with OpenCV's YuNet detector
(models/detection/face_detection_yunet_2023mar.onnx) and cuts a square
around each one, scaled to `crop_size`; the graph redraws that batch with the
image's own model at a low denoise; ArtifixFacePaste scales each redrawn
square back and blends it in with a soft edge. With no face found the crop
batch holds one placeholder and the paste returns the image unchanged.
"""

import json
import os

import cv2
import numpy as np
import torch

import comfy.utils
import folder_paths


def _detector_path(name):
    path = os.path.join(folder_paths.models_dir, "detection", name)
    if not os.path.isfile(path):
        raise FileNotFoundError(
            f"Face detector not found: models/detection/{name}. Download "
            "face_detection_yunet_2023mar.onnx from huggingface.co/opencv/face_detection_yunet."
        )
    return path


def find_faces(rgb, detector, min_face, max_face_ratio, max_faces):
    """Face boxes [x, y, w, h] by score, skipping tiny and already-large faces."""
    height, width = rgb.shape[:2]
    detector.setInputSize((width, height))
    _, faces = detector.detect(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
    boxes = []
    for face in [] if faces is None else sorted(faces, key=lambda f: -f[14]):
        x, y, w, h = (float(v) for v in face[:4])
        if max(w, h) < min_face or w > width * max_face_ratio:
            continue
        boxes.append([x, y, w, h])
        if len(boxes) >= max_faces:
            break
    return boxes


def square_around(box, width, height, padding):
    """A square crop (x0, y0, side) centred on the face, kept inside the image."""
    x, y, w, h = box
    side = int(min(width, height, max(w, h) * (1 + 2 * padding)))
    cx, cy = x + w / 2, y + h / 2
    x0 = int(min(max(0, cx - side / 2), width - side))
    y0 = int(min(max(0, cy - side / 2), height - side))
    return x0, y0, side


def feather_mask(side, edge=0.15):
    """1 in the middle, easing to 0 at the border over `edge` of the side."""
    ramp = max(1, int(side * edge))
    line = np.ones(side, dtype=np.float32)
    fade = (np.arange(ramp, dtype=np.float32) + 0.5) / ramp
    fade = fade * fade * (3 - 2 * fade)  # smoothstep
    line[:ramp] = fade
    line[-ramp:] = fade[::-1]
    return np.outer(line, line)


def _resize(tensor_bhwc, width, height):
    return comfy.utils.common_upscale(
        tensor_bhwc.movedim(-1, 1), width, height, "lanczos", "disabled"
    ).movedim(1, -1)


class ArtifixFaceCrops:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "detector": ("STRING", {"default": "face_detection_yunet_2023mar.onnx"}),
                "crop_size": ("INT", {"default": 1024, "min": 256, "max": 2048, "step": 64}),
                "padding": ("FLOAT", {"default": 0.6, "min": 0.1, "max": 2.0, "step": 0.05}),
                "min_face": ("INT", {"default": 24, "min": 8, "max": 512}),
                "max_face_ratio": ("FLOAT", {"default": 0.3, "min": 0.05, "max": 1.0, "step": 0.05}),
                "max_faces": ("INT", {"default": 6, "min": 1, "max": 16}),
            }
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("crops", "boxes")
    FUNCTION = "crop"
    CATEGORY = "artifix"

    def crop(self, image, detector, crop_size, padding, min_face, max_face_ratio, max_faces):
        frame = image[0, ..., :3]
        height, width = frame.shape[0], frame.shape[1]
        rgb = (frame.cpu().numpy() * 255).clip(0, 255).astype(np.uint8)
        yunet = cv2.FaceDetectorYN.create(_detector_path(detector), "", (width, height), 0.7, 0.3, 5000)
        squares = [
            square_around(box, width, height, padding)
            for box in find_faces(rgb, yunet, min_face, max_face_ratio, max_faces)
        ]
        if not squares:
            return (_resize(image[:1, ..., :3], crop_size, crop_size), "[]")
        crops = [
            _resize(image[:1, y0 : y0 + side, x0 : x0 + side, :3], crop_size, crop_size)
            for x0, y0, side in squares
        ]
        return (torch.cat(crops, dim=0), json.dumps(squares))


class ArtifixFacePaste:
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
        squares = json.loads(boxes or "[]")
        if not squares:
            return (image,)
        out = image[:1, ..., :3].clone()
        for index, (x0, y0, side) in enumerate(squares[: crops.shape[0]]):
            patch = _resize(crops[index : index + 1, ..., :3].to(out), side, side)
            mask = torch.from_numpy(feather_mask(side)).to(out)[None, ..., None]
            region = out[:, y0 : y0 + side, x0 : x0 + side, :]
            out[:, y0 : y0 + side, x0 : x0 + side, :] = region * (1 - mask) + patch * mask
        return (out.clamp(0, 1),)
