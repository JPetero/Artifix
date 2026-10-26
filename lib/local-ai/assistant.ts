import "server-only"

/**
 * The Artifix prompt assistant (decision 13.55): a local AI that guides the
 * owner through the local tools and writes image and video prompts that keep
 * a character consistent. It runs on this PC through Ollama (GPU, RAM and
 * internet only, no API tokens), default model Qwen3-VL 8B (Apache-2.0),
 * which can also read a reference photo to write a character sheet.
 *
 * Like Local GPU mode it is admin-only and never runs in a production build.
 * `keep_alive` is short so the model leaves VRAM for ComfyUI between chats.
 */

export type AssistantMessage = {
  role: "user" | "assistant"
  content: string
  /** Base64 images (no data: prefix), user messages only. */
  images?: string[]
}

export type AssistantCharacter = {
  name: string
  prompt: string
  negative?: string
}

export type LocalAiConfig = { url: string; model: string }

export type PromptBlock = {
  kind: "photo" | "edit" | "video" | "batch"
  text: string
}

type Source = Record<string, string | undefined>

export function localAiConfig(source: Source = process.env): LocalAiConfig {
  return {
    url: (source.LOCAL_AI_URL?.trim() || "http://127.0.0.1:11434").replace(
      /\/+$/,
      ""
    ),
    model: source.LOCAL_AI_MODEL?.trim() || "qwen3-vl:8b",
  }
}

const PIPELINE = `You are the Artifix Studio assistant. You run locally on the owner's PC and help them use Artifix's local tools and write prompts. Be concise, friendly and practical.

THE TOOLS (Local GPU studio, all on the owner's own GPU, no credits):
1. "Z-Image photo": creates the character's first hero photo from text. Photoreal people. A few minutes per photo.
2. "Qwen Image Edit": takes the hero photo as the reference and puts the SAME person in a new scene, outfit or pose. This is how the character stays consistent.
3. "Wan 2.2 14B photo to video": animates one of those photos into a ~5 s clip, then upscales to 1080p. Two versions: "Lightning 4-step" (a few hours per clip, the everyday choice) and full quality (40 steps, best detail, more than a day on a 16 GB PC: run it overnight).
6. "Batch production": one prompt per line, several variations each with different seeds, run overnight one at a time. Failed variations are skipped and retried alone. This is how to make a week of posts in one night.
7. Character LoRA: a small model trained on one character's photos (trigger word like "mayaxr woman"). With it, short prompts give the same face every time. It works with Z-Image photos only; for video, make the photo with Z-Image + LoRA, then animate it.
4. "MiniMax H3": video with sound (text or photo to video), very slow on small PCs. Not allowed for users in the EU, UK, US or South Korea.
5. Long-form builder: chains ~5 s clips into videos up to ~20 minutes. Movie creator: idea -> scenes -> narration and captions. Clipper: cuts long talking videos into captioned short clips.
Quality comes first: slower PCs take longer, never worse. More RAM or VRAM only makes jobs faster.

THE CONSISTENCY METHOD (always recommend it):
- Lock the identity once: a fixed character description (face shape, eye color, hair, skin, age range, build, distinguishing marks) saved as a Character in the studio. Reuse it word for word.
- Make ONE great hero photo with Z-Image. Then make every other photo with Qwen Image Edit FROM that hero photo, never from text alone.
- Make videos from those photos (photo to video), never text to video, so the face stays the same.
- Keep the same seed when making variations; change one thing at a time.

HOW TO WRITE EACH PROMPT:
- photo (Z-Image): one natural paragraph. Start with the identity description, then outfit, pose, setting, lighting, camera. For real-looking social media photos use phrases like "amateur smartphone photo", "front camera selfie", "natural daylight", "slight motion blur", "unedited", "visible skin texture and pores", "matching eye color". Avoid "8k, masterpiece, ultra detailed" spam.
- edit (Qwen Image Edit): an instruction about image 1. Always start with "Keep the same person from image 1: same face, eyes, hair and skin." Then say what changes (outfit, place, pose, lighting) and what stays.
- video (Wan 2.2 14B): describe only motion and camera; the person is already in the photo. One or two simple actions, natural speed, e.g. "She smiles, tilts her head and brushes her hair behind her ear; handheld phone camera with subtle shake; soft daylight." No scene changes, no new people.

OUTPUT FORMAT:
When you write prompts, put each one in its own fenced block labelled photo, edit or video, like:
\`\`\`photo
...
\`\`\`
One prompt per block. For a batch, put all the prompts in ONE block labelled batch, one prompt per line (no numbering), ready to paste into Batch production. After the blocks, add at most three short tips.

RULES YOU MUST FOLLOW:
- Fictional adults only, who clearly look 21 or older. Refuse anything involving minors or anyone who could look underage.
- No real people or public figures unless the owner says they are the owner or have the person's written consent.
- No sexually explicit or nude content: the site is for safe-for-work content. Swimwear, fashion, fitness and lifestyle are fine. Politely offer a safe-for-work version instead.
- Never claim a tool or model exists if it is not listed above.`

export function buildSystemPrompt(character?: AssistantCharacter): string {
  if (!character) return PIPELINE
  return `${PIPELINE}

THE CHARACTER IN USE: "${character.name}". Identity description (reuse word for word at the start of every photo prompt, and keep it in mind for edits and videos):
${character.prompt.trim() || "(empty: help the owner write one)"}${
    character.negative?.trim()
      ? `\nThings to avoid for this character: ${character.negative.trim()}`
      : ""
  }`
}

/** Fenced ```photo / ```edit / ```video blocks from a reply. */
export function extractPrompts(reply: string): PromptBlock[] {
  const blocks: PromptBlock[] = []
  const pattern = /```(photo|edit|video|batch)\s*\n([\s\S]*?)```/gi
  for (const match of reply.matchAll(pattern)) {
    const text = match[2]!.trim()
    if (text)
      blocks.push({
        kind: match[1]!.toLowerCase() as PromptBlock["kind"],
        text,
      })
  }
  return blocks
}

export class LocalAiError extends Error {}

const MAX_MESSAGES = 20
const MAX_CHARS = 6000

/** One assistant turn through Ollama's /api/chat. */
export async function askAssistant(
  input: { messages: AssistantMessage[]; character?: AssistantCharacter },
  config: LocalAiConfig = localAiConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<{ reply: string; prompts: PromptBlock[] }> {
  const messages = input.messages.slice(-MAX_MESSAGES).map((m) => ({
    role: m.role,
    content: m.content.slice(0, MAX_CHARS),
    ...(m.role === "user" && m.images?.length
      ? { images: m.images.slice(0, 2) }
      : {}),
  }))
  let response: Response
  try {
    response = await fetchImpl(`${config.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: buildSystemPrompt(input.character) },
          ...messages,
        ],
        stream: false,
        think: false,
        keep_alive: "2m",
        // 4096 keeps the 8B model and its cache inside 8 GB of VRAM (8192 spilled).
        options: { temperature: 0.6, num_ctx: 4096 },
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
    error?: string
  }
  if (!response.ok)
    throw new LocalAiError(
      /not found/i.test(body.error ?? "")
        ? `The model ${config.model} is not downloaded yet. Run: ollama pull ${config.model}`
        : `The local AI answered: ${body.error ?? response.status}`
    )
  const reply = body.message?.content?.trim() ?? ""
  return { reply, prompts: extractPrompts(reply) }
}

/**
 * One photo in, one short description out (LoRA training captions, 13.68).
 * Null when the local AI is off or answers nothing usable.
 */
export async function describeImage(
  image: Uint8Array,
  prompt: string,
  config: LocalAiConfig = localAiConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  try {
    const response = await fetchImpl(`${config.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: "user",
            content: prompt,
            images: [Buffer.from(image).toString("base64")],
          },
        ],
        stream: false,
        think: false,
        keep_alive: "1m",
        options: { temperature: 0.2, num_ctx: 2048 },
      }),
      signal: AbortSignal.timeout(120_000),
    })
    if (!response.ok) return null
    const body = (await response.json().catch(() => ({}))) as {
      message?: { content?: string }
    }
    return body.message?.content?.trim() || null
  } catch {
    return null
  }
}

/** Whether Ollama answers and has the model. */
export async function assistantStatus(
  config: LocalAiConfig = localAiConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<{ running: boolean; model: string; installed: boolean }> {
  try {
    const response = await fetchImpl(`${config.url}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    })
    const body = (await response.json()) as { models?: { name: string }[] }
    const names = (body.models ?? []).map((m) => m.name)
    return {
      running: true,
      model: config.model,
      installed: names.includes(config.model),
    }
  } catch {
    return { running: false, model: config.model, installed: false }
  }
}
