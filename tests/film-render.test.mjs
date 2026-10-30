import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.106: the engine's film render node (Python; renders a real
// MP4 when FFmpeg is installed).

test("Artifix ComfyUI node: film render checks its input and renders (Python)", (t) => {
  const py = spawnSync("python3", ["--version"])
  if (py.status !== 0) return t.skip("python3 not installed")
  const result = spawnSync(
    "python3",
    ["-I", "-B", fileURLToPath(new URL("./python/test_film_render.py", import.meta.url))],
    { encoding: "utf8", timeout: 300_000 }
  )
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

// The browser's description, rendered by the engine node: the TypeScript
// and Python sides agree on the format.

registerTsResolver()
const rs = await import("../lib/films/render-spec.ts")
const tl = await import("../lib/films/timeline.ts")

const ID = (n) => `1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c${String(n).padStart(2, "0")}`
const clip = (n, over) => ({ id: ID(n), duration: 3, videoUrl: null, frameUrl: null, narrationUrl: null, ...tl.DEFAULT_CLIP_EDIT, ...over })
const clips = [
  clip(1, { videoUrl: "https://m.example.com/a.mp4", transition: "whip", narrationUrl: "https://m.example.com/n.wav" }),
  clip(2, { videoUrl: "https://m.example.com/b.mp4", trimStart: 1, transition: "black" }),
  clip(3, { frameUrl: "https://m.example.com/s.png", still: "pan-left", duration: 2 }),
]

test("render spec: film times from the timeline layout, files by name", () => {
  const names = new Map(rs.renderFiles(clips, "https://m.example.com/m.wav").map((url, i) => [url, `f${i}${url.slice(url.lastIndexOf("."))}`]))
  assert.equal(names.size, 5)
  const spec = rs.renderSpec({
    clips, videoLengths: { [ID(1)]: 3, [ID(2)]: 3 }, width: 720, height: 1280,
    audio: { musicVolume: 0.3, duck: true }, musicUrl: "https://m.example.com/m.wav",
    grade: tl.DEFAULT_GRADE, name: (url) => names.get(url), captions: [{ file: "c0.png", start: 0, end: 99 }],
  })
  assert.equal(spec.clips[0].overlap, 0.3)
  assert.equal(spec.clips[1].start, 2.7)
  assert.equal(spec.clips[1].from, 1)
  assert.equal(spec.clips[1].length, 2)
  assert.equal(spec.clips[2].kind, "image")
  assert.equal(spec.clips[2].motion, "pan-left")
  assert.equal(spec.total, 6.7)
  assert.equal(spec.overlays[0].end, 6.7)
  assert.deepEqual(spec.voices, [{ file: names.get("https://m.example.com/n.wav"), at: 0 }])
  assert.equal(spec.grade, null)
})

test("caption frames: one per caption, one per spoken word for word by word", () => {
  const plain = { id: ID(1), text: "Hi there", start: 1, end: 2, position: "bottom", style: "caption" }
  const words = { ...plain, id: ID(2), style: "words", text: "one two three" }
  assert.deepEqual(rs.captionFrames([plain]).map((f) => [f.start, f.end]), [[1, 2]])
  const frames = rs.captionFrames([words])
  assert.equal(frames.length, 3)
  assert.equal(frames[0].start, 1)
  assert.equal(frames.at(-1).end, 2)
  for (let i = 1; i < frames.length; i++) assert.equal(frames[i].start, frames[i - 1].end)
  assert.deepEqual(frames.map((f) => tl.spokenWord(words, f.at)), [0, 1, 2])
})

test("render spec rendered by the engine node with FFmpeg", (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0 || spawnSync("ffmpeg", ["-version"]).status !== 0)
    return t.skip("python3 or ffmpeg not installed")
  const dir = mkdtempSync(join(tmpdir(), "artifix-render-"))
  const make = (name, ...args) => assert.equal(spawnSync("ffmpeg", ["-v", "error", "-y", ...args, join(dir, name)]).status, 0, name)
  make("a.mp4", "-f", "lavfi", "-i", "testsrc=s=704x1280:r=24:d=3", "-f", "lavfi", "-i", "sine=f=440:d=3", "-shortest", "-pix_fmt", "yuv420p")
  make("b.mp4", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=3", "-pix_fmt", "yuv420p")
  make("s.png", "-f", "lavfi", "-i", "color=c=blue:s=640x480", "-frames:v", "1")
  make("n.wav", "-f", "lavfi", "-i", "sine=f=660:d=1")
  make("m.wav", "-f", "lavfi", "-i", "sine=f=220:d=2")
  make("c0.png", "-f", "lavfi", "-i", "color=c=white@0.0:s=720x1280,format=rgba", "-frames:v", "1")
  const spec = rs.renderSpec({
    clips, videoLengths: { [ID(1)]: 3, [ID(2)]: 3 }, width: 720, height: 1280,
    audio: { musicVolume: 0.3, duck: true }, musicUrl: "https://m.example.com/m.wav",
    grade: { brightness: 1.1, contrast: 1, saturation: 0.5, warmth: -0.4 },
    name: (url) => url.slice(url.lastIndexOf("/") + 1), captions: [{ file: "c0.png", start: 0.5, end: 2 }],
  })
  writeFileSync(join(dir, "spec.json"), JSON.stringify(spec))
  const nodes = fileURLToPath(new URL("../comfyui/artifix_nodes", import.meta.url))
  const script = `
import json, os, sys
sys.path.insert(0, ${JSON.stringify(nodes)})
import film_render as fr
d = ${JSON.stringify(dir)}
spec = open(os.path.join(d, "spec.json")).read()
film = fr.parse_spec(spec, lambda n: os.path.join(d, n) if os.path.isfile(os.path.join(d, n)) else None)
fr.render(film, fr.find_ffmpeg(), os.path.join(d, "film.mp4"))
`
  const run = spawnSync("python3", ["-I", "-B", "-c", script], { encoding: "utf8", timeout: 300_000 })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(dir, "film.mp4")], { encoding: "utf8" })
  assert.ok(Math.abs(Number(probe.stdout) - spec.total) < 0.15, `${probe.stdout} vs ${spec.total}`)
})
