#!/usr/bin/env node
/**
 * ComfyUI restore points (decision 13.71): protect the engine from a bad
 * add-on, update or edit.
 *
 *   node scripts/engine/restore-points.mjs snapshot [label]   save the current engine
 *   node scripts/engine/restore-points.mjs list               list restore points
 *   node scripts/engine/restore-points.mjs check              is the running engine healthy?
 *   node scripts/engine/restore-points.mjs restore [id]       go back (default: the newest)
 *
 * A restore point holds ComfyUI's custom_nodes folder, the exact Python
 * packages of its embedded Python (pip freeze), and its settings. Model
 * files are never copied or touched. Restoring first saves the current
 * state as its own restore point, so a restore can be undone too. ComfyUI
 * must be stopped to restore. ARTIFIX_COMFY_DIR overrides the folder.
 */
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

export const KEEP = 12
/** Nodes the Artifix studio needs; "check" fails when one is missing. */
export const REQUIRED_NODES = [
  "UNETLoader",
  "CLIPLoader",
  "VAELoader",
  "KSampler",
  "KSamplerAdvanced",
  "LoraLoaderModelOnly",
  "WanImageToVideo",
  "TextEncodeQwenImageEditPlus",
  "VHS_VideoCombine",
  "ArtifixUpscaleFrames",
]

/** "name==version" lines → Map(lower-case name → version). */
export function parseFreeze(text) {
  const map = new Map()
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Za-z0-9_.-]+)==([^\s;]+)/)
    if (m) map.set(m[1].toLowerCase(), m[2])
  }
  return map
}

/** What to do to the current packages to match the restore point. */
export function packageChanges(current, target) {
  const install = []
  const remove = []
  for (const [name, version] of target)
    if (current.get(name) !== version) install.push(`${name}==${version}`)
  for (const name of current.keys()) if (!target.has(name)) remove.push(name)
  return { install: install.sort(), remove: remove.sort() }
}

export function snapshotId(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19)
}

const comfyRoot = () =>
  process.env.ARTIFIX_COMFY_DIR || "C:\\Users\\josia\\AI\\ComfyUI_windows_portable"

function paths(root = comfyRoot()) {
  return {
    root,
    python: join(root, "python_embeded", "python.exe"),
    comfy: join(root, "ComfyUI"),
    nodes: join(root, "ComfyUI", "custom_nodes"),
    settings: join(root, "ComfyUI", "user", "default"),
    store: join(root, "..", "engine-restore-points"),
  }
}

function freeze(python) {
  return execFileSync(python, ["-s", "-m", "pip", "freeze", "--all"], { encoding: "utf8" })
}

function list(store) {
  if (!existsSync(store)) return []
  return readdirSync(store)
    .filter((d) => existsSync(join(store, d, "restore-point.json")))
    .sort()
    .map((d) => ({ id: d, ...JSON.parse(readFileSync(join(store, d, "restore-point.json"), "utf8")) }))
}

export function snapshot(label = "manual", p = paths()) {
  const id = snapshotId()
  const dir = join(p.store, id)
  mkdirSync(dir, { recursive: true })
  cpSync(p.nodes, join(dir, "custom_nodes"), {
    recursive: true,
    filter: (src) => !/[\\/]__pycache__([\\/]|$)/.test(src),
  })
  if (existsSync(p.settings)) cpSync(p.settings, join(dir, "settings"), { recursive: true })
  writeFileSync(join(dir, "requirements.txt"), freeze(p.python))
  const version = existsSync(join(p.comfy, "comfyui_version.py"))
    ? (readFileSync(join(p.comfy, "comfyui_version.py"), "utf8").match(/"([^"]+)"/)?.[1] ?? "?")
    : "?"
  writeFileSync(
    join(dir, "restore-point.json"),
    JSON.stringify({ label, createdAt: new Date().toISOString(), comfyui: version, nodes: readdirSync(p.nodes) }, null, 2)
  )
  // Keep the newest KEEP restore points.
  const all = list(p.store)
  for (const old of all.slice(0, Math.max(0, all.length - KEEP))) rmSync(join(p.store, old.id), { recursive: true, force: true })
  return id
}

export async function check(url = "http://127.0.0.1:8188", p = paths()) {
  const problems = []
  try {
    const cuda = execFileSync(p.python, ["-s", "-c", "import torch; print(torch.cuda.is_available())"], { encoding: "utf8" }).trim()
    if (cuda !== "True") problems.push("PyTorch cannot see the GPU.")
  } catch {
    problems.push("ComfyUI's Python or PyTorch is broken.")
  }
  try {
    const info = await (await fetch(`${url}/object_info`, { signal: AbortSignal.timeout(30_000) })).json()
    for (const node of REQUIRED_NODES) if (!info[node]) problems.push(`Missing node: ${node}`)
  } catch {
    problems.push(`ComfyUI is not answering at ${url} (start it, then check again).`)
  }
  return problems
}

async function portBusy(url = "http://127.0.0.1:8188") {
  try {
    await fetch(`${url}/system_stats`, { signal: AbortSignal.timeout(3000) })
    return true
  } catch {
    return false
  }
}

export async function restore(id, p = paths()) {
  if (await portBusy()) throw new Error("Stop ComfyUI first (close its window), then restore.")
  const points = list(p.store)
  const target = id ? points.find((x) => x.id === id) : points.at(-1)
  if (!target) throw new Error(id ? `No restore point ${id}.` : "No restore points yet: take a snapshot first.")
  const dir = join(p.store, target.id)
  // The current state becomes a restore point too, so this can be undone.
  const before = snapshot(`before restoring ${target.id}`, p)
  const nodesOld = `${p.nodes}.old`
  rmSync(nodesOld, { recursive: true, force: true })
  renameSync(p.nodes, nodesOld)
  cpSync(join(dir, "custom_nodes"), p.nodes, { recursive: true })
  rmSync(nodesOld, { recursive: true, force: true })
  if (existsSync(join(dir, "settings"))) cpSync(join(dir, "settings"), p.settings, { recursive: true })
  const changes = packageChanges(parseFreeze(freeze(p.python)), parseFreeze(readFileSync(join(dir, "requirements.txt"), "utf8")))
  // Never uninstall pip itself or the packaging tools.
  changes.remove = changes.remove.filter((n) => !["pip", "setuptools", "wheel"].includes(n))
  if (changes.remove.length) execFileSync(p.python, ["-s", "-m", "pip", "uninstall", "-y", ...changes.remove], { stdio: "inherit" })
  if (changes.install.length)
    execFileSync(p.python, ["-s", "-m", "pip", "install", "--no-deps", "--disable-pip-version-check", ...changes.install], { stdio: "inherit" })
  return { restored: target.id, savedBefore: before, changes }
}

async function main() {
  const [command = "list", arg] = process.argv.slice(2)
  const p = paths()
  if (command === "snapshot") {
    console.log(`Saved restore point ${snapshot(arg ?? "manual", p)} in ${p.store}`)
  } else if (command === "list") {
    const points = list(p.store)
    if (!points.length) console.log("No restore points yet.")
    for (const x of points) console.log(`${x.id}  ${x.label}  (ComfyUI ${x.comfyui}, ${x.nodes.length} add-on items)`)
  } else if (command === "check") {
    const problems = await check(undefined, p)
    console.log(problems.length ? `PROBLEMS:\n- ${problems.join("\n- ")}` : "OK: ComfyUI, PyTorch on the GPU and every studio node are working.")
    process.exitCode = problems.length ? 1 : 0
  } else if (command === "restore") {
    const r = await restore(arg, p)
    console.log(`Restored ${r.restored}. Your previous state is saved as ${r.savedBefore}.`)
    console.log(`Packages: ${r.changes.install.length} reinstalled, ${r.changes.remove.length} removed. Start ComfyUI and run "check".`)
  } else {
    console.log("Commands: snapshot [label] | list | check | restore [id]")
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`FAILED: ${error.message}`)
    process.exitCode = 1
  })
}
