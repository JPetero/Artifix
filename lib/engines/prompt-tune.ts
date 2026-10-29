/**
 * Prompt tuning per local model family (decision 13.86, after SimpliGen's
 * per-family prompt templates; our own rules). The local models (Z-Image,
 * Krea 2, Qwen Edit, Wan) read plain sentences: Stable Diffusion habits like
 * "(word:1.3)" weights and quality-tag lists only add noise. Wan video gets
 * a camera line when the prompt names none, since an unstated camera tends
 * to drift. Pure and client-safe.
 */

export type PromptFamily = "natural-image" | "edit" | "wan-video"

/** Quality tags that mean nothing to these models. */
const TAG_SPAM =
  /\b(masterpiece|best quality|high quality|ultra[- ]?detailed|highly detailed|8k|4k|uhd|hdr|trending on artstation|award[- ]winning|absurdres)\b/gi

const CAMERA_WORDS =
  /\b(camera|dolly|pan|pans|tilt|tracking|handheld|static shot|locked[- ]off|zoom|orbit|crane|push[- ]in|pull[- ]back)\b/i

export function tunePrompt(prompt: string, family: PromptFamily): string {
  let text = prompt
    // "(word:1.3)" and "((word))" become "word".
    .replace(/\(([^():]+):\s*[\d.]+\)/g, "$1")
    .replace(/\(\(+([^()]+)\)+\)/g, "$1")
    .replace(TAG_SPAM, "")
    // Tidy what the removals left behind.
    .replace(/\s*,\s*(,\s*)+/g, ", ")
    .replace(/(^|[.!?]\s*)[,\s]+/g, "$1")
    .replace(/[,\s]+([.!?]|$)/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim()
  if (!text) text = prompt.trim()
  if (family === "wan-video" && !CAMERA_WORDS.test(text))
    text = `${text}${/[.!?]$/.test(text) ? "" : "."} The camera holds steady with natural, smooth motion.`
  return text
}
