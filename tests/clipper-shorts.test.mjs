import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

registerTsResolver()

const s = await import("../lib/clipper/shorts.ts")

const w = (word, start, end) => ({ word, start, end })
// "Hey there." … pause … "What is this?" … pause … "Okay fine."
const words = [
  w("Hey", 10, 10.3), w("there.", 10.35, 10.7),
  w("What", 12, 12.2), w("is", 12.25, 12.4), w("this?", 12.45, 12.9),
  w("Okay", 14, 14.3), w("fine.", 14.35, 14.8),
]

test("planShort cuts pauses and opens on the hook line (13.56)", () => {
  const plan = s.planShort(words, { start: 9.5, end: 15.5 })
  assert.equal(plan.hook, "What is this?")
  assert.deepEqual(plan.segments.map((x) => x.role), ["hook", "body", "body", "body"])
  assert.deepEqual(plan.segments[0], { start: 11.88, end: 13.02, role: "hook" })
  // Three spoken runs, each padded by 0.12 s; the 1.3 s pauses are gone.
  assert.deepEqual(plan.segments.slice(1).map((x) => [x.start, x.end]), [[9.88, 10.82], [11.88, 13.02], [13.88, 14.92]])
  assert.equal(plan.duration, 4.26)
  const noHook = s.planShort(words, { start: 9.5, end: 15.5 }, { ...s.SHORT_DEFAULTS, hook: false })
  assert.equal(noHook.hook, null)
  assert.equal(noHook.segments.length, 3)
})

test("the opening line is never reused as the hook; silence-only clips stay whole", () => {
  const plan = s.planShort([w("Wait", 0, 0.4), w("what?", 0.45, 1.6), w("ok.", 3, 3.4)], { start: 0, end: 4 })
  assert.equal(plan.hook, null)
  assert.deepEqual(s.planShort([], { start: 2, end: 7 }).segments, [{ start: 2, end: 7, role: "body" }])
})

test("captions follow the edit: words are retimed onto the new timeline", () => {
  const plan = s.planShort(words, { start: 9.5, end: 15.5 })
  const retimed = s.retimeWords(words, plan.segments)
  assert.equal(retimed[0].word, "What")
  assert.equal(retimed[0].start, 0.12)
  assert.equal(retimed.find((x) => x.word === "Hey").start, 1.26)
  assert.equal(retimed.filter((x) => x.word === "this?").length, 2)
})

test("ffmpeg graph: one frame size, hook punch-in, blur layout, title, captions, bar, loudness", () => {
  const plan = s.planShort(words, { start: 9.5, end: 15.5 })
  const args = s.buildShortArgs({
    input: "source.mp4", output: "out.mp4", segments: plan.segments, duration: plan.duration,
    layout: "blur", subtitles: "c.ass", title: { textFile: "t.txt", fontFile: "f.ttf" },
    hasAudio: true, fps: 59.94, source: { width: 3840, height: 2160 },
  })
  const graph = args[args.indexOf("-filter_complex") + 1]
  assert.equal((graph.match(/scale=1920:1080:flags=lanczos/g) ?? []).length, 4 + 3)
  assert.match(graph, /\[vs0\]trim=start=11\.880:end=13\.020,setpts=PTS-STARTPTS,scale=1920:1080:flags=lanczos,crop=trunc\(iw\/1\.15/)
  assert.match(graph, /concat=n=4:v=1:a=1\[vc\]\[ac\]/)
  assert.match(graph, /boxblur=24:2/)
  assert.match(graph, /drawtext=fontfile=f\.ttf:textfile=t\.txt/)
  assert.match(graph, /subtitles=c\.ass/)
  assert.match(graph, /overlay=x='-w\+w\*t\/4\.260'/)
  assert.match(graph, /loudnorm=I=-14/)
  assert.match(graph, /fps=60/)
  assert.ok(args.includes("[aout]"))
  const crop = s.buildShortArgs({ input: "i", output: "o", segments: plan.segments, duration: 4, layout: "crop", subtitles: null, title: null, hasAudio: false, fps: 30, source: { width: 1280, height: 720 } })
  const g2 = crop[crop.indexOf("-filter_complex") + 1]
  assert.match(g2, /crop=w=min\(iw\\,ih\*9\/16\)/)
  assert.doesNotMatch(g2, /asplit|loudnorm|drawtext|subtitles/)
  assert.ok(crop.includes("-an"))
})

test("work frame keeps the source shape with even sides; titles wrap to two lines", () => {
  assert.deepEqual(s.workFrame({ width: 3840, height: 2160 }), { w: 1920, h: 1080 })
  assert.deepEqual(s.workFrame({ width: 1080, height: 1920 }), { w: 1080, h: 1920 })
  assert.deepEqual(s.workFrame({ width: 1366, height: 768 }), { w: 1920, h: 1080 })
  assert.equal(s.shortTitle("you guys eat this shit? seriously this is the worst thing ever"), "YOU GUYS EAT THIS\nSHIT? SERIOUSLY THIS")
  assert.ok(s.hookScore("Wait, what is this?", 2) > s.hookScore("we walked in", 2))
})
