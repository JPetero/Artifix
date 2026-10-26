import "server-only"

import { localAiConfig, type LocalAiConfig } from "@/lib/local-ai/assistant"

/**
 * The short's on-screen headline (decision 13.62), written by the local AI
 * in Ollama (no tokens, no credits). A headline teases the moment; it never
 * repeats a line of dialogue, which the captions already show. Without the
 * local AI, or with an unusable answer, the short has no headline.
 */

const SYSTEM = [
  "You write the on-screen headline for a short vertical video clip (TikTok, Reels, Shorts).",
  "Rules: 3 to 6 words. Plain words, no emojis, no hashtags, no quotation marks, no swearing.",
  "Never copy a line from the transcript: tease what happens so viewers keep watching.",
  "Reply with the headline only.",
].join(" ")

/** The headline from a model reply, or null when it breaks the rules. */
export function cleanHeadline(raw: string, transcript: string): string | null {
  const line =
    raw
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ?? ""
  const text = line
    .replace(/^headline\s*:\s*/i, "")
    .replace(/["“”'‘’`*#]/g, "")
    .replace(/[\p{Extended_Pictographic}‍️]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/[.\s]+$/, "")
    .trim()
  const words = text.split(" ").filter(Boolean)
  if (words.length < 2 || words.length > 8 || text.length > 48) return null
  const flat = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  if (flat(transcript).includes(flat(text))) return null
  return text
}

export async function writeHeadline(
  transcript: string,
  config: LocalAiConfig = localAiConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  if (!transcript.trim()) return null
  try {
    const response = await fetchImpl(`${config.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: `Transcript of the clip:\n${transcript.slice(0, 2000)}`,
          },
        ],
        stream: false,
        think: false,
        // Leave VRAM to ComfyUI and the encoder soon after.
        keep_alive: "30s",
        options: { temperature: 0.7, num_ctx: 2048 },
      }),
      signal: AbortSignal.timeout(120_000),
    })
    if (!response.ok) return null
    const body = (await response.json()) as { message?: { content?: string } }
    return cleanHeadline(body.message?.content ?? "", transcript)
  } catch {
    return null
  }
}
