import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createServer } from "node:http"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.117: captions from what is said in the clips, transcribed on
// the user's engine.

registerTsResolver()
const se = await import("../lib/films/smart-edit.ts")
const tl = await import("../lib/films/timeline.ts")
const browser = await import("../lib/engines/comfy-browser.ts")

const clip = (id, over = {}) => ({ id, duration: 5, videoUrl: `https://m.example.com/${id}.mp4`, frameUrl: null, narrationUrl: null, ...tl.DEFAULT_CLIP_EDIT, ...over })
let n = 0
const makeId = () => `t${n++}`

test("speech captions land in film time, inside each clip's kept part", () => {
  // Clip a plays 1–4 s of its video (trimmed), b follows with a crossfade.
  const clips = [clip("a", { trimStart: 1, trimEnd: 4, transition: "fade" }), clip("b")]
  const { placed } = tl.layoutTimeline(clips, { a: 5, b: 5 })
  const words = {
    a: [
      { start: 0.2, end: 0.6, word: "Cut" }, // trimmed away
      { start: 1.1, end: 1.4, word: "Hello" },
      { start: 1.5, end: 1.9, word: "there." },
      { start: 3.2, end: 3.6, word: "Later" },
    ],
    b: [{ start: 0.5, end: 1.0, word: "Welcome" }],
  }
  const caps = se.captionsFromSpeech(placed, words, makeId)
  assert.deepEqual(caps.map((c) => c.text), ["Hello there.", "Later", "Welcome"])
  assert.equal(caps[0].start, 0.1)
  assert.equal(caps[0].style, "words")
  assert.ok(caps[0].end <= caps[1].start)
  // Clip b starts at 3 − 0.5 (the crossfade) = 2.5 s of film time.
  assert.equal(caps[2].start, 3)
  assert.ok(caps.every((c) => c.position === "bottom"))
  assert.equal(se.captionsFromSpeech(placed, {}, makeId).length, 0)
  // Plain look on request; they replace narration captions in the same stretch.
  const plain = se.captionsFromSpeech(placed, words, makeId, "caption")
  assert.ok(plain.every((c) => c.style === "caption"))
  const merged = se.mergeCaptions([{ id: "old", text: "Old", start: 0, end: 1, position: "bottom", style: "caption" }], caps)
  assert.ok(!merged.some((c) => c.id === "old"))
})

test("Artifix ComfyUI node: speech to text (Python)", (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0) return t.skip("python3 not installed")
  const result = spawnSync("python3", ["-I", "-B", fileURLToPath(new URL("./python/test_speech.py", import.meta.url))], { encoding: "utf8" })
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test("runTranscribe: sends the clip, reads the words from the job's history", async () => {
  let uploaded = null
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x")
    const body = await new Promise((resolve) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => resolve(Buffer.concat(parts))) })
    const send = (value) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)) }
    if (url.pathname === "/clip.mp4") return res.end(Buffer.from("fake video"))
    if (url.pathname === "/object_info") return send({ ArtifixTranscribe: {} })
    if (url.pathname === "/upload/image") {
      const form = await new Request("http://x", { method: "POST", headers: req.headers, body }).formData()
      uploaded = form.get("image").name
      assert.equal(form.get("subfolder"), "artifix")
      return send({ name: uploaded, subfolder: "artifix", type: "input" })
    }
    if (url.pathname === "/prompt") {
      const { prompt } = JSON.parse(body.toString())
      assert.deepEqual(prompt.speech, { class_type: "ArtifixTranscribe", inputs: { media: uploaded } })
      return send({ prompt_id: "p1" })
    }
    if (url.pathname === "/history/p1")
      return send({ p1: { status: { completed: true, status_str: "success" }, outputs: { speech: { artifix_transcript: [JSON.stringify({ language: "en", duration: 2, words: [{ start: 0.5, end: 0.9, word: " Hi " }], energy: [] })] } } } })
    res.statusCode = 404
    res.end()
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    const steps = []
    const words = await browser.runTranscribe(base, `${base}/clip.mp4`, { onProgress: (s) => steps.push(s) })
    assert.deepEqual(words, [{ start: 0.5, end: 0.9, word: "Hi" }])
    assert.match(uploaded, /^speech-[0-9a-f]{8}\.mp4$/)
    assert.deepEqual([...new Set(steps)], ["uploading", "queued", "downloading"])
  } finally {
    server.close()
  }
})
