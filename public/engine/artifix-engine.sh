#!/usr/bin/env bash
# Artifix engine on a rented Linux GPU (decision 13.83): RunPod, Google Colab
# or any machine with an NVIDIA GPU and Python 3.10+. Installs ComfyUI and
# the open models the "Your PC" engine uses (decision 13.81), then starts
# ComfyUI so only the Artifix site may call it from the browser.
#
#   ARTIFIX_ORIGIN   the Artifix site (default https://artifix-studio.vercel.app)
#   ARTIFIX_MODELS   all | image | video (default all; image ~51 GB, video ~18 GB)
#   ARTIFIX_DIR      install folder (default /workspace/artifix, kept on RunPod volumes)
#   ARTIFIX_PORT     ComfyUI port (default 8188)
#
# Re-running skips what is already there. Model files come from the same
# URLs as installer/manifest.json (tests/cloud-engine.test.mjs checks it).
set -euo pipefail

ORIGIN="${ARTIFIX_ORIGIN:-https://artifix-studio.vercel.app}"
WHICH="${ARTIFIX_MODELS:-all}"
DIR="${ARTIFIX_DIR:-/workspace/artifix}"
PORT="${ARTIFIX_PORT:-8188}"
COMFY_TAG="v0.42.1"

case "$ORIGIN" in
  https://*) ;;
  *) echo "ARTIFIX_ORIGIN must be the https address of the Artifix site." >&2; exit 1 ;;
esac
case "$WHICH" in all|image|video) ;; *) echo "ARTIFIX_MODELS must be all, image or video." >&2; exit 1 ;; esac

mkdir -p "$DIR"
cd "$DIR"
if [ ! -d ComfyUI ]; then
  git clone --depth 1 --branch "$COMFY_TAG" https://github.com/comfyanonymous/ComfyUI.git
fi
cd ComfyUI
python3 -m pip install --quiet -r requirements.txt
if [ ! -d custom_nodes/ComfyUI-VideoHelperSuite ]; then
  git clone --depth 1 https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite.git custom_nodes/ComfyUI-VideoHelperSuite
  python3 -m pip install --quiet -r custom_nodes/ComfyUI-VideoHelperSuite/requirements.txt
fi

# Slow motion for film clips (decision 13.101): RIFE frame interpolation.
if [ ! -d custom_nodes/ComfyUI-Frame-Interpolation ]; then
  git clone --depth 1 https://github.com/Fannovel16/ComfyUI-Frame-Interpolation.git custom_nodes/ComfyUI-Frame-Interpolation
  python3 -m pip install --quiet -r custom_nodes/ComfyUI-Frame-Interpolation/requirements-no-cupy.txt || true
fi

# Artifix's own nodes (decision 13.108): the origin guard, so only the
# Artifix site may call this engine from a browser (13.83), 1080p upscale,
# face repair, the full-quality film render (FFmpeg through imageio-ffmpeg)
# background removal (BiRefNet on onnxruntime, 13.111) and captions from
# speech (faster-whisper, 13.117; its model downloads on first use).
NODES="__init__.py audio_clean.py capabilities.py face_fix.py film_render.py lora_info.py origin_guard.py reframe.py remove_background.py reverse.py speech.py stabilize.py transcribe.py video_face.py"
mkdir -p custom_nodes/artifix_nodes
for file in $NODES; do
  curl -fsSL "$ORIGIN/engine/nodes/$file" -o "custom_nodes/artifix_nodes/$file"
done
rm -rf custom_nodes/artifix_guard
python3 -m pip install --quiet imageio-ffmpeg opencv-python-headless onnxruntime-gpu faster-whisper

# group  destination  url
MODELS="
image models/diffusion_models/z_image_bf16.safetensors https://huggingface.co/Comfy-Org/z_image/resolve/main/split_files/diffusion_models/z_image_bf16.safetensors
image models/diffusion_models/z_image_int8_convrot.safetensors https://huggingface.co/Comfy-Org/Z-Image/resolve/main/split_files/diffusion_models/z_image_int8_convrot.safetensors
image models/text_encoders/qwen_3_4b.safetensors https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors
image models/vae/ae.safetensors https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors
image models/diffusion_models/qwen_image_edit_2511_fp8mixed.safetensors https://huggingface.co/Comfy-Org/Qwen-Image-Edit_ComfyUI/resolve/main/split_files/diffusion_models/qwen_image_edit_2511_fp8mixed.safetensors
image models/text_encoders/qwen_2.5_vl_7b_fp8_scaled.safetensors https://huggingface.co/Comfy-Org/HunyuanVideo_1.5_repackaged/resolve/main/split_files/text_encoders/qwen_2.5_vl_7b_fp8_scaled.safetensors
image models/vae/qwen_image_vae.safetensors https://huggingface.co/Comfy-Org/Qwen-Image_ComfyUI/resolve/main/split_files/vae/qwen_image_vae.safetensors
video models/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors
video models/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors
image models/birefnet/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx https://github.com/ZhengPeng7/BiRefNet/releases/download/v1/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx
video models/upscale_models/RealESRGAN_x4plus.pth https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth
video models/vae/wan2.2_vae.safetensors https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors
"
echo "$MODELS" | while read -r group dest url; do
  [ -z "$group" ] && continue
  if [ "$WHICH" != all ] && [ "$WHICH" != "$group" ]; then continue; fi
  if [ -s "$dest" ]; then echo "have $dest"; continue; fi
  mkdir -p "$(dirname "$dest")"
  echo "downloading $dest"
  curl -fL --retry 5 --retry-delay 5 -C - -o "$dest.part" "$url"
  mv "$dest.part" "$dest"
done

echo "Starting the Artifix engine on port $PORT for $ORIGIN"
exec python3 main.py --listen 0.0.0.0 --port "$PORT" --enable-cors-header "$ORIGIN"
