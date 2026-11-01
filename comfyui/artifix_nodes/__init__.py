"""Artifix ComfyUI nodes (decision 13.52).

ArtifixUpscaleFrames: runs an upscale model (Real-ESRGAN x4) on one frame at a
time and scales each result straight down to the target long side (1920 for
1080p) with Lanczos. ComfyUI's own "Upscale Image (using Model)" holds every
4x frame at once (121 frames at 5120x2816 is about 21 GB of RAM); this keeps
only the finished 1080p frames. Same tiled_scale call as the built-in node,
but in half precision on CUDA and in one tile while it fits (decision
13.115): Real-ESRGAN at fp32 in two tiles took most of a best video's
finishing time on an 8 GB card.

GET /artifix/lora_info (decision 13.65, lora_info.py): reads a LoRA's
safetensors header (tensor shapes + training metadata) so Artifix can check
which model architecture it belongs to. Read-only; weights are never loaded.

Install: copy this folder into ComfyUI/custom_nodes/ and restart ComfyUI.
"""

import torch

import comfy.model_management as model_management
import comfy.utils


def _even(value):
    return max(2, int(round(value / 2.0)) * 2)


class ArtifixUpscaleFrames:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "upscale_model": ("UPSCALE_MODEL",),
                "image": ("IMAGE",),
                "long_side": ("INT", {"default": 1920, "min": 256, "max": 8192, "step": 2}),
            },
            # How much of the model's frame is kept over a plain bicubic
            # resize, frame by frame (13.145): ImageBlend on the whole clip
            # needed 6 GB more RAM than a 16 GB PC had for a 247-frame clip.
            "optional": {
                "strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05}),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "upscale"
    CATEGORY = "artifix"

    def upscale(self, upscale_model, image, long_side, strength=1.0):
        image = image[..., :3]
        frames, height, width = image.shape[0], image.shape[1], image.shape[2]
        ratio = long_side / float(max(width, height))
        out_w, out_h = _even(width * ratio), _even(height * ratio)

        device = upscale_model.patcher.load_device
        memory_required = (512 * 512 * 3) * image.element_size() * max(upscale_model.scale, 1.0) * 384.0
        model_management.load_models_gpu(
            [upscale_model.patcher], memory_required=memory_required, force_full_load=True
        )

        half = device.type == "cuda" and getattr(upscale_model, "supports_half", False)

        def run(tile_in):
            if not half:
                return upscale_model(tile_in.float())
            with torch.autocast("cuda", dtype=torch.float16):
                return upscale_model(tile_in.float()).float()

        pbar = comfy.utils.ProgressBar(frames)
        results = []
        tile = max(height, width)  # the whole frame while it fits; halved on out of memory
        for index in range(frames):
            in_img = image[index : index + 1].movedim(-1, -3).to(device)
            while True:
                try:
                    big = comfy.utils.tiled_scale(
                        in_img,
                        run,
                        tile_x=tile,
                        tile_y=tile,
                        overlap=32,
                        upscale_amount=upscale_model.scale,
                        output_device=model_management.intermediate_device(),
                    )
                    break
                except Exception as error:  # out of VRAM: smaller tiles, slower, same result
                    model_management.raise_non_oom(error)
                    tile //= 2
                    if tile < 128:
                        raise error
            big = torch.clamp(big, min=0, max=1.0)
            small = comfy.utils.common_upscale(big, out_w, out_h, "lanczos", "disabled")
            if strength < 1.0:
                plain = comfy.utils.common_upscale(in_img.float(), out_w, out_h, "bicubic", "disabled")
                small = small.to(plain) * strength + plain.clamp(0, 1) * (1.0 - strength)
            results.append(small.movedim(-3, -1).to(model_management.intermediate_dtype()).cpu())
            del big, in_img
            pbar.update(1)
        return (torch.cat(results, dim=0),)


NODE_CLASS_MAPPINGS = {"ArtifixUpscaleFrames": ArtifixUpscaleFrames}
NODE_DISPLAY_NAME_MAPPINGS = {"ArtifixUpscaleFrames": "Artifix: Upscale frames to long side"}

try:  # Face repair (decision 13.91) needs OpenCV; the other nodes do not.
    from .face_fix import ArtifixFaceCrops, ArtifixFacePaste

    NODE_CLASS_MAPPINGS.update(
        {"ArtifixFaceCrops": ArtifixFaceCrops, "ArtifixFacePaste": ArtifixFacePaste}
    )
    NODE_DISPLAY_NAME_MAPPINGS.update(
        {"ArtifixFaceCrops": "Artifix: Crop faces", "ArtifixFacePaste": "Artifix: Paste faces"}
    )
    # The face pass for video (13.140).
    from .video_face import ArtifixVideoFaceCrops, ArtifixVideoFacePaste

    NODE_CLASS_MAPPINGS.update(
        {"ArtifixVideoFaceCrops": ArtifixVideoFaceCrops, "ArtifixVideoFacePaste": ArtifixVideoFacePaste}
    )
    NODE_DISPLAY_NAME_MAPPINGS.update(
        {
            "ArtifixVideoFaceCrops": "Artifix: Crop the face through a video",
            "ArtifixVideoFacePaste": "Artifix: Paste the face back into a video",
        }
    )
except Exception as error:  # pragma: no cover - only without OpenCV
    print(f"[artifix] face repair nodes not loaded: {error}")

from .remove_background import (  # noqa: E402 - BiRefNet cutouts (13.111, 13.112)
    ArtifixRemoveBackground,
    ArtifixRemoveVideoBackground,
)

NODE_CLASS_MAPPINGS["ArtifixRemoveBackground"] = ArtifixRemoveBackground
NODE_DISPLAY_NAME_MAPPINGS["ArtifixRemoveBackground"] = "Artifix: Remove background (BiRefNet)"
NODE_CLASS_MAPPINGS["ArtifixRemoveVideoBackground"] = ArtifixRemoveVideoBackground
NODE_DISPLAY_NAME_MAPPINGS["ArtifixRemoveVideoBackground"] = "Artifix: Replace video background (BiRefNet)"

from .speech import ArtifixTranscribe  # noqa: E402 - captions from speech (13.117)

NODE_CLASS_MAPPINGS["ArtifixTranscribe"] = ArtifixTranscribe
NODE_DISPLAY_NAME_MAPPINGS["ArtifixTranscribe"] = "Artifix: Speech to text (faster-whisper)"

from .reframe import ArtifixReframe  # noqa: E402 - auto reframe (13.118)

NODE_CLASS_MAPPINGS["ArtifixReframe"] = ArtifixReframe
NODE_DISPLAY_NAME_MAPPINGS["ArtifixReframe"] = "Artifix: Reframe to a shape (follows the subject)"

from .stabilize import ArtifixStabilize  # noqa: E402 - steady shaky clips (13.120)

NODE_CLASS_MAPPINGS["ArtifixStabilize"] = ArtifixStabilize
NODE_DISPLAY_NAME_MAPPINGS["ArtifixStabilize"] = "Artifix: Stabilise a clip (FFmpeg)"

from .reverse import ArtifixReverse  # noqa: E402 - reverse and boomerang (13.123)

NODE_CLASS_MAPPINGS["ArtifixReverse"] = ArtifixReverse
NODE_DISPLAY_NAME_MAPPINGS["ArtifixReverse"] = "Artifix: Reverse or boomerang a clip (FFmpeg)"

from .film_render import ArtifixRenderFilm  # noqa: E402 - full-quality film export (13.106)

NODE_CLASS_MAPPINGS["ArtifixRenderFilm"] = ArtifixRenderFilm
NODE_DISPLAY_NAME_MAPPINGS["ArtifixRenderFilm"] = "Artifix: Render film (FFmpeg)"

try:  # The route needs ComfyUI's server; the nodes work without it.
    import folder_paths
    from aiohttp import web
    from server import PromptServer

    from .lora_info import register_routes

    register_routes(PromptServer.instance, folder_paths, web)

    from .capabilities import register_capabilities

    register_capabilities(PromptServer.instance, folder_paths, web)
except Exception as error:  # pragma: no cover - only outside a ComfyUI server
    print(f"[artifix] /artifix/lora_info not registered: {error}")

try:  # Only the allowed site may call the engine (decision 13.83).
    from .origin_guard import install_from_args

    install_from_args()
except Exception as error:  # pragma: no cover - only outside a ComfyUI server
    print(f"[artifix] origin guard not installed: {error}")

from .audio_clean import ArtifixCleanAudio  # noqa: E402 - H3's hiss (13.161)

NODE_CLASS_MAPPINGS["ArtifixCleanAudio"] = ArtifixCleanAudio
NODE_DISPLAY_NAME_MAPPINGS["ArtifixCleanAudio"] = "Artifix: Take the hiss out of sound (FFmpeg)"
