// Copies Artifix's ComfyUI nodes to public/engine/nodes (decision 13.108),
// where the rented-GPU script (public/engine/artifix-engine.sh) downloads
// them. tests/cloud-engine.test.mjs fails when the copies drift.
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs"

const from = new URL("../comfyui/artifix_nodes/", import.meta.url)
const to = new URL("../public/engine/nodes/", import.meta.url)
rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
const files = readdirSync(from).filter((name) => name.endsWith(".py")).sort()
for (const name of files) copyFileSync(new URL(name, from), new URL(name, to))
console.log(`[engine] ${files.length} node files: ${files.join(" ")}`)
