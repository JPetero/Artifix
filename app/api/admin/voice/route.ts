import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { NextResponse } from "next/server"

import { ADMIN_WRITE_LIMIT } from "@/lib/admin/guard"
import { localGpuAccess } from "@/lib/local-gpu/server"
import {
  checkText,
  checkVoiceName,
  CLIP_NAME,
  DEFAULT_SAMPLE,
  FINISHES,
  isLanguage,
  LIMITS,
  voiceConfig,
  VoiceError,
  voiceStore,
  type Finish,
} from "@/lib/local-voice/voice"
import { consumeRateLimit } from "@/lib/rate-limit"

/**
 * The voice creator (decision 13.70): admin with verified 2FA, local only
 * (the Local GPU gate). GET: status and saved voices, or ?clip=<name>.wav to
 * play a clip. POST JSON { action: "design" | "save" | "speak" | "talk" |
 * "delete" }. "talk" queues a lip-synced video of a photo speaking a line
 * (Wan 2.2 S2V in ComfyUI); GET reports and collects those jobs.
 */

export const dynamic = "force-dynamic"

const MAX_PHOTO_BASE64 = 8 * 1024 * 1024

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

export async function GET(request: Request) {
  const access = await localGpuAccess()
  if (!access.ok) return fail(access.status, access.message)
  const store = voiceStore(access.config.dataDir)
  const clip = new URL(request.url).searchParams.get("clip")
  if (clip !== null) {
    if (!CLIP_NAME.test(clip)) return fail(404, "Not found.")
    try {
      const bytes = await readFile(join(store.clipsDir, clip))
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": clip.endsWith(".mp4") ? "video/mp4" : "audio/wav",
          "Content-Disposition": `inline; filename="artifix-voice-${clip}"`,
          "Cache-Control": "private, max-age=3600",
        },
      })
    } catch {
      return fail(404, "Not found.")
    }
  }
  const config = voiceConfig()
  return NextResponse.json(
    {
      available: config.ok,
      reason: config.ok ? null : config.reason,
      busy: store.busy(),
      defaultSample: DEFAULT_SAMPLE,
      voices: await store.list(),
      talks: (
        await store.refreshTalks({ url: access.config.url, token: access.config.token })
      ).slice(-10),
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin || origin !== new URL(request.url).origin)
    return fail(403, "Cross-origin request refused.")
  const access = await localGpuAccess()
  if (!access.ok) return fail(access.status, access.message)
  const limit = await consumeRateLimit(ADMIN_WRITE_LIMIT, access.admin.id)
  if (!limit.allowed) return fail(429, "Too many requests in a minute.")
  const config = voiceConfig()
  if (!config.ok) return fail(400, config.reason)
  const store = voiceStore(access.config.dataDir)

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return fail(400, "Send JSON.")
  }

  try {
    switch (body.action) {
      case "design": {
        const problem =
          checkText(body.description, LIMITS.description, "voice description") ??
          checkText(body.sampleText, LIMITS.line, "sample line")
        if (problem) return fail(400, problem)
        if (!isLanguage(body.language)) return fail(400, "Pick a language.")
        const options = await store.design(config.config, {
          description: String(body.description).trim(),
          sampleText: String(body.sampleText).trim(),
          language: body.language,
        })
        return NextResponse.json({ options })
      }
      case "save": {
        const problem =
          checkVoiceName(body.name) ??
          checkText(body.description, LIMITS.description, "voice description") ??
          checkText(body.sampleText, LIMITS.line, "sample line")
        if (problem) return fail(400, problem)
        if (!isLanguage(body.language)) return fail(400, "Pick a language.")
        if (typeof body.option !== "string" || !CLIP_NAME.test(body.option))
          return fail(400, "Pick one of the options to save.")
        const sample = await store.keepSample(body.option)
        const voice = await store.save({
          name: String(body.name),
          description: String(body.description).trim(),
          language: body.language,
          sample,
          sampleText: String(body.sampleText).trim(),
        })
        return NextResponse.json({ voice })
      }
      case "speak": {
        const problem = checkText(body.text, LIMITS.line, "line")
        if (problem) return fail(400, problem)
        const voice = (await store.list()).find((v) => v.id === body.voiceId)
        if (!voice) return fail(404, "Voice not found.")
        const finish: Finish = (FINISHES as readonly unknown[]).includes(body.finish)
          ? (body.finish as Finish)
          : "phone"
        const seed =
          typeof body.seed === "number" && Number.isInteger(body.seed)
            ? Math.abs(body.seed) % 2_147_483_647
            : Math.floor(Math.random() * 1_000_000)
        const clip = await store.speak(config.config, voice, {
          text: String(body.text).trim(),
          finish,
          seed,
        })
        return NextResponse.json({ clip, seed })
      }
      case "talk": {
        if (body.attested !== true)
          return fail(400, "Confirm the photo attestation first.")
        if (typeof body.voiceClip !== "string" || !/^[a-f0-9-]{36}.wav$/.test(body.voiceClip))
          return fail(400, "Speak a line first.")
        const problem = checkText(body.scene, LIMITS.scene, "scene")
        if (problem) return fail(400, problem)
        const type = String(body.photoType ?? "")
        const ext = type === "image/png" ? "png" : type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp" : null
        if (!ext || typeof body.photo !== "string" || body.photo.length > MAX_PHOTO_BASE64)
          return fail(400, "Use a PNG, JPEG or WebP photo under 6 MB.")
        const talk = await store.startTalk(
          { url: access.config.url, token: access.config.token },
          {
            photo: new Uint8Array(Buffer.from(body.photo, "base64")),
            photoExt: ext,
            voiceClip: body.voiceClip,
            scene: String(body.scene).trim(),
            seed: Math.floor(Math.random() * 1_000_000),
          }
        )
        return NextResponse.json({ talk })
      }
      case "delete": {
        if (typeof body.voiceId !== "string") return fail(400, "Pick a voice.")
        return (await store.remove(body.voiceId))
          ? NextResponse.json({ ok: true })
          : fail(404, "Voice not found.")
      }
      default:
        return fail(400, "Unknown action.")
    }
  } catch (error) {
    if (error instanceof VoiceError) return fail(409, error.message)
    throw error
  }
}
