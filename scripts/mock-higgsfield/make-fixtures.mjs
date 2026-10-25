#!/usr/bin/env node
/**
 * Regenerates the mock Higgsfield media fixtures in tests/fixtures/mock-media/.
 * Dev tooling only: the committed fixtures are what the mock serves, so this
 * runs only when they need to change.
 *
 *   node scripts/mock-higgsfield/make-fixtures.mjs [--wav-only]
 *     [--playwright <dir that contains node_modules/playwright-core>]
 *     [--browser <path to msedge.exe or chrome.exe>]
 *
 * - sample.wav: 1 s, 16 kHz, mono, 16-bit PCM sine tone, written in plain Node.
 * - sample.mp4 (320x180), sample-portrait.mp4 (180x320), sample-square.mp4
 *   (240x240): about 2 s of a canvas animation recorded by a Chromium browser
 *   (Microsoft Edge by default) with MediaRecorder as "video/mp4;codecs=avc1",
 *   i.e. real H.264 in an MP4 container (fragmented, which every browser plays).
 *   playwright-core is not a project dependency: point --playwright (or
 *   PLAYWRIGHT_CORE_DIR) at any directory where it is installed.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const OUT = fileURLToPath(
  new URL("../../tests/fixtures/mock-media/", import.meta.url)
)

const { values } = parseArgs({
  options: {
    "wav-only": { type: "boolean", default: false },
    playwright: { type: "string", default: process.env.PLAYWRIGHT_CORE_DIR },
    browser: { type: "string", default: process.env.MOCK_HF_BROWSER },
  },
})

mkdirSync(OUT, { recursive: true })

/** A mono 16-bit PCM WAV file holding `seconds` of a faded sine tone. */
function sineWav({ seconds = 1, rate = 16_000, hz = 440 } = {}) {
  const samples = Math.round(seconds * rate)
  const data = Buffer.alloc(samples * 2)
  const fade = Math.round(rate * 0.05)
  for (let i = 0; i < samples; i++) {
    const envelope = Math.min(1, i / fade, (samples - 1 - i) / fade)
    const value = Math.sin((2 * Math.PI * hz * i) / rate) * 0.4 * envelope
    data.writeInt16LE(Math.round(value * 32767), i * 2)
  }
  const header = Buffer.alloc(44)
  header.write("RIFF", 0, "latin1")
  header.writeUInt32LE(36 + data.length, 4)
  header.write("WAVE", 8, "latin1")
  header.write("fmt ", 12, "latin1")
  header.writeUInt32LE(16, 16) // fmt chunk size
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28) // byte rate
  header.writeUInt16LE(2, 32) // block align
  header.writeUInt16LE(16, 34) // bits per sample
  header.write("data", 36, "latin1")
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

writeFileSync(join(OUT, "sample.wav"), sineWav())
console.log("wrote sample.wav")

if (!values["wav-only"]) await recordVideos()

function loadPlaywright() {
  const bases = [values.playwright, process.cwd()].filter(Boolean)
  for (const base of bases) {
    try {
      const require = createRequire(join(base, "noop.js"))
      return require("playwright-core")
    } catch {
      // try the next base
    }
  }
  throw new Error(
    "playwright-core not found: pass --playwright <dir> (or PLAYWRIGHT_CORE_DIR) pointing at a directory where it is installed"
  )
}

function findBrowser() {
  const candidates = [
    values.browser,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
  ].filter(Boolean)
  const found = candidates.find((path) => existsSync(path))
  if (!found)
    throw new Error("No Chromium browser found: pass --browser <path>")
  return found
}

async function recordVideos() {
  const { chromium } = loadPlaywright()
  const browser = await chromium.launch({
    executablePath: findBrowser(),
    headless: true,
  })
  try {
    const page = await browser.newPage()
    await page.setContent("<!doctype html><title>fixtures</title>")
    const variants = [
      { file: "sample.mp4", width: 320, height: 180 },
      { file: "sample-portrait.mp4", width: 180, height: 320 },
      { file: "sample-square.mp4", width: 240, height: 240 },
    ]
    for (const variant of variants) {
      const result = await page.evaluate(recordInPage, variant)
      if (!result.ok) throw new Error(result.error)
      writeFileSync(
        join(OUT, variant.file),
        Buffer.from(result.base64, "base64")
      )
      console.log(`wrote ${variant.file} (${result.mimeType})`)
    }
  } finally {
    await browser.close()
  }
}

/** Runs in the browser: records ~2 s of a canvas animation as H.264 MP4. */
async function recordInPage({ width, height }) {
  const mimeType = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4;codecs=avc1",
  ].find((type) => MediaRecorder.isTypeSupported(type))
  if (!mimeType)
    return { ok: false, error: "MediaRecorder cannot record H.264 MP4" }
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  document.body.append(canvas)
  const ctx = canvas.getContext("2d")
  const recorder = new MediaRecorder(canvas.captureStream(24), {
    mimeType,
    videoBitsPerSecond: 300_000,
  })
  const chunks = []
  recorder.ondataavailable = (event) =>
    event.data.size && chunks.push(event.data)
  const stopped = new Promise((resolve) => (recorder.onstop = resolve))
  recorder.start()
  const start = performance.now()
  await new Promise((resolve) => {
    const frame = () => {
      const t = (performance.now() - start) / 1000
      const gradient = ctx.createLinearGradient(0, 0, width, height)
      gradient.addColorStop(0, `hsl(${(t * 90) % 360} 70% 45%)`)
      gradient.addColorStop(1, `hsl(${(t * 90 + 140) % 360} 70% 28%)`)
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, width, height)
      const r = Math.min(width, height) / 7
      ctx.fillStyle = "rgba(255,255,255,0.9)"
      ctx.beginPath()
      ctx.arc(
        r + ((t * 0.5 * (width - 2 * r)) % (width - 2 * r)),
        height / 2 + Math.sin(t * 4) * (height / 2 - r),
        r,
        0,
        Math.PI * 2
      )
      ctx.fill()
      if (t < 2.05) requestAnimationFrame(frame)
      else resolve()
    }
    frame()
  })
  recorder.stop()
  await stopped
  canvas.remove()
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { ok: true, mimeType: recorder.mimeType, base64: btoa(binary) }
}
