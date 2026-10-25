import type { PricingRule } from "@/lib/db/schemas"

/**
 * What the direct providers bill us (decision 13.33), from each one's
 * official pricing page on 2026-10-25 (docs/provider-model-schemas.json
 * keeps the page URLs, the raw rates and the allowances). Pure: the pricing
 * seed (pricing-seed.ts) turns these into `model_pricing` documents, and
 * the 30%-under target and the no-loss floor apply to them exactly as to
 * Higgsfield's prices (pricing-policy.ts).
 *
 * Token-billed parts no page ties to one request (prompt, reference and
 * thinking tokens) are covered by a fixed allowance per run, named in
 * `notes`; verify them against the usage a real key reports.
 */

export type ProviderPrice = {
  rule: PricingRule
  workflows?: Record<string, PricingRule>
  source: string
  notes: string[]
}

const DATE = "2026-10-25"

/** Output price plus a per-run allowance, rounded to 6 places. */
function plus(usd: number, allowance: number): number {
  return Math.round((usd + allowance) * 1e6) / 1e6
}

function perImage(
  rates: readonly { when: Record<string, string>; usd: number }[],
  allowance: number
): PricingRule {
  return {
    type: "per_image",
    rates: rates.map((rate) => ({
      when: { ...rate.when },
      usd: plus(rate.usd, allowance),
    })),
  }
}

/** gpt-image-2 per output image (image generation guide). */
const GPT_IMAGE_2 = [
  { quality: "low", size: "1024x1024", usd: 0.006 },
  { quality: "low", size: "1024x1536", usd: 0.005 },
  { quality: "low", size: "1536x1024", usd: 0.005 },
  { quality: "medium", size: "1024x1024", usd: 0.053 },
  { quality: "medium", size: "1024x1536", usd: 0.041 },
  { quality: "medium", size: "1536x1024", usd: 0.041 },
  { quality: "high", size: "1024x1024", usd: 0.211 },
  { quality: "high", size: "1024x1536", usd: 0.165 },
  { quality: "high", size: "1536x1024", usd: 0.165 },
] as const

function gptImageRule(allowance: number): PricingRule {
  return perImage(
    GPT_IMAGE_2.map((rate) => ({
      when: { quality: rate.quality, size: rate.size },
      usd: rate.usd,
    })),
    allowance
  )
}

/**
 * GPT Image 2.5 (Flare and Sunburst share the rates), decision 13.36: a
 * token reserve settled on the reported usage. Rates from the model page
 * and the image generation guide ($5 text input, $8 image input, $30 image
 * output per 1M tokens); output patches from the guide's output-token
 * calculator. Not documented, so bounds of ours: input image tokens (8,000
 * per reference, above GPT Image 1's documented high-fidelity maximum of
 * 6,692), and 128 text output tokens per image at the image output rate.
 */
export const GPT_IMAGE_2_5_RESERVE: PricingRule = {
  type: "token_reserve",
  usdPerMillion: {
    textInput: 5,
    imageInput: 8,
    imageOutput: 30,
    textOutput: 30,
  },
  outputPatches: { low: 16, medium: 24, high: 48, xhigh: 64, max: 96 },
  qualitySetting: "quality",
  sizeSetting: "size",
  inputImageTokens: 8000,
  inputImageRoles: ["reference"],
  textTokensPerChar: 3,
  textTokensOverhead: 64,
  outputTextTokens: 128,
}

/** Seedream 5.0 pro output tiers: up to 2.61 MP (1K, 1.5K) and above it (2K). */
function seedreamProRule(allowance: number): PricingRule {
  return perImage(
    [
      { when: { size: "1K" }, usd: 0.045 },
      { when: { size: "1.5K" }, usd: 0.045 },
      { when: { size: "2K" }, usd: 0.09 },
    ],
    allowance
  )
}

export const PROVIDER_PRICES: Readonly<Record<string, ProviderPrice>> = {
  "seedream-5-pro": {
    rule: seedreamProRule(0),
    workflows: {
      generate: seedreamProRule(0),
      edit: seedreamProRule(0.027),
    },
    source: `docs.byteplus.com ModelArk model pricing ${DATE}`,
    notes: [
      "dola-seedream-5-0-pro-260628 output: $0.045 up to 2.61 million pixels (1K, 1.5K), $0.09 above (2K)",
      "edit: + $0.027 per run: up to 9 references beyond the free first one at $0.003 each",
    ],
  },
  "seedream-5-flash": {
    rule: perImage([{ when: {}, usd: 0.018 }], 0),
    source: `docs.byteplus.com ModelArk model pricing ${DATE}`,
    notes: [
      "dola-seedream-5-0-flash-260915: $0.018 per output image, input images free",
    ],
  },
  "nano-banana-2.1": {
    rule: perImage(
      [
        { when: { imageSize: "1K" }, usd: 0.0336 },
        { when: { imageSize: "2K" }, usd: 0.0504 },
        { when: { imageSize: "4K" }, usd: 0.113 },
      ],
      0.02
    ),
    source: `ai.google.dev/gemini-api/docs/pricing ${DATE} (standard)`,
    notes: [
      "gemini-nano-banana-2.1 output: $0.0336 (1K), $0.0504 (2K), $0.113 (4K) per image",
      "+ $0.02 per run allowance: input $1.50/1M (prompt up to 4,000 characters, up to 10 references) and thinking $7.50/1M, which the page bills by token",
    ],
  },
  "nano-banana-pro": {
    rule: perImage(
      [
        { when: { imageSize: "1K" }, usd: 0.134 },
        { when: { imageSize: "2K" }, usd: 0.134 },
        { when: { imageSize: "4K" }, usd: 0.24 },
      ],
      0.04
    ),
    source: `ai.google.dev/gemini-api/docs/pricing ${DATE} (standard)`,
    notes: [
      "gemini-3-pro-image output: $0.134 (1K/2K), $0.24 (4K) per image",
      "+ $0.04 per run allowance: input $2.00/1M (about $0.0011 per reference image, up to 6) and thinking $12.00/1M, which the page bills by token",
    ],
  },
  "gpt-image-2": {
    rule: gptImageRule(0.02),
    workflows: {
      generate: gptImageRule(0.02),
      edit: gptImageRule(0.06),
    },
    source: `developers.openai.com image generation guide + pricing ${DATE}`,
    notes: [
      "gpt-image-2 per output image by quality and size (guide's table)",
      "generate: + $0.02 per run for the prompt (text input $5.00/1M, our 4,000-character cap)",
      "edit: + $0.06 per run: the prompt, plus up to 4 references at $8.00/1M image input tokens (no per-image token count is documented; $0.01 each is our assumption)",
    ],
  },
  "gpt-image-2.5": {
    rule: GPT_IMAGE_2_5_RESERVE,
    source: `developers.openai.com GPT Image 2.5 model page + image generation guide ${DATE}`,
    notes: [
      "token reserve (decision 13.36): text input $5.00, image input $8.00, image output $30.00 per 1M tokens; the reserve is debited at submit and the unused part refunded from the reported usage",
      "output image tokens: the guide's calculator (patches low 16, medium 24, high 48, xhigh 64, max 96)",
      "bounds of ours: prompt ≤ 3 tokens per character + 64; 8,000 tokens per reference image; 128 text output tokens per image at $30.00/1M",
    ],
  },
  "elevenlabs-tts": {
    rule: {
      type: "per_character",
      rates: [
        { when: { model: "eleven_v4" }, usd: 0.08 },
        { when: { model: "eleven_v4_turbo" }, usd: 0.04 },
        { when: { model: "eleven_multilingual_v2" }, usd: 0.08 },
        { when: { model: "eleven_flash_v2_5" }, usd: 0.04 },
      ],
    },
    source: `elevenlabs.io/pricing/api ${DATE} (pay-as-you-go)`,
    notes: [
      "USD per 1,000 characters of the text (v4 and Multilingual v2 $0.08, v4 Turbo and Flash $0.04)",
    ],
  },
  "elevenlabs-sound-effects": {
    rule: {
      type: "per_second",
      rates: [{ when: {}, usd: 0.002 }],
      durationSetting: "duration",
    },
    source: `elevenlabs.io/pricing/api ${DATE} (pay-as-you-go)`,
    notes: [
      "$0.12 per minute of audio = $0.002 per requested second (the page's FAQ also says per generation)",
    ],
  },
  "elevenlabs-music": {
    rule: {
      type: "per_second",
      rates: [{ when: {}, usd: 0.0025 }],
      durationSetting: "duration",
    },
    source: `elevenlabs.io/pricing/api ${DATE} (pay-as-you-go)`,
    notes: [
      "$0.15 per minute of audio = $0.0025 per requested second (no per-model breakdown; the FAQ also says per generation)",
    ],
  },
}
