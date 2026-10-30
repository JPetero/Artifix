import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.127: voiceover takes as trimmed mono WAV.

registerTsResolver()
const wav = await import("../lib/films/wav.ts")

const tone = (rate, seconds, at, length) => {
  const out = new Float32Array(Math.round(rate * seconds))
  for (let i = Math.round(at * rate); i < Math.round((at + length) * rate); i++) out[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / rate)
  return out
}

test("a WAV header FFmpeg reads: mono 16-bit at the given rate", (t) => {
  const samples = tone(24000, 1, 0, 1)
  const bytes = new Uint8Array(wav.encodeWav(samples, 24000))
  assert.equal(bytes.length, 44 + 48000)
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), "RIFF")
  assert.equal(String.fromCharCode(...bytes.slice(8, 12)), "WAVE")
  const view = new DataView(bytes.buffer)
  assert.deepEqual([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)], [1, 24000, 16])
  // Clipping is held at the limits.
  const loud = new DataView(wav.encodeWav(new Float32Array([2, -2]), 8000))
  assert.deepEqual([loud.getInt16(44, true), loud.getInt16(46, true)], [32767, -32768])
  if (spawnSync("ffprobe", ["-version"]).status !== 0) return t.skip("ffprobe not installed")
  const dir = mkdtempSync(join(tmpdir(), "artifix-wav-"))
  writeFileSync(join(dir, "v.wav"), bytes)
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels:format=duration", "-of", "csv=p=0", join(dir, "v.wav")], { encoding: "utf8" })
  assert.match(probe.stdout, /pcm_s16le,24000,1/)
  assert.match(probe.stdout, /1\.0+/)
})

test("silence before and after the voice is trimmed, with a little kept", () => {
  const rate = 8000
  const take = tone(rate, 5, 1.5, 2) // voice from 1.5 s to 3.5 s
  const trimmed = wav.trimSilence(take, rate)
  const seconds = trimmed.length / rate
  assert.ok(seconds > 2.2 && seconds < 2.4, String(seconds))
  assert.equal(wav.trimSilence(new Float32Array(rate), rate).length, 0)
  assert.equal(wav.trimSilence(tone(rate, 1, 0, 1), rate).length, rate)
})
