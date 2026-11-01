import "server-only"

import { tunePrompt } from "@/lib/engines/prompt-tune"

import { localAiConfig, LocalAiError, type LocalAiConfig } from "./assistant"

/**
 * The shot director for long videos (decision 13.162). The owner gives an
 * idea and a length; the local AI (Ollama, Qwen3-VL 8B) splits it into one
 * beat per ~10 s segment, and `composeShot` turns each beat into the prompt
 * MiniMax H3's Motion Director renders. The model only writes the story;
 * the rules learned on the owner's tests are applied here, in code:
 *
 * - one main action per segment (four in one clip made H3 rush them, 13.158);
 * - each segment opens where the last one ended: same place, pose and
 *   framing (a close-up into "walks down to the sand" morphed her body);
 * - every beat ends somewhere new (the second boardwalk take repeated the
 *   railing beat);
 * - the character is described word for word in every segment;
 * - an emotion holds to the end unless the beat changes it (13.158);
 * - no actions H3 draws badly: feet on sand, arms threading through
 *   sleeves, taking clothes off, stairs.
 */

/** Seconds per segment: 243 frames at 24 fps on H3's 17k+5 grid. */
export const SEGMENT_SECONDS = 10
export const SEGMENT_FRAMES = 243
export const MAX_SEGMENTS = 36

export type ShotBeat = {
  /** Where the segment opens: place, pose and framing, from the last beat. */
  opening: string
  /** The one main action. */
  action: string
  /** Where and how it ends, so the next beat can open there. */
  ending: string
  camera: string
  sound: string
}

export type PlannedShot = ShotBeat & { prompt: string; frames: number }

export function segmentCount(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 1
  return Math.min(MAX_SEGMENTS, Math.max(1, Math.round(seconds / SEGMENT_SECONDS)))
}

/** Actions H3 renders badly on the owner's tests; the beat is rejected. */
const HARD_ACTIONS =
  /\b(barefoot|on the sand|in the sand|stairs|steps down|down the steps|takes? off (her|his|their) (jacket|coat|shirt|shoes|sneakers)|slips? off|puts? on (her|his|their) (jacket|coat)|arms? (into|out of) (the|her|his) sleeves?|juggl\w*|cartwheel\w*|backflip\w*)\b/i

export function hardAction(text: string): boolean {
  return HARD_ACTIONS.test(text)
}

const clean = (text: unknown) =>
  typeof text === "string" ? text.replace(/\s+/g, " ").trim() : ""

/** The model's JSON, checked; null when it is not usable. */
export function parseBeats(raw: string, count: number): ShotBeat[] | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  const list = (data as { shots?: unknown })?.shots
  if (!Array.isArray(list) || list.length < count) return null
  const beats = list.slice(0, count).map((item) => {
    const b = (item ?? {}) as Record<string, unknown>
    return {
      opening: clean(b.opening),
      action: clean(b.action),
      ending: clean(b.ending),
      camera: clean(b.camera) || "handheld camera, steady",
      sound: clean(b.sound),
    }
  })
  return beats.every((b) => b.action && b.opening) ? beats : null
}

const sentence = (text: string) =>
  text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? "" : "."}` : ""

/** The H3 prompt for one beat: identity word for word, continuity, one action, sound. */
export function composeShot(
  beat: ShotBeat,
  input: { character: string; style: string }
): string {
  const parts = [
    "Facial Realism.",
    sentence(input.style),
    sentence(input.character),
    sentence(beat.opening),
    sentence(beat.action),
    sentence(beat.camera),
  ]
  const body = tunePrompt(parts.filter(Boolean).join(" "), "wan-video")
  return beat.sound ? `${body} Sound: ${sentence(beat.sound)}` : body
}

const DIRECTOR = `You plan short films for an AI video model that renders one 10-second shot at a time. Each shot continues from the last frame of the previous one.

Write exactly N shots for the idea. For each shot give:
- "opening": where the shot starts, describing the place, the person's pose and the framing exactly as the previous shot ended (for shot 1, the opening scene).
- "action": ONE simple, natural action that takes about 10 seconds. Calm, everyday movement.
- "ending": where the shot ends: the place, pose and framing.
- "camera": one short camera direction.
- "sound": the sounds heard, concrete and short.

Rules:
- The story moves forward: every shot ends somewhere new or with something new happening. Never repeat an earlier action.
- Keep the same place for at least two shots before moving on; moves between places happen by walking within a shot.
- Never write: stairs, sand, bare feet, taking clothing on or off, acrobatics, more than one person touching.
- Do not describe the person's looks; they are added separately.
- Adults only. Nothing sexual.

Answer with JSON only: {"shots":[{"opening":"","action":"","ending":"","camera":"","sound":""}]}`

const BEATS_SCHEMA = {
  type: "object",
  properties: {
    shots: {
      type: "array",
      items: {
        type: "object",
        properties: {
          opening: { type: "string" },
          action: { type: "string" },
          ending: { type: "string" },
          camera: { type: "string" },
          sound: { type: "string" },
        },
        required: ["opening", "action", "ending", "camera", "sound"],
      },
    },
  },
  required: ["shots"],
}

/** Idea in, one H3 prompt per 10 s segment out (13.162). */
export async function planShots(
  input: { idea: string; seconds: number; character: string; style?: string },
  config: LocalAiConfig = localAiConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<PlannedShot[]> {
  const count = segmentCount(input.seconds)
  const style =
    input.style?.trim() ||
    "Live-action, photoreal, natural light, real skin texture"
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response
    try {
      response = await fetchImpl(`${config.url}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: "system", content: DIRECTOR.replace("N shots", `${count} shots`) },
            { role: "user", content: `Idea: ${input.idea.slice(0, 2000)}\nShots: ${count}` },
          ],
          format: BEATS_SCHEMA,
          stream: false,
          think: false,
          keep_alive: "1m",
          options: { temperature: 0.7, num_ctx: 4096 },
        }),
        signal: AbortSignal.timeout(300_000),
      })
    } catch {
      throw new LocalAiError(
        "The local AI is not running. Start Ollama (it runs in the system tray) and try again."
      )
    }
    const body = (await response.json().catch(() => ({}))) as {
      message?: { content?: string }
    }
    const beats = parseBeats(body.message?.content ?? "", count)
    // A beat H3 cannot draw is planned again rather than rendered.
    if (beats && !beats.some((b) => hardAction(`${b.opening} ${b.action} ${b.ending}`)))
      return beats.map((beat) => ({
        ...beat,
        prompt: composeShot(beat, { character: input.character, style }),
        frames: SEGMENT_FRAMES,
      }))
  }
  throw new LocalAiError("The local AI could not plan the shots. Try a simpler idea.")
}
