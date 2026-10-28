// Packages the Artifix installer (decision 13.58): the PowerShell script, its
// manifest and our ComfyUI node, as dist/ArtifixSetup.zip.
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"

const root = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1"
)
const stage = join(root, "dist", "ArtifixSetup")
rmSync(join(root, "dist"), { recursive: true, force: true })
mkdirSync(join(stage, "artifix_nodes"), { recursive: true })
for (const f of [
  "ArtifixSetup.ps1",
  "ArtifixSetup.cmd",
  "manifest.json",
  "README.md",
])
  cpSync(join(root, "installer", f), join(stage, f))
// Every file of our node (upscale, LoRA check, origin guard).
cpSync(join(root, "comfyui", "artifix_nodes"), join(stage, "artifix_nodes"), {
  recursive: true,
  filter: (source) => !source.includes("__pycache__"),
})
// The tested character LoRA template (13.68), copied into AI Toolkit's config.
cpSync(join(root, "installer", "templates"), join(stage, "templates"), {
  recursive: true,
})
// Windows bsdtar writes zips with -a (Git Bash's GNU tar would read C: as a host).
const tar =
  process.platform === "win32"
    ? join(process.env.SystemRoot ?? "C:\Windows", "System32", "tar.exe")
    : "tar"
execFileSync(tar, [
  "-a",
  "-c",
  "-f",
  join(root, "dist", "ArtifixSetup.zip"),
  "-C",
  join(root, "dist"),
  "ArtifixSetup",
])
console.log("dist/ArtifixSetup.zip")
