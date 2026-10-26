"""A stand-in for AI Toolkit's run.py (tests/local-gpu-training.test.mjs).

Reads the config the trainer wrote, prints a tqdm-style step counter like
AI Toolkit, saves checkpoints named like AI Toolkit's, and exits. mode.txt
next to it picks the behaviour: ok (default), slow, oom.
"""

import os
import re
import sys
import time

here = os.path.dirname(os.path.abspath(__file__))
cfg = open(sys.argv[1]).read()
name = re.search(r'^config:\s*\n(?:.*\n)*?  name: "([^"]+)"', cfg, re.M).group(1)
steps = int(re.search(r"^\s+steps:\s*(\d+)", cfg, re.M).group(1))
folder = re.search(r'training_folder:\s*"?([^"\n]+)"?', cfg).group(1)
mode = "ok"
if os.path.exists(os.path.join(here, "mode.txt")):
    mode = open(os.path.join(here, "mode.txt")).read().strip()

out = os.path.join(here, folder, name)
os.makedirs(out, exist_ok=True)
print(f"Loading model for {name}", flush=True)
if mode == "oom":
    print("torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 2.00 GiB", flush=True)
    sys.exit(1)
for done in (250, 500):
    print(f"{name}:  {done * 100 // steps}%|##   | {done}/{steps} [00:01<00:09,  1.00it/s, lr: 1.0e-04 loss: 4.1e-01]", flush=True)
    open(os.path.join(out, f"{name}_{done:09d}.safetensors"), "wb").write(b"\0" * 16)
if mode == "slow":
    for _ in range(300):
        time.sleep(0.1)
open(os.path.join(out, f"{name}.safetensors"), "wb").write(b"\0" * 32)
print(f"{name}: 100%|#####| {steps}/{steps} [00:02<00:00,  1.00it/s]", flush=True)
print("Done", flush=True)
