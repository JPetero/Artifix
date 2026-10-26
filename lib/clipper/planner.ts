import { z } from "zod"

import {
  round,
  toSentences,
  type Sentence,
  type Transcript,
} from "./transcript"

/**
 * The clipper's edit plan (decision 13.42): ranked 15–90 s clips cut on
 * sentence boundaries, each with a score, a one-line reason, a title and
 * 3–8 hashtags. The heuristic is always available; the OpenAI plan
 * (plan-llm.ts) is validated here and falls back to the heuristic.
 */

export type PlannedClip = {
  id: string
  start: number
  end: number
  /** 0..100. */
  score: number
  reason: string
  title: string
  hashtags: string[]
}

export type PlanOptions = {
  count: number
  minSeconds: number
  maxSeconds: number
}

export const PLAN_DEFAULTS: PlanOptions = {
  count: 10,
  minSeconds: 15,
  maxSeconds: 90,
}

export function clampPlanOptions(input: Partial<PlanOptions>): PlanOptions {
  const num = (v: unknown, d: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : d
  const minSeconds = Math.min(
    90,
    Math.max(15, Math.round(num(input.minSeconds, 15)))
  )
  const maxSeconds = Math.min(
    90,
    Math.max(minSeconds, Math.round(num(input.maxSeconds, 90)))
  )
  const count = Math.min(30, Math.max(1, Math.round(num(input.count, 10))))
  return { count, minSeconds, maxSeconds }
}

const HOOKS = [
  "here's",
  "here is",
  "the secret",
  "the truth",
  "nobody",
  "no one",
  "you need",
  "you have to",
  "never",
  "biggest",
  "mistake",
  "stop",
  "imagine",
  "what if",
  "how to",
  "the reason",
  "listen",
  "i was wrong",
  "crazy",
  "insane",
  "best",
  "worst",
  "why",
]

const STOPWORDS = new Set(
  "that this with have from they them then than were what when where which while your yours about there their would could should because really just like been into only very also some more most much many well even back over such here those these thing things going gonna know think said says okay yeah right".split(
    " "
  )
)

type Cues = { hook: number; question: boolean; energy: number; score: number }

function meanEnergy(energy: number[], start: number, end: number): number {
  const from = Math.max(0, Math.floor(start))
  const to = Math.min(energy.length, Math.max(from + 1, Math.ceil(end)))
  const slice = energy.slice(from, to)
  return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : 0
}

function cues(s: Sentence, energy: number[], globalEnergy: number): Cues {
  const text = s.text.toLowerCase()
  const hook = Math.min(2, HOOKS.filter((h) => text.includes(h)).length)
  const question = text.includes("?")
  const ratio =
    globalEnergy > 0 ? meanEnergy(energy, s.start, s.end) / globalEnergy : 1
  const energyCue = Math.max(-1, Math.min(2, (ratio - 1) * 2))
  const score =
    hook * 3 +
    (question ? 2 : 0) +
    (text.includes("!") ? 1 : 0) +
    (/\d/.test(text) ? 1 : 0) +
    (/\byou\b/.test(text) ? 0.5 : 0) +
    energyCue
  return { hook, question, energy: energyCue, score }
}

const snippet = (text: string, max = 60) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text

export function titleFrom(text: string): string {
  return snippet(text.replace(/[.,;:!…]+$/, ""), 60)
}

export function hashtagsFor(text: string): string[] {
  const counts = new Map<string, number>()
  for (const raw of text.toLowerCase().split(/\s+/)) {
    const word = raw.replace(/[^a-z0-9]/g, "")
    if (word.length < 4 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue
    counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([w]) => `#${w}`)
  for (const pad of ["#clips", "#fyp", "#foryou"])
    if (top.length < 3 && !top.includes(pad)) top.push(pad)
  return top
}

function reasonFor(first: Sentence, c: Cues): string {
  const quote = `"${snippet(first.text, 60)}"`
  if (c.hook > 0) return `strong hook: ${quote}`
  if (c.question) return `question opener: ${quote}`
  if (c.energy > 0.5) return `high energy: ${quote}`
  return `self-contained segment: ${quote}`
}

/** Greedy non-overlapping pick, best score first, ties by start. */
function pick<T extends { start: number; end: number; score: number }>(
  candidates: T[],
  count: number
): T[] {
  const sorted = [...candidates].sort(
    (a, b) => b.score - a.score || a.start - b.start
  )
  const chosen: T[] = []
  for (const c of sorted) {
    if (chosen.length >= count) break
    if (chosen.every((o) => c.end <= o.start || c.start >= o.end))
      chosen.push(c)
  }
  return chosen
}

export function heuristicPlan(
  transcript: Transcript,
  options: PlanOptions = PLAN_DEFAULTS
): PlannedClip[] {
  const sentences = toSentences(transcript.words)
  const energy = transcript.energy ?? []
  const globalEnergy = energy.length
    ? energy.reduce((a, b) => a + b, 0) / energy.length
    : 0
  const scored = sentences.map((s) => cues(s, energy, globalEnergy))
  const candidates: {
    start: number
    end: number
    score: number
    first: number
    last: number
  }[] = []
  // Every sentence-aligned window in range is a candidate: the opener
  // counts double, a 25–50 s length is the sweet spot, and a clip should
  // not end on an open question.
  for (let i = 0; i < sentences.length; i++) {
    let sum = 0
    for (let j = i; j < sentences.length; j++) {
      const length = sentences[j]!.end - sentences[i]!.start
      if (length > options.maxSeconds) break
      sum += scored[j]!.score
      if (length < options.minSeconds) continue
      const sweet = length >= 25 && length <= 50 ? 1 : 0
      const openEnd = scored[j]!.question ? 2 : 0
      candidates.push({
        start: sentences[i]!.start,
        end: sentences[j]!.end,
        score: 2 * scored[i]!.score + sum / (j - i + 1) + sweet - openEnd,
        first: i,
        last: j,
      })
    }
  }
  return pick(candidates, options.count).map((c, rank) => {
    const inside = sentences.slice(c.first, c.last + 1)
    let strongest = c.first
    for (let k = c.first + 1; k <= c.last; k++)
      if (scored[k]!.score > scored[strongest]!.score) strongest = k
    return {
      id: `c${rank + 1}`,
      start: round(c.start),
      end: round(c.end),
      score: Math.max(1, Math.min(100, Math.round(40 + c.score * 6))),
      reason: reasonFor(sentences[c.first]!, scored[c.first]!),
      title: titleFrom(sentences[strongest]!.text),
      hashtags: hashtagsFor(inside.map((s) => s.text).join(" ")),
    }
  })
}

/** The JSON the LLM must answer (also sent as its json_schema). */
export const LlmPlanSchema = z.object({
  clips: z
    .array(
      z.object({
        start: z.number(),
        end: z.number(),
        score: z.number().min(0).max(100),
        reason: z.string().min(1).max(200),
        title: z.string().min(1).max(100),
        hashtags: z.array(z.string()).min(3).max(8),
      })
    )
    .min(1)
    .max(30),
})

export const LLM_PLAN_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["clips"],
  properties: {
    clips: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["start", "end", "score", "reason", "title", "hashtags"],
        properties: {
          start: { type: "number" },
          end: { type: "number" },
          score: { type: "number" },
          reason: { type: "string" },
          title: { type: "string" },
          hashtags: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
} as const

function nearest(values: number[], target: number): number {
  return values.reduce((a, b) =>
    Math.abs(b - target) < Math.abs(a - target) ? b : a
  )
}

/**
 * Validates an LLM answer: snapped to sentence boundaries, inside the
 * source, within the length range, no overlaps. Null when anything fails.
 */
export function validateLlmPlan(
  raw: unknown,
  transcript: Transcript,
  options: PlanOptions
): PlannedClip[] | null {
  const parsed = LlmPlanSchema.safeParse(raw)
  if (!parsed.success) return null
  const sentences = toSentences(transcript.words)
  if (!sentences.length) return null
  const starts = sentences.map((s) => s.start)
  const ends = sentences.map((s) => s.end)
  const clips = parsed.data.clips.slice(0, options.count).map((c) => ({
    ...c,
    start: nearest(starts, c.start),
    end: nearest(ends, c.end),
  }))
  for (const c of clips) {
    if (c.start < 0 || c.end > transcript.duration + 0.5) return null
    const length = c.end - c.start
    if (length < options.minSeconds - 0.5 || length > options.maxSeconds + 0.5)
      return null
  }
  const byStart = [...clips].sort((a, b) => a.start - b.start)
  for (let i = 1; i < byStart.length; i++)
    if (byStart[i]!.start < byStart[i - 1]!.end) return null
  return clips
    .sort((a, b) => b.score - a.score || a.start - b.start)
    .map((c, rank) => ({
      id: `c${rank + 1}`,
      start: round(c.start),
      end: round(c.end),
      score: Math.round(c.score),
      reason: c.reason.trim().slice(0, 200),
      title: c.title.trim().slice(0, 100),
      hashtags: c.hashtags
        .map((h) => `#${h.replace(/^#+/, "").replace(/\s+/g, "")}`)
        .filter((h) => h.length > 1)
        .slice(0, 8),
    }))
}

/** The transcript as the LLM sees it: sentence lines with times. */
export function transcriptForLlm(transcript: Transcript): string {
  return toSentences(transcript.words)
    .map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`)
    .join("\n")
}
