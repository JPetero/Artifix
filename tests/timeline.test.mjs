import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.93: the Video Studio timeline's pure rules: clip edits,
// layout with cuts, crossfades and dips to black, what shows at a time,
// captions, ducking and split.

registerTsResolver()
const tl = await import("../lib/films/timeline.ts")
const films = await import("../lib/films/model.ts")
const { filmSchema } = await import("../lib/db/schemas.ts")

const ID = (n) => `1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c${String(n).padStart(2, "0")}`
const clip = (n, over = {}) => ({ id: ID(n), duration: 5, videoUrl: `https://m.example.com/${n}.mp4`, narrationUrl: null, ...tl.DEFAULT_CLIP_EDIT, ...over })

test("clip edits: trims rounded, a too-short end dropped, transition defaults to a dip", () => {
  assert.deepEqual(tl.parseClipEdit({ trimStart: 1.234, trimEnd: 4, transition: "fade" }), { trimStart: 1.23, trimEnd: 4, transition: "fade", still: null, speed: 1, volume: 1 })
  assert.equal(tl.parseClipEdit({ trimStart: 2, trimEnd: 2.2 }).trimEnd, null)
  assert.equal(tl.parseClipEdit({ trimStart: -3 }).trimStart, 0)
  assert.equal(tl.parseClipEdit({ transition: "wipe" }).transition, "black")
  assert.equal(tl.parseClipEdit({}).transition, "black")
})

test("captions: validated and sorted; bad ones refused", () => {
  const ok = tl.parseTexts([
    { id: ID(2), text: " Second ", start: 3, end: 5, position: "top", style: "title" },
    { id: ID(1), text: "First", start: 0, end: 2, position: "nowhere", style: "huge" },
  ])
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.value.map((t) => t.text), ["First", "Second"])
  assert.equal(ok.value[0].position, "bottom")
  assert.equal(ok.value[0].style, "caption")
  assert.equal(tl.parseTexts([{ id: ID(1), text: "x", start: 2, end: 2 }]).ok, false)
  assert.equal(tl.parseTexts([{ id: ID(1), text: "  ", start: 0, end: 1 }]).ok, false)
  assert.equal(tl.parseTexts([{ id: ID(1), text: "x", start: 0, end: 1 }, { id: ID(1), text: "y", start: 1, end: 2 }]).ok, false)
})

test("cuts place clips end to end, trims shorten them", () => {
  const { placed, total } = tl.layoutTimeline([clip(1, { transition: "cut", trimStart: 1 }), clip(2, { transition: "cut", trimEnd: 3 })])
  assert.deepEqual(placed.map((p) => [p.start, p.end, p.sourceStart]), [[0, 4, 1], [4, 7, 0]])
  assert.equal(total, 7)
  assert.equal(placed[0].dipOut, 0)
})

test("a crossfade overlaps the next clip; real lengths win", () => {
  const { placed, total } = tl.layoutTimeline([clip(1, { transition: "fade" }), clip(2)], { [ID(1)]: 4 })
  assert.equal(placed[0].end, 4)
  assert.equal(placed[0].fadeOut, tl.FADE_SECONDS)
  assert.equal(placed[1].start, 3.5)
  assert.equal(total, 8.5)
  const mid = tl.framesAt(placed, 3.75)
  assert.equal(mid.length, 2)
  assert.equal(mid.find((f) => f.clip.index === 0).opacity, 0.5)
})

test("a dip to black fades out and in at the shared edge, without overlap", () => {
  const { placed, total } = tl.layoutTimeline([clip(1), clip(2), clip(3, { transition: "cut" })])
  assert.equal(total, 15)
  assert.equal(placed[0].dipIn, 0, "nothing before the first clip")
  assert.equal(placed[0].dipOut, tl.DIP_SECONDS)
  assert.equal(placed[1].dipIn, tl.DIP_SECONDS)
  assert.equal(placed[2].dipOut, 0, "the last clip ends on its picture")
  assert.equal(tl.framesAt(placed, 4.875)[0].opacity, 0.5)
  assert.equal(tl.framesAt(placed, 5)[0].opacity, 0)
  assert.equal(tl.framesAt(placed, 2.5)[0].opacity, 1)
})

test("frames carry the source time inside the trimmed video", () => {
  const { placed } = tl.layoutTimeline([clip(1, { trimStart: 2, transition: "cut" })])
  assert.equal(tl.framesAt(placed, 1)[0].sourceTime, 3)
  assert.deepEqual(tl.framesAt(placed, 3), [], "past the end: nothing")
})

test("music ducks under narration only when asked", () => {
  const clips = [clip(1, { narrationUrl: "https://m.example.com/n.mp3", transition: "cut" }), clip(2, { transition: "cut" })]
  const { placed } = tl.layoutTimeline(clips)
  const spans = tl.narrationSpans(placed, clips, { [ID(1)]: 3 })
  assert.deepEqual(spans, [{ start: 0, end: 3 }])
  const mix = { musicVolume: 0.5, duck: true }
  assert.equal(tl.musicGainAt(mix, spans, 1), tl.DUCKED_GAIN)
  assert.equal(tl.musicGainAt(mix, spans, 4), 0.5)
  assert.equal(tl.musicGainAt({ ...mix, duck: false }, spans, 1), 0.5)
  assert.equal(tl.parseAudioMix({ musicVolume: 3 }).musicVolume, 1)
})

test("split cuts one clip into two over the same video", () => {
  const c = clip(1, { trimStart: 1, transition: "fade" })
  const { placed } = tl.layoutTimeline([c])
  const halves = tl.splitClip(c, placed[0], 2, ID(9))
  assert.deepEqual([halves[0].trimStart, halves[0].trimEnd, halves[0].transition], [1, 3, "cut"])
  assert.deepEqual([halves[1].id, halves[1].trimStart, halves[1].transition], [ID(9), 3, "fade"])
  assert.equal(tl.splitClip(c, placed[0], 0.2, ID(9)), null, "too close to the start")
})

test("the film keeps its timeline through validation and the schema", () => {
  const raw = {
    title: "x", aspect: "9:16",
    clips: [{ ...films.emptyClip(ID(1)), scene: "s", trimStart: 0.5, trimEnd: 4, transition: "fade" }],
    texts: [{ id: ID(5), text: "Hello", start: 0, end: 2, position: "top", style: "title" }],
    audio: { musicVolume: 0.2, duck: false },
  }
  const check = films.validateFilm(raw)
  assert.equal(check.ok, true)
  assert.deepEqual([check.value.clips[0].trimStart, check.value.clips[0].transition], [0.5, "fade"])
  assert.equal(check.value.texts[0].text, "Hello")
  assert.deepEqual(check.value.audio, { musicVolume: 0.2, duck: false })
  const now = new Date()
  assert.equal(filmSchema.safeParse({ ...check.value, _id: ID(7), userId: "u", createdAt: now, updatedAt: now }).success, true)
  assert.deepEqual(films.validateFilm({ ...raw, texts: undefined, audio: undefined }).value.audio, tl.DEFAULT_AUDIO_MIX)
})

test("stills: a frame with motion plays without a video (13.95)", () => {
  const still = clip(1, { videoUrl: null, frameUrl: "https://m.example.com/f.png", still: "zoom-in", duration: 4, transition: "cut" })
  assert.equal(tl.isPlayable(still), true)
  assert.equal(tl.isStill(still), true)
  assert.equal(tl.isPlayable({ ...still, still: null }), false, "a frame alone does not play")
  assert.equal(tl.isStill({ ...still, videoUrl: "v.mp4" }), false, "a video wins over the still")
  const { total } = tl.layoutTimeline([still, clip(2, { transition: "cut" })])
  assert.equal(total, 9)
  assert.deepEqual(tl.stillTransform("zoom-in", 0), { scale: 1, x: 0 })
  assert.equal(tl.stillTransform("zoom-in", 1).scale, 1 + tl.STILL_ZOOM)
  assert.equal(tl.stillTransform("zoom-out", 1).scale, 1)
  const left = [0, 1].map((p) => tl.stillTransform("pan-left", p).x)
  assert.ok(left[0] > 0 && left[1] < 0 && Math.abs(left[0] + left[1]) < 1e-9, "pans across and back by the same margin")
  assert.ok(left[0] <= tl.STILL_ZOOM / 2 / (1 + tl.STILL_ZOOM) + 1e-9, "never shows past the zoomed edge")
  assert.equal(tl.parseClipEdit({ still: "spin" }).still, null)
})

test("the film flow skips the video step for a still clip", () => {
  const base = { ...films.emptyClip(ID(1)), scene: "s", frameUrl: "https://m.example.com/f.png" }
  assert.deepEqual(films.nextFlowStep({ clips: [base] }), { index: 0, kind: "video" })
  assert.equal(films.nextFlowStep({ clips: [{ ...base, still: "pan-left" }] }), null)
  assert.equal(films.flowStepsLeft({ clips: [{ ...base, still: "pan-left" }] }), 0)
  assert.equal(films.playableClips({ clips: [{ ...base, still: "pan-left" }] }).length, 1)
})

test("colour grade: clamped, filters and warmth wash (13.97)", () => {
  assert.deepEqual(tl.parseGrade({ brightness: 9, contrast: 0.1, saturation: -1, warmth: 0.333 }), { brightness: 1.5, contrast: 0.5, saturation: 0, warmth: 0.33 })
  assert.deepEqual(tl.parseGrade("x"), tl.DEFAULT_GRADE)
  assert.equal(tl.gradeFilter(tl.DEFAULT_GRADE), "none")
  assert.equal(tl.isNeutralGrade(tl.DEFAULT_GRADE), true)
  assert.equal(tl.gradeFilter({ brightness: 1.1, contrast: 1, saturation: 0, warmth: 0 }), "brightness(1.1) saturate(0)")
  assert.equal(tl.warmthWash(tl.DEFAULT_GRADE), null)
  assert.deepEqual(tl.warmthWash({ ...tl.DEFAULT_GRADE, warmth: 1 }), { color: "rgb(255,140,40)", alpha: 0.25 })
  assert.equal(tl.warmthWash({ ...tl.DEFAULT_GRADE, warmth: -0.5 }).color, "rgb(40,120,255)")
  for (const look of tl.GRADE_LOOKS) assert.deepEqual(tl.parseGrade(look.grade), look.grade, look.id)
  const film = films.validateFilm({ title: "x", aspect: "9:16", clips: [], grade: { brightness: 1.2 } })
  assert.equal(film.value.grade.brightness, 1.2)
  assert.equal(film.value.grade.warmth, 0)
})

test("drag to trim holds the clip inside its video (13.97)", () => {
  const c = { trimStart: 1, trimEnd: null }
  assert.deepEqual(tl.dragTrim(c, "start", 0.5, 5), { trimStart: 1.5, trimEnd: null })
  assert.deepEqual(tl.dragTrim(c, "start", -3, 5), { trimStart: 0, trimEnd: null })
  assert.deepEqual(tl.dragTrim(c, "start", 9, 5), { trimStart: 4.5, trimEnd: null }, "keeps half a second")
  assert.deepEqual(tl.dragTrim(c, "end", -1, 5), { trimStart: 1, trimEnd: 4 })
  assert.deepEqual(tl.dragTrim({ trimStart: 1, trimEnd: 4 }, "end", 3, 5), { trimStart: 1, trimEnd: null }, "back to the video's end")
  assert.deepEqual(tl.dragTrim(c, "end", -9, 5), { trimStart: 1, trimEnd: 1.5 })
})

test("made-for platforms: 9:16 only, captions kept to the safe area (13.98)", async () => {
  const pf = await import("../lib/films/platforms.ts")
  assert.deepEqual(pf.safeZone("tiktok"), { top: 0.1, bottom: 0.24, right: 0.14 })
  assert.equal(pf.safeZone(null).bottom, 0.08)
  for (const id of pf.FILM_PLATFORMS) assert.ok(pf.PLATFORM_LABELS[id])
  const base = { title: "x", clips: [] }
  assert.equal(films.validateFilm({ ...base, aspect: "9:16", platform: "reels" }).value.platform, "reels")
  assert.equal(films.validateFilm({ ...base, aspect: "16:9", platform: "reels" }).value.platform, null, "only vertical films")
  assert.equal(films.validateFilm({ ...base, aspect: "9:16", platform: "myspace" }).value.platform, null)
})

test("slide, zoom and whip overlap the next clip and move both pictures", () => {
  for (const kind of ["slide", "zoom", "whip"]) assert.equal(tl.parseClipEdit({ transition: kind }).transition, kind)
  const { placed, total } = tl.layoutTimeline([clip(1, { transition: "slide" }), clip(2, { transition: "whip" }), clip(3)])
  assert.equal(placed[0].fadeOut, 0.5)
  assert.equal(placed[1].fadeIn, 0.5)
  assert.equal(placed[1].fadeOut, 0.3)
  assert.equal(placed[2].inTransition, "whip")
  assert.equal(total, 15 - 0.5 - 0.3)

  // Halfway through the slide: the first clip half out to the left, the
  // second half in from the right, both fully opaque.
  const mid = tl.framesAt(placed, 4.75)
  const [out, into] = [mid.find((f) => f.clip.index === 0), mid.find((f) => f.clip.index === 1)]
  assert.equal(out.motion.x, -0.5)
  assert.equal(into.motion.x, 0.5)
  assert.equal(out.opacity, 1)
  assert.equal(into.opacity, 1)
  // Outside a transition nothing moves.
  assert.deepEqual(tl.framesAt(placed, 2)[0].motion, { x: 0, scale: 1, blur: 0 })
  // The whip blurs at its middle.
  const whip = tl.framesAt(placed, placed[1].end - 0.15).find((f) => f.clip.index === 1)
  assert.ok(whip.motion.blur > 30)

  const zoomed = tl.layoutTimeline([clip(1, { transition: "zoom" }), clip(2)]).placed
  const z = tl.framesAt(zoomed, 4.75).find((f) => f.clip.index === 0)
  assert.equal(z.motion.scale, 1.3)
  assert.equal(z.opacity, 0.5)
})

test("word by word: the spoken word follows the caption's time by word length", () => {
  const text = { text: "I am here now", start: 10, end: 12 }
  // weights 2,3,5,4 of 14
  assert.equal(tl.spokenWord(text, 9.9), -1)
  assert.equal(tl.spokenWord(text, 10), 0)
  assert.equal(tl.spokenWord(text, 10 + (2 / 14) * 2 + 0.01), 1)
  assert.equal(tl.spokenWord(text, 11.3), 2)
  assert.equal(tl.spokenWord(text, 11.99), 3)
  assert.equal(tl.spokenWord(text, 12.5), 3)
  assert.equal(tl.spokenWord({ text: " ", start: 0, end: 1 }, 0.5), -1)
  const parsed = tl.parseTexts([{ id: ID(1), text: "Hi", start: 0, end: 1, position: "bottom", style: "words" }])
  assert.ok(parsed.ok)
  assert.equal(parsed.value[0].style, "words")
})

test("filmstrip: eight frames across the video; the trimmed part keeps its own", () => {
  const times = tl.stripTimes(8)
  assert.deepEqual(times, [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5])
  assert.deepEqual(tl.stripTimes(0), [])
  assert.deepEqual(tl.stripInRange(times, 0, 8), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(tl.stripInRange(times, 2, 4.6), [2, 3, 4])
  // Shorter than one sample: the nearest frame.
  assert.deepEqual(tl.stripInRange(times, 5.6, 5.9), [5])
  assert.deepEqual(tl.stripInRange([], 0, 1), [])
})


test("clip speed: film time is video time over speed, everywhere (13.119)", () => {
  assert.equal(tl.parseClipEdit({ speed: 2 }).speed, 2)
  assert.equal(tl.parseClipEdit({ speed: 3 }).speed, 1)
  assert.equal(tl.parseClipEdit({}).speed, 1)
  assert.equal(tl.speedOf({}), 1)
  // 4 s of video (1–5) at 2x plays 2 s; at 0.5x a 3 s clip plays 6 s.
  const fast = clip(1, { trimStart: 1, speed: 2 })
  const slow = clip(2, { duration: 3, speed: 0.5, transition: "cut" })
  assert.equal(tl.clipSeconds(fast, 5), 2)
  const { placed, total } = tl.layoutTimeline([{ ...fast, transition: "cut" }, slow], { [ID(1)]: 5, [ID(2)]: 3 })
  assert.deepEqual([placed[0].start, placed[0].end, placed[0].sourceStart, placed[0].sourceEnd, placed[0].speed], [0, 2, 1, 5, 2])
  assert.deepEqual([placed[1].start, placed[1].end, placed[1].sourceEnd], [2, 8, 3])
  assert.equal(total, 8)
  // Halfway through each clip, the video is halfway through its part.
  assert.equal(tl.framesAt(placed, 1)[0].sourceTime, 3)
  assert.equal(tl.framesAt(placed, 5)[0].sourceTime, 1.5)
  // Split at film 1 s of the fast clip cuts its video at 3 s.
  const [a, b] = tl.splitClip({ ...fast }, placed[0], 1, "new")
  assert.deepEqual([a.trimEnd, b.trimStart, b.speed], [3, 3, 2])
  assert.equal(tl.splitClip({ ...fast }, placed[0], 0.2, "x"), null)
  // Dragging an edge 1 s of film moves a 2x clip's trim by 2 s of video.
  assert.equal(tl.dragTrim({ trimStart: 1, trimEnd: null, speed: 2 }, "start", 1, 5).trimStart, 3)
  // A still ignores speed.
  const still = clip(3, { videoUrl: null, frameUrl: "https://m.example.com/f.png", still: "zoom-in", duration: 4, speed: 2 })
  assert.equal(tl.clipSeconds(still), 4)
})


test("clip sound: 0 (mute) to 2, in steps of 5% (13.122)", () => {
  assert.equal(tl.parseClipEdit({ volume: 0 }).volume, 0)
  assert.equal(tl.parseClipEdit({ volume: 0.333 }).volume, 0.35)
  assert.equal(tl.parseClipEdit({ volume: 9 }).volume, 2)
  assert.equal(tl.parseClipEdit({ volume: -1 }).volume, 0)
  assert.equal(tl.parseClipEdit({ volume: "loud" }).volume, 1)
  assert.equal(tl.parseClipEdit({}).volume, 1)
})

test("caption entrances: pop, fade and rise over 0.3 s (13.124)", () => {
  const base = { start: 2, end: 6 }
  assert.deepEqual(tl.textMotion(base, 2), { alpha: 1, scale: 1, rise: 0 })
  const pop = { ...base, animation: "pop" }
  assert.equal(tl.textMotion(pop, 2).alpha, 0)
  assert.ok(Math.abs(tl.textMotion(pop, 2).scale - 0.6) < 1e-9)
  assert.ok(tl.textMotion(pop, 2.2).scale > 1, "overshoots")
  assert.deepEqual(tl.textMotion(pop, 3), { alpha: 1, scale: 1, rise: 0 })
  const rise = { ...base, animation: "rise" }
  assert.equal(tl.textMotion(rise, 2).rise, 0.04)
  assert.equal(tl.textMotion(rise, 2.3).rise, 0)
  const fade = { ...base, animation: "fade" }
  assert.equal(tl.textMotion(fade, 4).alpha, 1)
  assert.ok(tl.textMotion(fade, 5.9).alpha < 0.6, "fades out")
  // A very short caption keeps its entrance inside it.
  assert.equal(tl.textMotion({ start: 0, end: 0.2, animation: "rise" }, 0.1).rise, 0)
  const parsed = tl.parseTexts([
    { id: ID(1), text: "A", start: 0, end: 1, position: "bottom", style: "title", animation: "pop" },
    { id: ID(2), text: "B", start: 1, end: 2, position: "bottom", style: "title", animation: "spin" },
    { id: ID(3), text: "C", start: 2, end: 3, position: "bottom", style: "title", animation: "none" },
  ])
  assert.ok(parsed.ok)
  assert.deepEqual(parsed.value.map((t) => t.animation), ["pop", undefined, undefined])
})

test("freeze frames hold still (13.125)", () => {
  assert.deepEqual(tl.stillTransform("hold", 0.7), { scale: 1, x: 0 })
  assert.equal(tl.parseClipEdit({ still: "hold" }).still, "hold")
  const hold = clip(9, { videoUrl: null, frameUrl: "https://m.example.com/f.png", still: "hold", duration: 2, transition: "cut" })
  assert.ok(tl.isPlayable(hold) && tl.isStill(hold))
  assert.equal(tl.clipSeconds(hold), 2)
})

test("logo: parsed and clamped, placed in its corner inside the safe area (13.129)", () => {
  assert.equal(tl.parseLogo(null), null)
  assert.equal(tl.parseLogo({ url: "" }), null)
  assert.deepEqual(tl.parseLogo({ url: "https://m.example.com/l.png" }), { url: "https://m.example.com/l.png", corner: "top-right", size: 0.16, opacity: 0.9 })
  assert.deepEqual(tl.parseLogo({ url: "u", corner: "middle", size: 2, opacity: 0 }), { url: "u", corner: "top-right", size: 0.3, opacity: 0.2 })
  const frame = { width: 1080, height: 1920 }
  const image = { width: 400, height: 200 }
  // 16% of 1080 = 173 wide, half as tall; 32 px margin.
  assert.deepEqual(tl.logoRect(frame, image, { corner: "top-left", size: 0.16 }), { x: 32, y: 32, width: 173, height: 87 })
  assert.deepEqual(tl.logoRect(frame, image, { corner: "bottom-right", size: 0.16 }), { x: 1080 - 32 - 173, y: 1920 - 32 - 87, width: 173, height: 87 })
  // TikTok: clear of the right-hand buttons and the bottom UI.
  const zone = { top: 0.1, right: 0.15, bottom: 0.2 }
  const r = tl.logoRect(frame, image, { corner: "bottom-right", size: 0.16 }, zone)
  assert.ok(r.x + r.width <= 1080 * 0.85 && r.y + r.height <= 1920 * 0.8)
  assert.ok(tl.logoRect(frame, image, { corner: "top-left", size: 0.16 }, zone).y >= 192)
})

test("a film keeps its logo through validation", () => {
  const film = { title: "T", aspect: "9:16", clips: [], logo: { url: "https://m.example.com/l.png", corner: "bottom-left", size: 0.2, opacity: 0.5 } }
  const checked = films.validateFilm(film)
  assert.ok(checked.ok)
  assert.equal(checked.value.logo.corner, "bottom-left")
  assert.equal(films.validateFilm({ ...film, logo: null }).value.logo, null)
})

test("caption colour and font: stored when not the default, junk dropped (13.130)", () => {
  const parsed = tl.parseTexts([
    { id: ID(1), text: "A", start: 0, end: 1, position: "bottom", style: "title", color: "yellow", font: "serif" },
    { id: ID(2), text: "B", start: 1, end: 2, position: "bottom", style: "title", color: "plaid", font: "comic" },
    { id: ID(3), text: "C", start: 2, end: 3, position: "bottom", style: "title", color: "white", font: "sans" },
  ])
  assert.ok(parsed.ok)
  assert.deepEqual(parsed.value.map((t) => [t.color, t.font]), [["yellow", "serif"], [undefined, undefined], [undefined, undefined]])
  assert.equal(tl.spokenColor("yellow"), "#ffffff")
  assert.equal(tl.spokenColor(undefined), "#ffd84d")
  assert.match(tl.TEXT_COLORS.black.outline, /255/)
})

test("picture in picture: parsed, placed in its corner, shown in its stretch (13.134)", () => {
  const ok = { id: ID(1), url: "https://m.example.com/p.mp4", kind: "video", start: 1, end: 3, corner: "top-left", size: 0.3, shape: "circle", sound: true }
  const pips = tl.parsePips([
    ok,
    { ...ok, id: ID(2), end: 1.2 },                     // too short
    { ...ok, id: ID(3), kind: "gif" },                  // bad kind
    { ...ok, id: ID(4), kind: "image", sound: true, size: 9, corner: "middle", start: 0.5 },
  ])
  assert.deepEqual(pips.map((p) => p.id), [ID(4), ID(1)])
  assert.deepEqual([pips[0].sound, pips[0].size, pips[0].corner, pips[0].shape], [false, 0.6, "bottom-right", "circle"])
  assert.equal(tl.parsePips(Array.from({ length: 20 }, (_, i) => ({ ...ok, id: ID(10 + i) }))).length, tl.MAX_PIPS)
  // A circle is square; a rectangle keeps the media's shape; even pixels.
  const frame = { width: 1080, height: 1920 }
  assert.deepEqual(tl.pipRect(frame, { width: 1920, height: 1080 }, { corner: "top-left", size: 0.3, shape: "circle" }), { x: 43, y: 43, width: 324, height: 324 })
  const rect = tl.pipRect(frame, { width: 1920, height: 1080 }, { corner: "bottom-right", size: 0.3, shape: "rect" })
  assert.deepEqual([rect.width, rect.height, rect.x + rect.width, rect.y + rect.height], [324, 182, 1080 - 43, 1920 - 43])
  assert.deepEqual(tl.pipsAt(pips, 2).map((p) => p.id), [ID(4), ID(1)])
  assert.deepEqual(tl.pipsAt(pips, 0.7).map((p) => p.id), [ID(4)])
  assert.deepEqual(tl.pipsAt(pips, 3), [])
  // A film keeps its items through validation.
  const checked = films.validateFilm({ title: "T", aspect: "9:16", clips: [], pip: [ok] })
  assert.ok(checked.ok)
  assert.equal(checked.value.pip[0].shape, "circle")
})

test("music fades in and out, with ducking (13.138)", () => {
  const mix = tl.parseAudioMix({ musicVolume: 0.4, duck: true, fadeIn: 2, fadeOut: 9 })
  assert.deepEqual(mix, { musicVolume: 0.4, duck: true, fadeIn: 2, fadeOut: 5 })
  assert.deepEqual(tl.parseAudioMix({ musicVolume: 0.4 }), { musicVolume: 0.4, duck: true })
  assert.equal(tl.musicFade(mix, 0, 20), 0)
  assert.equal(tl.musicFade(mix, 1, 20), 0.5)
  assert.equal(tl.musicFade(mix, 10, 20), 1)
  assert.equal(tl.musicFade(mix, 18, 20), 0.4)
  assert.equal(tl.musicGainAt(mix, [], 1, 20), 0.2)
  assert.equal(tl.musicGainAt(mix, [{ start: 0, end: 5 }], 1, 20), tl.DUCKED_GAIN * 0.5)
  // Without a known length (old callers) only the fade in applies.
  assert.equal(tl.musicGainAt(mix, [], 19), 0.4)
})
