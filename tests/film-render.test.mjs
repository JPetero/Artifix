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
  clip(2, { videoUrl: "https://m.example.com/b.mp4", trimStart: 1, transition: "black", speed: 1 }),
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
  assert.deepEqual(spec.clips.map((c) => c.speed), [1, 1, 1])
  assert.deepEqual(spec.clips.map((c) => c.volume), [1, 1, 1])
  const faster = rs.renderSpec({
    clips: [{ ...clips[1], speed: 2 }], videoLengths: { [ID(2)]: 3 }, width: 720, height: 1280,
    audio: { musicVolume: 0.3, duck: true }, musicUrl: null, grade: null, name: (u) => u, captions: [],
  })
  assert.deepEqual([faster.clips[0].speed, faster.clips[0].length, faster.total], [2, 1, 1])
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

test("runFilmRender: uploads, renders on a stand-in ComfyUI running the node, brings the MP4 back", async (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0 || spawnSync("ffmpeg", ["-version"]).status !== 0)
    return t.skip("python3 or ffmpeg not installed")
  const { createServer } = await import("node:http")
  const { mkdirSync, readFileSync } = await import("node:fs")
  const browser = await import("../lib/engines/comfy-browser.ts")
  const root = mkdtempSync(join(tmpdir(), "artifix-comfy-"))
  const media = join(root, "media")
  const input = join(root, "input", "artifix")
  const output = join(root, "output", "artifix")
  for (const d of [media, input, output]) mkdirSync(d, { recursive: true })
  const make = (name, ...args) => assert.equal(spawnSync("ffmpeg", ["-v", "error", "-y", ...args, join(media, name)]).status, 0, name)
  make("a.mp4", "-f", "lavfi", "-i", "testsrc=s=704x1280:r=24:d=3", "-f", "lavfi", "-i", "sine=f=440:d=3", "-shortest", "-pix_fmt", "yuv420p")
  make("b.mp4", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=3", "-pix_fmt", "yuv420p")
  make("c.png", "-f", "lavfi", "-i", "color=c=white@0.0:s=720x1280,format=rgba", "-frames:v", "1")
  const nodes = fileURLToPath(new URL("../comfyui/artifix_nodes", import.meta.url))
  let history = null
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x")
    const body = await new Promise((resolve) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => resolve(Buffer.concat(parts))) })
    const send = (value) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)) }
    if (url.pathname.startsWith("/media/")) return res.end(readFileSync(join(media, url.pathname.slice(7))))
    if (url.pathname === "/object_info") return send({ ArtifixRenderFilm: {} })
    if (url.pathname === "/upload/image") {
      const form = await new Request("http://x", { method: "POST", headers: req.headers, body }).formData()
      const file = form.get("image")
      assert.equal(form.get("subfolder"), "artifix")
      writeFileSync(join(input, file.name), Buffer.from(await file.arrayBuffer()))
      return send({ name: file.name, subfolder: "artifix", type: "input" })
    }
    if (url.pathname === "/prompt") {
      const { prompt } = JSON.parse(body.toString())
      assert.equal(prompt.render.class_type, "ArtifixRenderFilm")
      writeFileSync(join(root, "spec.json"), prompt.render.inputs.film)
      const script = `
import os, sys
sys.path.insert(0, ${JSON.stringify(nodes)})
import film_render as fr
d = ${JSON.stringify(input)}
film = fr.parse_spec(open(${JSON.stringify(join(root, "spec.json"))}).read(), lambda n: os.path.join(d, n) if os.path.isfile(os.path.join(d, n)) else None)
fr.render(film, fr.find_ffmpeg(), ${JSON.stringify(join(output, "film.mp4"))})
`
      const run = spawnSync("python3", ["-I", "-B", "-c", script], { encoding: "utf8" })
      history = run.status === 0
        ? { status: { completed: true, status_str: "success" }, outputs: { render: { gifs: [{ filename: "film.mp4", subfolder: "artifix", type: "output" }] } } }
        : { status: { completed: true, status_str: "error", messages: [["execution_error", { exception_message: run.stderr, node_type: "ArtifixRenderFilm" }]] } }
      return send({ prompt_id: "p1" })
    }
    if (url.pathname === "/history/p1") return send({ p1: history })
    if (url.pathname === "/view") return res.end(readFileSync(join(output, url.searchParams.get("filename"))))
    res.statusCode = 404
    res.end()
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    const clips2 = [
      clip(1, { videoUrl: `${base}/media/a.mp4`, transition: "fade" }),
      clip(2, { videoUrl: `${base}/media/b.mp4` }),
    ]
    const steps = []
    const file = await browser.runFilmRender(
      base,
      {
        urls: rs.renderFiles(clips2, null),
        captions: [{ blob: new Blob([readFileSync(join(media, "c.png"))], { type: "image/png" }), start: 0, end: 1 }],
        build: (name, captions) => rs.renderSpec({ clips: clips2, videoLengths: { [ID(1)]: 3, [ID(2)]: 3 }, width: 720, height: 1280, audio: { musicVolume: 0.3, duck: true }, musicUrl: null, grade: null, name, captions }),
      },
      { onProgress: (s) => steps.push(s.step) }
    )
    assert.ok(history?.status.status_str === "success", JSON.stringify(history))
    assert.equal(file.type, "video/mp4")
    assert.ok(file.size > 10_000)
    assert.deepEqual([...new Set(steps)], ["sending", "rendering", "downloading"])
    const spec = JSON.parse(readFileSync(join(root, "spec.json"), "utf8"))
    assert.equal(spec.total, 5.5)
    assert.match(spec.clips[0].file, /^film-[0-9a-f]{8}-0\.mp4$/)
  } finally {
    server.close()
  }
})

test("caption frames: an entrance is drawn in 0.05 s steps, then held (13.124)", () => {
  const pop = { id: ID(3), text: "Hi", start: 1, end: 3, position: "center", style: "title", animation: "pop" }
  const frames = rs.captionFrames([pop])
  assert.equal(frames[0].start, 1)
  assert.equal(frames.at(-1).end, 3)
  for (let i = 1; i < frames.length; i++) assert.equal(frames[i].start, frames[i - 1].end)
  assert.equal(frames.filter((f) => f.end <= 1.3).length, 6)
  assert.deepEqual([frames.at(-1).start, frames.at(-1).at], [1.3, 1.3])
  const fade = rs.captionFrames([{ ...pop, animation: "fade" }])
  assert.equal(fade.filter((f) => f.start >= 2.8).length, 4)
  assert.equal(rs.captionFrames([{ ...pop, animation: undefined }]).length, 1)
})

test("overlay segments: what shows at once, drawn together, same looks shared (13.132)", () => {
  const a = { id: ID(4), text: "A", start: 0, end: 2, position: "bottom", style: "caption" }
  const b = { id: ID(5), text: "B", start: 1, end: 3, position: "top", style: "title" }
  const frames = rs.captionFrames([a, b])
  const segments = rs.overlaySegments(frames, 5)
  assert.deepEqual(segments.map((s) => [s.start, s.end, s.frames.map((f) => f.text.text).join("")]), [[0, 1, "A"], [1, 2, "AB"], [2, 3, "B"]])
  // With a logo every stretch is drawn, gaps included.
  const withLogo = rs.overlaySegments(frames, 5, true)
  assert.deepEqual(withLogo.map((s) => [s.start, s.end]), [[0, 1], [1, 2], [2, 3], [3, 5]])
  assert.equal(withLogo.at(-1).key, "")
  // Never overlapping, inside the film.
  for (const list of [segments, withLogo])
    for (let i = 1; i < list.length; i++) assert.ok(list[i].start >= list[i - 1].end)
  assert.deepEqual(rs.overlaySegments([], 4, true).map((s) => [s.start, s.end]), [[0, 4]])
  assert.deepEqual(rs.overlaySegments([], 4), [])
})

test("render spec: picture-in-picture boxes in pixels, files uploaded (13.134)", () => {
  const item = { id: ID(6), url: "https://m.example.com/p.mp4", kind: "video", start: 1, end: 99, corner: "bottom-right", size: 0.3, shape: "rect", sound: true }
  assert.ok(rs.renderFiles(clips, null, [item]).includes(item.url))
  const spec = rs.renderSpec({
    clips: [clips[1]], videoLengths: { [ID(2)]: 3 }, width: 720, height: 1280,
    audio: { musicVolume: 0.3, duck: true }, musicUrl: null, grade: null, name: (u) => u.slice(u.lastIndexOf("/") + 1), captions: [],
    pips: [{ item, media: { width: 640, height: 360 } }], zone: { top: 0, right: 0, bottom: 0.2 },
  })
  assert.deepEqual(spec.pips, [{ file: "p.mp4", kind: "video", start: 1, end: spec.total, x: 720 - 29 - 216, y: Math.round(1280 * 0.8 - 29 - 122), width: 216, height: 122, circle: false, sound: true }])
})

test("render spec: music fades travel to the engine (13.138)", () => {
  const spec = rs.renderSpec({
    clips: [clips[1]], videoLengths: { [ID(2)]: 3 }, width: 720, height: 1280,
    audio: { musicVolume: 0.3, duck: true, fadeIn: 1.5, fadeOut: 2 }, musicUrl: "https://m.example.com/m.wav", grade: null, name: (u) => u, captions: [],
  })
  assert.deepEqual([spec.music.fade_in, spec.music.fade_out], [1.5, 2])
})
