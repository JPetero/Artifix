# Artifix local tools installer

`ArtifixSetup.cmd` (double-click) runs `ArtifixSetup.ps1`, which reads
`manifest.json` and installs every part the local tools need into
`C:\ArtifixStudio` (or `-Root`): ComfyUI with its video and Artifix nodes,
FFmpeg, Python 3.12, the clipper environment and speech model, narration
voices, Ollama with the assistant model, all image/video/music models and
AI Toolkit for character training. About 147 GB (187 GB with `-WithH3`).

- It explains every tool and its size first and needs "I AGREE".
- Downloads resume and are checked by exact size; damaged files restart.
- `-CacheDir` reuses model files already on the PC (hard link or copy).
- It ends with a real check of every tool and writes `install-report.txt`;
  it only says READY when all checks pass. Re-running repairs what failed.

Package: `node scripts/build-installer.mjs` → `dist/ArtifixSetup.zip`
(the script, the manifest and `comfyui/artifix_nodes`). Decision 13.58.
