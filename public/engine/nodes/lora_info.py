"""Read-only LoRA inspection for Artifix (decision 13.65).

Reads only the safetensors header (8-byte length + JSON): tensor names,
shapes and the training metadata. The weights are never loaded, and the file
is opened read-only, so the LoRA library is never modified. No torch import:
this module is testable with plain Python.
"""

import json
import os
import struct

MAX_HEADER = 100 * 1024 * 1024


class LoraInfoError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def read_safetensors_header(path):
    with open(path, "rb") as handle:
        raw = handle.read(8)
        if len(raw) != 8:
            raise LoraInfoError("Not a safetensors file (too short).", 422)
        (length,) = struct.unpack("<Q", raw)
        if length <= 0 or length > MAX_HEADER:
            raise LoraInfoError("Not a safetensors file (bad header length).", 422)
        body = handle.read(length)
    if len(body) != length:
        raise LoraInfoError("Truncated safetensors header.", 422)
    try:
        header = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise LoraInfoError("Corrupt safetensors header.", 422)
    if not isinstance(header, dict):
        raise LoraInfoError("Corrupt safetensors header.", 422)
    return header


def lora_info(name, path):
    """The summary the Artifix app classifies: metadata and tensor shapes."""
    if not name.lower().endswith(".safetensors"):
        raise LoraInfoError("Only .safetensors LoRAs can be inspected.", 415)
    header = read_safetensors_header(path)
    metadata = header.get("__metadata__") or {}
    tensors = {
        key: value.get("shape")
        for key, value in header.items()
        if key != "__metadata__" and isinstance(value, dict)
    }
    stat = os.stat(path)
    return {
        "name": name,
        "size": stat.st_size,
        "mtime": int(stat.st_mtime),
        "metadata": {k: str(v)[:2000] for k, v in metadata.items()},
        "tensors": tensors,
    }


def register_routes(prompt_server, folder_paths, web):
    """GET /artifix/lora_info?name=<lora file as listed by LoraLoader>."""

    @prompt_server.routes.get("/artifix/lora_info")
    async def artifix_lora_info(request):
        name = request.rel_url.query.get("name", "")
        if not name or ".." in name.replace("\\", "/").split("/"):
            return web.json_response({"error": "Bad LoRA name."}, status=400)
        path = folder_paths.get_full_path("loras", name)
        if not path or not os.path.isfile(path):
            return web.json_response({"error": "LoRA not found."}, status=404)
        try:
            return web.json_response(lora_info(name, path))
        except LoraInfoError as error:
            return web.json_response({"error": str(error)}, status=error.status)
