import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { registerHooks } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { fixtureWhisperOutput } from "./fixtures/clipper-transcript.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"

// The admin-local AI clipper (decision 13.42): link normalization, the
// heuristic planner on a fixture transcript, LLM plan validation, ASS
// captions, ffmpeg argument snapshots, the ZIP writer, admin-only access
// and the production refusal.

registerTsResolver()
const USER_STUB = `data:text/javascript,${encodeURIComponent(
  "export async function getCurrentUser() { return globalThis.__clipperUser ?? null }"
)}`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/auth/current-user")
      return { url: USER_STUB, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const source = await import("../lib/clipper/source.ts")
const transcriptLib = await import("../lib/clipper/transcript.ts")
const planner = await import("../lib/clipper/planner.ts")
const captions = await import("../lib/clipper/captions.ts")
const args = await import("../lib/clipper/ffmpeg-args.ts")
const config = await import("../lib/clipper/config.ts")
const { writeZip } = await import("../lib/clipper/zip.ts")
const { responseOutputText } = await import("../lib/providers/openai.ts")
const server = await import("../lib/clipper/server.ts")

const ADMIN = { id: "64f000000000000000000001", role: "admin", isAdmin: true }
const SUPPORT = { id: "64f000000000000000000002", role: "support", isAdmin: false }

test("links: Drive and Dropbox become direct downloads; direct files pass", () => {
  const drive = source.normalizeSourceUrl(
    "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp_q-r/view?usp=sharing"
  )
  assert.deepEqual(drive, {
    ok: true,
    kind: "drive",
    url: "https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp_q-r&export=download&confirm=t",
  })
  assert.equal(
    source.normalizeSourceUrl("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp").url,
    "https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp&export=download&confirm=t"
  )
  const dropbox = source.normalizeSourceUrl(
    "https://www.dropbox.com/scl/fi/abc123/talk.mp4?rlkey=xyz&dl=0"
  )
  assert.equal(dropbox.kind, "dropbox")
  assert.equal(
    dropbox.url,
    "https://www.dropbox.com/scl/fi/abc123/talk.mp4?rlkey=xyz&dl=1"
  )
  assert.equal(
    source.normalizeSourceUrl("https://dropbox.com/s/k3y/clip.mov").url,
    "https://www.dropbox.com/s/k3y/clip.mov?dl=1"
  )
  assert.deepEqual(source.normalizeSourceUrl("https://cdn.example.com/a/b.mp4"), {
    ok: true,
    kind: "direct",
    url: "https://cdn.example.com/a/b.mp4",
  })
})

test("links: YouTube, TikTok, Instagram, pages and http are refused", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://m.youtube.com/shorts/abc",
    "https://www.tiktok.com/@a/video/123",
    "https://vm.tiktok.com/ZM123/",
    "https://www.instagram.com/reel/abc/",
    "http://youtube.com/watch?v=x",
  ]) {
    const result = source.normalizeSourceUrl(url)
    assert.equal(result.ok, false, url)
    assert.equal(result.error, source.BLOCKED_SOURCE_MESSAGE, url)
  }
  assert.match(source.normalizeSourceUrl("https://example.com/watch/123").error, /web page/)
  assert.match(source.normalizeSourceUrl("http://example.com/a.mp4").error, /https/)
  assert.equal(source.normalizeSourceUrl("not a url").ok, false)
  assert.equal(source.isVideoContentType("video/mp4", "direct"), true)
  assert.equal(source.isVideoContentType("text/html", "drive"), false)
  assert.equal(source.isVideoContentType("application/octet-stream", "drive"), true)
  assert.equal(source.isVideoContentType("application/octet-stream", "direct"), false)
})

const transcript = transcriptLib.parseWhisperOutput(
  `some log line\n${fixtureWhisperOutput()}`
)

test("whisper output parses; sentences split on punctuation", () => {
  assert.equal(transcript.language, "en")
  assert.ok(transcript.words.length > 200)
  const sentences = transcriptLib.toSentences(transcript.words)
  assert.equal(sentences.length, 28)
  assert.equal(sentences[10].text, "Here's the secret nobody tells you about saving money.")
  assert.throws(() => transcriptLib.parseWhisperOutput("nope"), /JSON/)
})

test("heuristic plan: 15–90 s, sentence boundaries, ranked, deterministic", () => {
  const options = { count: 4, minSeconds: 15, maxSeconds: 90 }
  const clips = planner.heuristicPlan(transcript, options)
  assert.deepEqual(planner.heuristicPlan(transcript, options), clips)
  assert.ok(clips.length >= 2 && clips.length <= 4)
  const sentences = transcriptLib.toSentences(transcript.words)
  const starts = new Set(sentences.map((s) => s.start))
  const ends = new Set(sentences.map((s) => s.end))
  for (const c of clips) {
    assert.ok(c.end - c.start >= 15 && c.end - c.start <= 90, `${c.id} length`)
    assert.ok(starts.has(c.start) && ends.has(c.end), `${c.id} boundaries`)
    assert.ok(c.hashtags.length >= 3 && c.hashtags.length <= 8)
    assert.ok(c.title.length > 0 && c.title.length <= 60)
  }
  for (let i = 1; i < clips.length; i++)
    assert.ok(clips[i - 1].score >= clips[i].score)
  const sorted = [...clips].sort((a, b) => a.start - b.start)
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= sorted[i - 1].end)
  // The best clip opens on the hook sentence.
  assert.equal(clips[0].start, sentences[10].start)
  assert.match(clips[0].reason, /^strong hook: "Here's the secret/)
  assert.equal(clips.length, 3)
  const short = planner.heuristicPlan(transcript, { count: 6, minSeconds: 15, maxSeconds: 20 })
  assert.equal(short[1].reason, `strong hook: "Why do most people fail at this?"`)
})

test("LLM plan: validated, snapped, overlaps and out-of-range rejected", () => {
  const options = { count: 3, minSeconds: 15, maxSeconds: 90 }
  const sentences = transcriptLib.toSentences(transcript.words)
  const good = {
    clips: [
      { start: sentences[10].start + 0.1, end: sentences[14].end - 0.1, score: 91, reason: "strong hook", title: "The secret", hashtags: ["money", "#saving", "habits"] },
      { start: sentences[15].start, end: sentences[20].end, score: 80, reason: "question", title: "Why people fail", hashtags: ["a", "b", "c"] },
    ],
  }
  const valid = planner.validateLlmPlan(good, transcript, options)
  assert.equal(valid.length, 2)
  assert.equal(valid[0].start, sentences[10].start)
  assert.equal(valid[0].end, sentences[14].end)
  assert.deepEqual(valid[0].hashtags, ["#money", "#saving", "#habits"])
  const overlap = structuredClone(good)
  overlap.clips[1].start = sentences[12].start
  assert.equal(planner.validateLlmPlan(overlap, transcript, options), null)
  const tooShort = structuredClone(good)
  tooShort.clips[1].end = sentences[15].end
  assert.equal(planner.validateLlmPlan(tooShort, transcript, options), null)
  assert.equal(planner.validateLlmPlan({ clips: "x" }, transcript, options), null)
  assert.match(planner.transcriptForLlm(transcript).split("\n")[0], /^\[0\.5-\d+\.\d\] Welcome back/)
  assert.equal(
    responseOutputText({
      output: [
        { type: "reasoning", summary: [] },
        { type: "message", content: [{ type: "output_text", text: '{"clips":' }, { type: "output_text", text: "[]}" }] },
      ],
    }),
    '{"clips":[]}'
  )
  assert.throws(() => responseOutputText({ output: [] }), /no output text/)
})

const WORDS = [
  { start: 10.0, end: 10.4, word: "Here's" },
  { start: 10.45, end: 10.7, word: "the" },
  { start: 10.75, end: 11.2, word: "secret" },
  { start: 11.25, end: 11.6, word: "{nobody}" },
  { start: 13.0, end: 13.5, word: "Automate" },
  { start: 13.55, end: 14.0, word: "it." },
]

test("ASS captions: timings, highlight tags, safe-zone margins", () => {
  const bold = captions.buildAss({ words: WORDS, start: 10, end: 20, preset: "bold", platform: "tiktok", width: 1080, height: 1920 })
  assert.match(bold, /PlayResX: 1080\nPlayResY: 1920/)
  // MarginL 65, MarginR 151 (14% UI column), MarginV 461 (bottom 24%).
  assert.match(bold, /Style: Caption,Arial,84,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,6,0,2,65,151,461,1/)
  const events = bold.split("\n").filter((l) => l.startsWith("Dialogue:"))
  // A pause over 0.6 s splits the chunks; one event per word; lines wrap at the box width (16 chars here).
  assert.equal(events.length, 6)
  assert.equal(
    events[0],
    "Dialogue: 0,0:00:00.00,0:00:00.45,Caption,,0,0,0,,{\\c&H4DE1FF&\\fscx112\\fscy112}Here's{\\r} the\\Nsecret nobody"
  )
  assert.equal(
    events[3],
    "Dialogue: 0,0:00:01.25,0:00:01.90,Caption,,0,0,0,,Here's the\\Nsecret {\\c&H4DE1FF&\\fscx112\\fscy112}nobody{\\r}"
  )
  assert.equal(
    events[5],
    "Dialogue: 0,0:00:03.55,0:00:04.30,Caption,,0,0,0,,Automate {\\c&H4DE1FF&\\fscx112\\fscy112}it.{\\r}"
  )
  const karaoke = captions.buildAss({ words: WORDS, start: 10, end: 20, preset: "karaoke", platform: "shorts", width: 1080, height: 1920 })
  const k = karaoke.split("\n").filter((l) => l.startsWith("Dialogue:"))
  assert.deepEqual(k, [
    "Dialogue: 0,0:00:00.00,0:00:01.90,Caption,,0,0,0,,{\\kf45}Here's {\\kf30}the {\\kf50}secret\\N{\\kf35}nobody",
    "Dialogue: 0,0:00:03.00,0:00:04.30,Caption,,0,0,0,,{\\kf55}Automate {\\kf45}it.",
  ])
  assert.match(karaoke, /,2,65,108,384,1$/m)
  const boxed = captions.buildAss({ words: WORDS, start: 10, end: 20, preset: "boxed", platform: "reels", width: 1920, height: 1080 })
  assert.match(boxed, /Style: Caption,Arial,41,.*,0,0,3,8,0,2,115,230,238,1/)
  assert.equal(captions.assTime(3725.456), "1:02:05.46")
})

test("ASS captions: at most 2 lines of 32 characters", () => {
  const words = []
  for (let i = 0; i < 30; i++) words.push({ start: i * 0.3, end: i * 0.3 + 0.25, word: `word${i}` })
  const chunks = captions.chunkWords(words)
  for (const chunk of chunks) {
    assert.ok(chunk.lines.length <= 2)
    for (const line of chunk.lines)
      assert.ok(line.map((w) => w.word).join(" ").length <= captions.MAX_LINE_CHARS)
  }
  for (let i = 1; i < chunks.length; i++) assert.ok(chunks[i].start >= chunks[i - 1].end)
})

test("caption lines fit the caption box: 1080-wide TikTok clips get short lines", () => {
  // 1080 wide, 6 % left and 14 % right margins, Bold at 84 px: about 16 characters.
  assert.equal(captions.lineCharsFor(1080 - 65 - 151, 84), 16)
  assert.equal(captions.lineCharsFor(1920 - 115 - 230, 47), captions.MAX_LINE_CHARS)
  assert.equal(captions.lineCharsFor(100, 84), 8)
  const words = "Here is the secret nobody tells you about starting a side business."
    .split(" ")
    .map((word, i) => ({ start: 10 + i * 0.3, end: 10 + i * 0.3 + 0.25, word }))
  const ass = captions.buildAss({ words, start: 10, end: 20, preset: "bold", platform: "tiktok", width: 1080, height: 1920 })
  for (const line of ass.split("\n").filter((l) => l.startsWith("Dialogue:")))
    for (const row of line.split(",,").pop().replace(/\{[^}]*\}/g, "").split("\\N"))
      assert.ok(row.length <= 16, `"${row}" is wider than the box`)
})

test("ffmpeg render arguments (snapshot)", () => {
  assert.deepEqual(
    args.buildRenderArgs({ input: "source.mp4", output: "clip-c1.mp4", start: 12.5, end: 47.5, reframe: "vertical", subtitles: "clip-c1.ass", fade: true, hasAudio: true }),
    [
      "-hide_banner", "-y", "-ss", "12.50", "-t", "35.00", "-i", "source.mp4",
      "-vf", "crop=w=min(iw\\,ih*9/16):h=min(ih\\,iw*16/9),scale=1080:1920:flags=lanczos,setsar=1,subtitles=clip-c1.ass,fade=t=in:st=0:d=0.4,fade=t=out:st=34.60:d=0.4",
      "-af", "afade=t=in:st=0:d=0.4,afade=t=out:st=34.60:d=0.4",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "clip-c1.mp4",
    ]
  )
  assert.deepEqual(
    args.buildRenderArgs({ input: "source.mov", output: "clip-c2.mp4", start: 0, end: 20, reframe: "original", subtitles: null, fade: false, hasAudio: false, encoder: "h264_nvenc" }),
    [
      "-hide_banner", "-y", "-ss", "0.00", "-t", "20.00", "-i", "source.mov",
      "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1",
      "-c:v", "h264_nvenc", "-preset", "p5", "-cq", "21", "-pix_fmt", "yuv420p",
      "-an", "-movflags", "+faststart", "clip-c2.mp4",
    ]
  )
  assert.deepEqual(args.outputSize("original", { width: 1921, height: 1081 }), { width: 1920, height: 1080 })
  const probe = args.parseProbe(
    "  Duration: 00:12:03.50, start: 0.000000, bitrate: 5000 kb/s\n  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(tv, bt709), 1920x1080 [SAR 1:1 DAR 16:9], 30 fps\n      displaymatrix: rotation of -90.00 degrees\n  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo\n"
  )
  assert.deepEqual(probe, { duration: 723.5, width: 1080, height: 1920, hasAudio: true, fps: 30 })
  assert.equal(args.parseProbe("no streams"), null)
})

test("ZIP writer: store-only archive with a valid directory", async () => {
  const dir = await mkdtemp(join(tmpdir(), "artifix-clipper-"))
  try {
    const target = join(dir, "clips.zip")
    await writeZip(target, [
      { name: "a.txt", data: Buffer.from("hello") },
      { name: "b.txt", data: Buffer.from("world!") },
    ])
    const zip = await readFile(target)
    assert.equal(zip.readUInt32LE(0), 0x04034b50)
    const end = zip.length - 22
    assert.equal(zip.readUInt32LE(end), 0x06054b50)
    assert.equal(zip.readUInt16LE(end + 10), 2)
    assert.equal(zip.subarray(30 + 5, 30 + 10).toString(), "hello")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("refused in production; admin with verified 2FA only", async (t) => {
  assert.deepEqual(config.clipperAvailability({ NODE_ENV: "production" }), {
    ok: false,
    reason: "production",
  })
  const dev = config.clipperAvailability({ NODE_ENV: "development", LOCAL_GPU_DATA_DIR: "/tmp/x" })
  assert.equal(dev.ok, true)
  assert.equal(dev.config.openai, undefined)
  // Local-only by default (13.44): a key alone never reaches OpenAI.
  assert.equal(config.clipperAvailability({ OPENAI_API_KEY: "sk-test" }).config.openai, undefined)
  assert.equal(
    config.clipperAvailability({ OPENAI_API_KEY: "sk-test", LOCAL_TOOLS_PAID_APIS: "1" }).config.openai.baseUrl,
    "https://api.openai.com/v1"
  )
  assert.equal(server.decideClipperAccess(null, dev).status, 404)
  assert.equal(server.decideClipperAccess(SUPPORT, dev).status, 404)
  assert.equal(server.decideClipperAccess({ ...ADMIN, role: "user" }, dev).status, 404)
  const prod = server.decideClipperAccess(ADMIN, { ok: false, reason: "production" })
  assert.equal(prod.status, 503)
  assert.match(prod.message, /production/)

  t.after(() => delete globalThis.__clipperUser)
  globalThis.__clipperUser = null // signed out, or still waiting for the 2FA code
  assert.equal((await server.clipperAccess()).status, 404)
  globalThis.__clipperUser = SUPPORT
  assert.equal((await server.clipperAccess()).status, 404)
  globalThis.__clipperUser = ADMIN
  assert.equal((await server.clipperAccess()).ok, true)
})
