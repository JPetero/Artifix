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
// The cold-open rules on a short window (the default waits 6 s, 13.62).
const COLD = { ...s.SHORT_DEFAULTS, hookAfter: 0 }

test("planShort cuts pauses and opens on the hook line (13.56)", () => {
  const plan = s.planShort(words, { start: 9.5, end: 15.5 }, COLD)
  assert.equal(plan.hook, "What is this?")
  assert.deepEqual(plan.segments.map((x) => x.role), ["hook", "body", "body", "body"])
  assert.deepEqual(plan.segments[0], { start: 11.88, end: 13.02, role: "hook" })
  // Three spoken runs, each padded by 0.12 s; the 1.3 s pauses are gone.
  assert.deepEqual(plan.segments.slice(1).map((x) => [x.start, x.end]), [[9.88, 10.82], [11.88, 13.02], [13.88, 14.92]])
  assert.equal(plan.duration, 4.26)
  const noHook = s.planShort(words, { start: 9.5, end: 15.5 }, { ...s.SHORT_DEFAULTS, hook: false })
  assert.equal(noHook.hook, null)
  assert.equal(noHook.segments.length, 3)
  // A strong line in the first 6 s is not replayed as a cold open.
  assert.equal(s.planShort(words, { start: 9.5, end: 15.5 }).hook, null)
  const late = [...words, w("Wait,", 20, 20.3), w("what?", 20.35, 20.9)]
  assert.equal(s.planShort(late, { start: 9.5, end: 21 }).hook, "Wait, what?")
})

test("the opening line is never reused as the hook; silence-only clips stay whole", () => {
  const plan = s.planShort([w("Wait", 0, 0.4), w("what?", 0.45, 1.6), w("ok.", 3, 3.4)], { start: 0, end: 4 })
  assert.equal(plan.hook, null)
  assert.deepEqual(s.planShort([], { start: 2, end: 7 }).segments, [{ start: 2, end: 7, role: "body" }])
})

test("sparse talk keeps the action between the closest lines up to the minimum", () => {
  const lines = [w("Go.", 0, 1), w("Left.", 3, 4), w("Now.", 14, 15), w("Done.", 26, 27)]
  const options = { ...s.SHORT_DEFAULTS, hook: false, minSeconds: 15 }
  const plan = s.planShort(lines, { start: 0, end: 30 }, options)
  assert.ok(plan.duration >= 15, `duration ${plan.duration}`)
  // The 2 s gap closes first, then the 10 s one; the 11 s gap stays cut.
  assert.deepEqual(plan.segments.map((g) => [g.start, g.end]), [[0, 15.12], [25.88, 27.12]])
  const one = s.planShort([w("Hi.", 5, 6)], { start: 0, end: 30 }, options)
  assert.equal(one.duration, 15)
  assert.equal(s.planShort(lines, { start: 0, end: 30 }, { ...options, minSeconds: 0 }).segments.length, 4)
})

test("captions follow the edit: words are retimed onto the new timeline", () => {
  const plan = s.planShort(words, { start: 9.5, end: 15.5 }, COLD)
  const retimed = s.retimeWords(words, plan.segments)
  assert.equal(retimed[0].word, "What")
  assert.equal(retimed[0].start, 0.12)
  assert.equal(retimed.find((x) => x.word === "Hey").start, 1.26)
  assert.equal(retimed.filter((x) => x.word === "this?").length, 2)
})

test("ffmpeg graph: one frame size, hook punch-in, blur layout, title, captions, bar, loudness", () => {
  const plan = s.planShort(words, { start: 9.5, end: 15.5 }, COLD)
  const args = s.buildShortArgs({
    input: "source.mp4", output: "out.mp4", segments: plan.segments, duration: plan.duration,
    layout: "blur", subtitles: "c.ass", title: { textFile: "t.txt", fontFile: "f.ttf" },
    hasAudio: true, fps: 59.94, source: { width: 3840, height: 2160 },
  })
  const graph = args[args.indexOf("-filter_complex") + 1]
  assert.equal((graph.match(/scale=1920:1080:flags=lanczos/g) ?? []).length, 4 + 3)
  // Each segment is its own seeked input: no whole-source decode in RAM.
  assert.deepEqual(args.slice(2, 8), ["-ss", "11.880", "-t", "1.140", "-i", "source.mp4"])
  assert.equal(args.filter((a) => a === "source.mp4").length, 4)
  assert.match(graph, /\[0:v\]setpts=PTS-STARTPTS,scale=1920:1080:flags=lanczos,crop=trunc\(iw\/1\.15/)
  assert.match(graph, /concat=n=4:v=1:a=1\[vc\]\[ac\]/)
  assert.match(graph, /\[4:v\]overlay/, "the progress bar is input 4")
  assert.match(graph, /boxblur=24:2/)
  assert.match(graph, /drawtext=fontfile=f\.ttf:textfile=t\.txt/)
  // The headline sits in the band above the 608 px picture, first 3 s only.
  assert.match(graph, /y=328-text_h\/2:enable='lt\(t,3\)':alpha='if\(lt\(t,0\.15\),t\/0\.15,if\(lt\(t,2\.7\),1,\(3-t\)\/0\.3\)\)'/)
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
  const focus = s.buildShortArgs({ input: "i", output: "o", segments: plan.segments, duration: 4, layout: "focus", subtitles: null, title: { textFile: "t.txt", fontFile: "f.ttf" }, hasAudio: false, fps: 30, source: { width: 1920, height: 1080 } })
  const g3 = focus[focus.indexOf("-filter_complex") + 1]
  assert.match(g3, /\[fgs\]crop=w=min\(iw\\,ih\):h=min\(iw\\,ih\),scale=1080:1080/)
  assert.match(g3, /boxblur=24:2/)
  assert.match(g3, /y=210-text_h\/2/, "headline centred in the 420 px band")
})

test("work frame keeps the source shape with even sides; titles wrap to two lines", () => {
  assert.deepEqual(s.workFrame({ width: 3840, height: 2160 }), { w: 1920, h: 1080 })
  assert.deepEqual(s.workFrame({ width: 1080, height: 1920 }), { w: 1080, h: 1920 })
  assert.deepEqual(s.workFrame({ width: 1366, height: 768 }), { w: 1920, h: 1080 })
  assert.equal(s.shortTitle("you guys eat this shit? seriously this is the worst thing ever"), "YOU GUYS EAT THIS\nSHIT? SERIOUSLY THIS")
  assert.ok(s.hookScore("Wait, what is this?", 2) > s.hookScore("we walked in", 2))
})

test("tones: hard cuts and a grade; only cinematic dips to black (13.62)", () => {
  const segs = [
    { start: 0, end: 2, role: "hook" },
    { start: 5, end: 9, role: "body" },
    { start: 12, end: 15, role: "body" },
  ]
  for (const tone of ["hype", "funny", "emotional"]) assert.equal(s.overlapFor(segs, tone), 0)
  assert.equal(s.overlapFor(segs, "cinematic"), 0.3)
  assert.equal(s.editedDuration(segs, 0.25), 8.5)
  const args = s.buildShortArgs({
    input: "src.mp4", output: "o.mp4", segments: segs, duration: 9, layout: "blur", subtitles: null, title: null,
    hasAudio: true, fps: 30, source: { width: 1920, height: 1080 }, tone: "hype",
    music: { file: "C:/m/hype-a.mp3", volume: 0.22 },
  })
  const g = args[args.indexOf("-filter_complex") + 1]
  assert.doesNotMatch(g, /xfade|acrossfade|color=white/)
  assert.match(g, /concat=n=3:v=1:a=1\[vc\]\[ac\]/)
  assert.match(g, /\[vc\]eq=saturation=1\.15:contrast=1\.05\[vg\]/)
  const cine = s.buildShortArgs({
    input: "src.mp4", output: "o.mp4", segments: segs, duration: 8.4, layout: "blur", subtitles: null, title: null,
    hasAudio: true, fps: 30, source: { width: 1920, height: 1080 }, tone: "cinematic",
  })
  const gc = cine[cine.indexOf("-filter_complex") + 1]
  assert.match(gc, /\[v0\]\[v1\]xfade=transition=fadeblack:duration=0\.300:offset=1\.700\[x1\]/)
  assert.match(gc, /\[a0\]\[a1\]acrossfade=d=0\.300\[y1\]/)
  // Music is input 4 (3 segments + the bar), looped, ducked under the voice.
  assert.deepEqual(args.slice(args.indexOf("-stream_loop"), args.indexOf("-stream_loop") + 4), ["-stream_loop", "-1", "-i", "C:/m/hype-a.mp3"])
  assert.match(g, /\[4:a\]aformat/)
  assert.match(g, /sidechaincompress/)
  assert.match(g, /\[mix\]loudnorm=I=-14/)
  const words = [{ word: "a", start: 5.5, end: 5.8 }, { word: "b", start: 12.2, end: 12.5 }]
  assert.deepEqual(s.retimeWords(words, segs, 0.25).map((w) => w.start), [2.25, 5.7])
  assert.equal(s.toneFor([{ word: "haha", start: 0, end: 1 }], [0.1], 5), "funny")
  assert.equal(s.toneFor([], [0.5, 0.6], 2), "hype")
  assert.equal(s.toneFor([], [0.05], 10), "emotional")
})

test("best moments: strong lines and loud action, story order, about a minute", () => {
  const words = []
  for (let i = 0; i < 40; i++) {
    const t = i * 5
    words.push({ word: i % 7 === 0 ? "Wait," : "We", start: t, end: t + 0.4 }, { word: i % 7 === 0 ? "what?" : "go.", start: t + 0.5, end: t + 1.6 })
  }
  const energy = Array.from({ length: 200 }, (_, t) => (t % 23 === 11 ? 0.9 : 0.1))
  const plan = s.planBestOf(words, energy, 200)
  assert.equal(plan.segments[0].role, "hook")
  assert.equal(plan.hook, "Wait, what?")
  const body = plan.segments.slice(1)
  assert.ok(body.every((x, i) => i === 0 || x.start >= body[i - 1].start), "story order")
  const edited = s.editedDuration(plan.segments, 0)
  assert.ok(edited >= 50 && edited <= 66, `about a minute, got ${edited}`)
  // A 10-20 s job gets a best-of of about its longest clip (13.62).
  assert.equal(s.bestOfSeconds(20), 20)
  assert.equal(s.bestOfSeconds(90), 60)
  assert.equal(s.bestOfSeconds(5), 15)
  const short = s.editedDuration(s.planBestOf(words, energy, 200, 18).segments, 0)
  assert.ok(short >= 14 && short <= 21, `about 18 s, got ${short}`)
})

test("pro edit: fillers are cut, key words get zoom punches, cuts get whooshes", () => {
  const w = (word, start, end) => ({ word, start, end })
  const words = [w("So", 0, 0.2), w("um,", 0.25, 0.6), w("this", 0.65, 0.9), w("weapon", 0.95, 1.4), w("is", 1.45, 1.6), w("INSANE!", 1.65, 2.2)]
  const plan = s.planShort(words, { start: 0, end: 3 }, { ...s.SHORT_DEFAULTS, hook: false })
  // "um," is removed: the run splits around it.
  assert.deepEqual(plan.segments.map((x) => [x.start, x.end]), [[0, 0.32], [0.53, 2.32]])
  assert.equal(s.isFiller("Uh..."), true)
  assert.equal(s.isFiller("like"), false)
  assert.equal(s.isKeyword("weapon"), true)
  assert.equal(s.isKeyword("INSANE!"), true)
  assert.equal(s.isKeyword("this"), false)
  assert.deepEqual(s.emphasisTimes(words, plan.segments), [[], [0.42]])
  const zp = s.zoomPunches([0.42, 3], { w: 1920, h: 1080 }, 60)
  assert.match(zp, /^,zoompan=z='1\+0\.1\*max\(max\(0,1-abs\(it-0\.42\)\/0\.2\),max\(0,1-abs\(it-3\.00\)\/0\.2\)\)':d=1/)
  assert.equal(s.zoomPunches([], { w: 1920, h: 1080 }, 60), "")
  assert.deepEqual(s.cutTimes([{ start: 0, end: 2 }, { start: 5, end: 8 }, { start: 9, end: 10 }], 0.25), [1.75, 4.5])
  // Whooshes only where the scene changes: not on pause or filler jump cuts.
  const cuts = [{ start: 40, end: 42 }, { start: 10, end: 13 }, { start: 13.5, end: 16 }, { start: 30, end: 33 }, { start: 50, end: 52 }]
  assert.deepEqual(s.sceneCuts(cuts, 0), [2, 7.5])
  assert.deepEqual(s.sceneCuts(cuts, 0, 3, 6), [2, 10.5])
  const args = s.buildShortArgs({
    input: "src.mp4", output: "o.mp4", segments: plan.segments, duration: 2.11, layout: "blur", subtitles: null, title: null,
    hasAudio: true, fps: 30, source: { width: 1920, height: 1080 }, tone: "funny", emphasis: s.emphasisTimes(words, plan.segments), sfxFile: "o.sfx.wav",
  })
  const g = args[args.indexOf("-filter_complex") + 1]
  assert.ok(!g.includes("anoisesrc"))
  assert.equal(args[args.lastIndexOf("-i") + 1], "o.sfx.wav")
  const sfxInput = args.filter((a) => a === "-i").length - 1
  assert.ok(g.includes(`[${sfxInput}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:2.110[sfx]`))
  const wav = s.sfxTrackWav([1, 2], 3)
  assert.equal(wav.toString("ascii", 0, 4), "RIFF")
  assert.equal(wav.length, 44 + 3 * 48000 * 4)
  assert.equal(wav.readInt16LE(44 + 1000 * 4), 0) // silence before the first whoosh
  assert.notEqual(wav.readInt16LE(44 + Math.round(0.95 * 48000) * 4), 0) // whoosh 0.15 s before the cut
  assert.deepEqual(s.sfxTrackWav([1, 2], 3), wav) // seeded: same cuts, same track
  assert.match(g, /\[pre\]\[sfx\]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14/)
  assert.match(g, /\[1:v\]setpts.*zoompan=z=/)
})

test("4K sources are pre-cut to 1080p one segment at a time (13.61)", () => {
  assert.equal(s.needsProxies({ width: 3840, height: 2160 }), true)
  assert.equal(s.needsProxies({ width: 1920, height: 1080 }), false)
  const args = s.segmentProxyArgs({ input: "source.mp4", output: "clip-c1.seg0.mp4", segment: { start: 12.5, end: 15, role: "body" }, source: { width: 3840, height: 2160 }, hasAudio: true })
  assert.deepEqual(args.slice(2, 8), ["-ss", "12.500", "-t", "2.500", "-i", "source.mp4"])
  assert.ok(args.includes("scale=1920:1080:flags=lanczos"))
  assert.equal(args[args.indexOf("-crf") + 1], "12")
  const short = s.buildShortArgs({
    input: "source.mp4", output: "o.mp4", segments: [{ start: 12.5, end: 15, role: "hook" }, { start: 20, end: 22, role: "body" }], duration: 4.5,
    layout: "blur", subtitles: null, title: null, hasAudio: true, fps: 60, source: { width: 1920, height: 1080 },
    segmentInputs: ["clip-c1.seg0.mp4", "clip-c1.seg1.mp4"],
  })
  // Pre-cut files are read whole: no seeking into the 4K source.
  assert.deepEqual(short.slice(2, 6), ["-i", "clip-c1.seg0.mp4", "-i", "clip-c1.seg1.mp4"])
  assert.ok(!short.includes("source.mp4"))
})
