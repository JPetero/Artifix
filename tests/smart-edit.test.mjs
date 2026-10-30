import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.94: captions from narration, beat detection and cutting to the beat.

registerTsResolver()
const se = await import("../lib/films/smart-edit.ts")
const tl = await import("../lib/films/timeline.ts")

const ID = (n) => `1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c${String(n).padStart(2, "0")}`
const clip = (n, over = {}) => ({ id: ID(n), duration: 5, videoUrl: "v", narrationUrl: null, narration: "", ...tl.DEFAULT_CLIP_EDIT, transition: "cut", ...over })
let next = 50
const makeId = () => ID(next++)

test("phrases break at sentences, clauses and the length cap", () => {
  assert.deepEqual(se.captionPhrases("She waited. Three long years, through rain and snow, for this night."), ["She waited.", "Three long years, through rain and snow,", "for this night."])
  for (const phrase of se.captionPhrases("word ".repeat(40))) assert.ok(phrase.length <= se.CAPTION_CHARS)
  assert.deepEqual(se.captionPhrases("   "), [])
})

test("captions follow each narrated clip, timed by characters", () => {
  const clips = [clip(1, { narration: "Hi there. How are you today?", narrationUrl: "n" }), clip(2), clip(3, { narration: "Bye.", narrationUrl: "n" })]
  const { placed } = tl.layoutTimeline(clips)
  const caps = se.captionsFromNarration(placed, clips, { [ID(1)]: 3, [ID(3)]: 1 }, makeId)
  assert.deepEqual(caps.map((c) => c.text), ["Hi there.", "How are you today?", "Bye."])
  assert.equal(caps[0].start, 0)
  assert.equal(caps[1].end, 3, "the line's captions fill the voice's length")
  assert.ok(caps[1].end - caps[1].start > caps[0].end - caps[0].start, "longer phrase, longer on screen")
  assert.deepEqual([caps[2].start, caps[2].end], [10, 11])
  assert.equal(tl.parseTexts(caps).ok, true, "valid for the text track")
})

test("fresh captions replace overlapping captions only", () => {
  const old = [
    { id: ID(1), text: "old", start: 0.5, end: 1.5, position: "bottom", style: "caption" },
    { id: ID(2), text: "TITLE", start: 0, end: 2, position: "center", style: "title" },
    { id: ID(3), text: "later", start: 8, end: 9, position: "bottom", style: "caption" },
  ]
  const fresh = [{ id: ID(4), text: "new", start: 0, end: 2, position: "bottom", style: "caption" }]
  assert.deepEqual(se.mergeCaptions(old, fresh).map((t) => t.text), ["TITLE", "new", "later"])
})

function clickTrack(bpm, seconds, rate = 22050) {
  const samples = new Float32Array(seconds * rate)
  const every = (60 / bpm) * rate
  for (let beat = 0; beat * every < samples.length; beat++) {
    const start = Math.round(beat * every)
    for (let i = 0; i < 400 && start + i < samples.length; i++) samples[start + i] = Math.sin(i / 3) * Math.exp(-i / 80)
  }
  // a little noise floor
  for (let i = 0; i < samples.length; i++) samples[i] += (((i * 7919) % 100) / 100 - 0.5) * 0.01
  return samples
}

test("beats are found on a 120 BPM click track", () => {
  const beats = se.detectBeats(clickTrack(120, 8), 22050)
  assert.ok(beats.length >= 14 && beats.length <= 17, `found ${beats.length}`)
  for (const beat of beats) {
    const off = Math.abs(beat - Math.round(beat * 2) / 2)
    assert.ok(off < 0.06, `beat at ${beat} is near a half-second`)
  }
  assert.equal(se.tempoOf(beats), 120)
  assert.deepEqual(se.detectBeats(new Float32Array(100), 22050), [])
})

test("clips are trimmed so cuts land on the nearest beat", () => {
  const beats = [1, 2, 3, 4.5, 6, 7.5, 9]
  const fitted = se.fitToBeats([clip(1), clip(2), clip(3)], beats)
  const { placed } = tl.layoutTimeline(fitted)
  assert.deepEqual(placed.map((p) => p.end).slice(0, 2), [4.5, 9], "5 → 4.5, then 9.5 → 9")
  assert.equal(fitted[2].trimEnd, null, "the last clip keeps its end")
  const none = se.fitToBeats([clip(1), clip(2)], [20])
  assert.equal(none[0].trimEnd, null, "no beat in reach: unchanged")
})

test("waveform peaks are normalised per bucket", () => {
  const samples = new Float32Array(1000)
  for (let i = 0; i < 500; i++) samples[i] = 0.25 * Math.sin(i)
  for (let i = 500; i < 1000; i++) samples[i] = 0.5 * Math.sin(i)
  const peaks = se.waveformPeaks(samples, 4)
  assert.equal(peaks.length, 4)
  assert.ok(peaks[3] === 1 && peaks[0] < 0.6 && peaks[0] > 0.4)
  assert.deepEqual(se.waveformPeaks(new Float32Array(10), 2), [0, 0])
  assert.deepEqual(se.waveformPeaks(new Float32Array(0), 5), [])
})

test("word-by-word captions from narration replace plain ones in the same stretch", () => {
  const clips = [{ id: "a", duration: 5, trimStart: 0, trimEnd: null, transition: "cut", still: null, narration: "Hello there friend." }]
  const { placed } = tl.layoutTimeline(clips)
  let n = 0
  const words = se.captionsFromNarration(placed, clips, { a: 2 }, () => `w${n++}`, "words")
  assert.ok(words.length && words.every((t) => t.style === "words"))
  const plain = [{ id: "p", text: "Old", start: 0, end: 1, position: "bottom", style: "caption" }]
  const merged = se.mergeCaptions(plain, words)
  assert.ok(!merged.some((t) => t.id === "p"))
  assert.equal(se.mergeCaptions(words, plain.map((t) => ({ ...t, start: 0.5 }))).filter((t) => t.style === "words").length, 0)
})

test("caption style presets restyle every caption, titles stay (13.131)", () => {
  const texts = [
    { id: "t", text: "Title", start: 0, end: 2, position: "center", style: "title", color: "red" },
    { id: "a", text: "Hello", start: 2, end: 3, position: "bottom", style: "caption", color: "cyan", font: "mono", animation: "rise" },
    { id: "b", text: "Next", start: 3, end: 4, position: "top", style: "label" },
  ]
  const byId = (list) => Object.fromEntries(list.map((t) => [t.id, t]))
  const tiktok = byId(se.applyCaptionPreset(texts, se.CAPTION_PRESETS.find((p) => p.id === "tiktok")))
  assert.deepEqual(tiktok.t, texts[0])
  assert.deepEqual([tiktok.a.style, tiktok.a.font, tiktok.a.animation, tiktok.a.color], ["words", "condensed", "pop", undefined])
  assert.equal(tiktok.b.position, "top", "keeps its place and text")
  const minimal = byId(se.applyCaptionPreset(texts, se.CAPTION_PRESETS.find((p) => p.id === "minimal")))
  assert.deepEqual(Object.keys(minimal.a).sort(), ["end", "id", "position", "start", "style", "text"])
  const ids = se.CAPTION_PRESETS.map((p) => p.id)
  assert.equal(new Set(ids).size, ids.length)
  // Every preset is a valid caption once parsed.
  for (const preset of se.CAPTION_PRESETS) {
    const [styled] = se.applyCaptionPreset([texts[1]], preset)
    const parsed = tl.parseTexts([{ ...styled, id: "1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c01" }])
    assert.ok(parsed.ok && parsed.value[0].style === preset.look.style, preset.id)
  }
})

test("cut to the beat and speech captions follow clip speed (13.133)", () => {
  const base = { duration: 6, trimStart: 0, trimEnd: null, transition: "cut", still: null, volume: 1, videoUrl: "v", frameUrl: null, narrationUrl: null }
  // A 6 s video at 2x plays 3 s; a beat at 2.5 s cuts its video at 5 s.
  const fast = { ...base, id: "a", speed: 2 }
  const next = { ...base, id: "b", speed: 1 }
  const [cut] = se.fitToBeats([fast, next], [2.5], { a: 6, b: 6 })
  assert.equal(cut.trimEnd, 5)
  const { placed } = tl.layoutTimeline([cut, next], { a: 6, b: 6 })
  assert.equal(placed[0].end, 2.5)
  // A word said 4 s into the 2x video shows 2 s into the film.
  const caps = se.captionsFromSpeech(placed, { a: [{ start: 4, end: 4.4, word: "Now" }] }, () => "c")
  assert.deepEqual([caps[0].start, caps[0].text], [2, "Now"])
})

test("title cards: at the start everything after moves later; at the end nothing moves (13.139)", () => {
  const film = {
    clips: ["a", "b"],
    texts: [{ id: "x", text: "Hi", start: 1, end: 2, position: "bottom", style: "caption" }],
    pip: [{ id: "p", start: 4, end: 5 }],
  }
  const title = { id: "t", text: "My film", start: 0, end: 0, position: "center", style: "title", animation: "pop" }
  const opening = se.withTitleCard(film, { clip: "card", title }, "start", 10)
  assert.deepEqual(opening.clips, ["card", "a", "b"])
  assert.deepEqual(opening.texts.map((t) => [t.id, t.start, t.end]), [["t", 0, 3], ["x", 4, 5]])
  assert.deepEqual(opening.pip.map((p) => [p.start, p.end]), [[7, 8]])
  const closing = se.withTitleCard(film, { clip: "card", title }, "end", 10)
  assert.deepEqual(closing.clips, ["a", "b", "card"])
  assert.deepEqual(closing.texts.map((t) => [t.id, t.start, t.end]), [["x", 1, 2], ["t", 10, 13]])
  assert.deepEqual(closing.pip, film.pip)
  assert.equal(film.texts[0].start, 1, "the film itself is untouched")
  for (const look of Object.values(se.TITLE_CARD_BACKGROUNDS)) assert.match(look.from, /^#[0-9a-f]{6}$/)
})
