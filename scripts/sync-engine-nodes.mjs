// Copies Artifix's ComfyUI nodes to public/engine/nodes (decision 13.108),
// where the rented-GPU script (public/engine/artifix-engine.sh) downloads
// them, and keeps that script's NODES list and its Colab notebook copy in
// step. tests/cloud-engine.test.mjs fails when they drift.
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"

const from = new URL("../comfyui/artifix_nodes/", import.meta.url)
// The speech node runs the clipper's own helper (decision 13.117).
copyFileSync(
  new URL("../scripts/clipper/transcribe.py", import.meta.url),
  new URL("transcribe.py", from)
)
const to = new URL("../public/engine/nodes/", import.meta.url)
rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
const files = readdirSync(from).filter((name) => name.endsWith(".py")).sort()
for (const name of files) copyFileSync(new URL(name, from), new URL(name, to))

const scriptUrl = new URL("../public/engine/artifix-engine.sh", import.meta.url)
const script = readFileSync(scriptUrl, "utf8").replace(
  /^NODES="[^"]*"$/m,
  `NODES="${files.join(" ")}"`
)
writeFileSync(scriptUrl, script)

const notebookUrl = new URL("../public/engine/artifix-engine.ipynb", import.meta.url)
const notebook = JSON.parse(readFileSync(notebookUrl, "utf8"))
for (const cell of notebook.cells) {
  const source = cell.source.join("")
  if (cell.cell_type !== "code" || !source.startsWith("%%writefile /content/artifix-engine.sh")) continue
  const text = `${source.split("\n", 1)[0]}\n${script}`
  cell.source = text.split(/(?<=\n)/)
}
writeFileSync(notebookUrl, `${JSON.stringify(notebook, null, 1)}\n`)
console.log(`[engine] ${files.length} node files: ${files.join(" ")}`)
