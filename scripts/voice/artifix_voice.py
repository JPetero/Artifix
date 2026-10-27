"""Artifix voice engine (decision 13.70): Qwen3-TTS (Apache-2.0) on this PC.

design: a new voice from a written description (Qwen3-TTS VoiceDesign),
        speaking one sample line.
speak:  any line in a saved voice (Qwen3-TTS Base, cloning from the saved
        sample: the "voice design then clone" workflow from Qwen's README).

Prints one JSON line: {"ok": true, "seconds": ..., "sampleRate": ...} or
{"ok": false, "error": "..."}. Run with the voice environment's Python.
"""

import argparse
import json
import sys


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["design", "speak"])
    parser.add_argument("--model", required=True, help="local model folder")
    parser.add_argument("--text", required=True)
    parser.add_argument("--language", default="English")
    parser.add_argument("--instruct", default="")
    parser.add_argument("--ref-audio", default="")
    parser.add_argument("--ref-text", default="")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    try:
        import soundfile as sf
        import torch
        from qwen_tts import Qwen3TTSModel

        torch.manual_seed(args.seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(args.seed)
        model = Qwen3TTSModel.from_pretrained(
            args.model,
            device_map="cuda:0" if torch.cuda.is_available() else "cpu",
            dtype=torch.bfloat16 if torch.cuda.is_available() else torch.float32,
            # FlashAttention is not available on Windows; PyTorch's SDPA is.
            attn_implementation="sdpa",
        )
        if args.mode == "design":
            wavs, sr = model.generate_voice_design(
                text=args.text, language=args.language, instruct=args.instruct
            )
        else:
            wavs, sr = model.generate_voice_clone(
                text=args.text,
                language=args.language,
                ref_audio=args.ref_audio,
                ref_text=args.ref_text,
            )
        sf.write(args.out, wavs[0], sr)
        print(json.dumps({"ok": True, "seconds": len(wavs[0]) / sr, "sampleRate": sr}))
        return 0
    except Exception as error:  # reported to the studio as one line
        message = str(error).strip().splitlines()[-1] if str(error).strip() else type(error).__name__
        if "out of memory" in message.lower():
            message = "The GPU ran out of memory: let running ComfyUI jobs or a training finish, then try again."
        print(json.dumps({"ok": False, "error": message[:300]}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
