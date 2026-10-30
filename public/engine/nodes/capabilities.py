"""GET /artifix/capabilities (decision 13.116): what this engine can run
beyond its node list, so Artifix can say what is missing and how to fix it.
Read-only: whether FFmpeg, onnxruntime (and its GPU provider) and the
BiRefNet model are present, and a Python with faster-whisper (13.117). `capabilities` is pure for tests.
"""

import importlib.util


def capabilities(models_dir, find_ffmpeg, find_model, providers, find_python=lambda d: None):
    """The engine's extras. `providers()` lists onnxruntime's, or None."""
    available = providers()
    return {
        "version": 1,
        "ffmpeg": bool(find_ffmpeg()),
        "onnxruntime": available is not None,
        "onnxGpu": bool(available) and "CUDAExecutionProvider" in available,
        "birefnet": bool(find_model(models_dir)),
        "whisper": bool(find_python(models_dir)),
    }


def onnx_providers():
    if importlib.util.find_spec("onnxruntime") is None:
        return None
    try:
        import onnxruntime

        return list(onnxruntime.get_available_providers())
    except Exception:
        return None


def register_capabilities(prompt_server, folder_paths, web):
    from .film_render import find_ffmpeg
    from .remove_background import find_model
    from .speech import find_python

    @prompt_server.routes.get("/artifix/capabilities")
    async def artifix_capabilities(request):
        return web.json_response(
            capabilities(folder_paths.models_dir, find_ffmpeg, find_model, onnx_providers, find_python)
        )
