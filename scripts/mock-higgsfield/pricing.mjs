/**
 * Plausible `POST /estimate/{endpointId}` figures for the mock, from the public
 * console price list captured in docs/research/console-2026-10-24/pricing-p1.json.
 *
 * Approximation (not Higgsfield's billing logic):
 * - Find the console "mode" whose slug equals the endpointId.
 * - Pick its price option closest to the request: same resolution if listed,
 *   else the nearest resolution by pixel height; then same quality and
 *   aspect ratio when the option names one.
 * - unit "second": price x duration (body or schema default, else 5 s;
 *   rounded up to whole seconds). unit "image": price x batch_size (or 1).
 * - Endpoints missing from the list fall back to a family rate (Genjutsu
 *   restyle uses the motion-transfer rates, Soul Cinema the Soul rates) or a
 *   flat $0.05/s for video and $0.03/image.
 * The result is a decimal string like the documented `{"usd": "0.094"}`.
 */
import { readFileSync } from "node:fs"
import { effective } from "./schemas.mjs"

const PRICING_FILE = new URL(
  "../../docs/research/console-2026-10-24/pricing-p1.json",
  import.meta.url
)

const FALLBACK_SLUG = {
  "higgsfield/genjutsu/restyle/v1.0":
    "higgsfield/genjutsu/motion-transfer/v1.0",
  "higgsfield-ai/soul/cinema": "higgsfield-ai/soul/standard",
}

const HEIGHT = {
  "360p": 360,
  "480p": 480,
  "540p": 540,
  "720p": 720,
  "768p": 768,
  "1080p": 1080,
  "1k": 1024,
  "2k": 2048,
  "4k": 2160,
}
const heightOf = (resolution) => HEIGHT[String(resolution ?? "").toLowerCase()]

export function loadPriceList() {
  const json = JSON.parse(readFileSync(PRICING_FILE, "utf8"))
  const modes = new Map()
  for (const model of json.results ?? [])
    for (const mode of model.modes ?? [])
      if (mode.slug && mode.pricing) modes.set(mode.slug, mode.pricing)
  return modes
}

function pickOption(pricing, body) {
  const options = pricing.options?.length ? pricing.options : [pricing.primary]
  const wanted = heightOf(body.resolution)
  let best
  let bestScore = -Infinity
  for (const option of options) {
    const config = option.configuration ?? {}
    let score = 0
    const have = heightOf(config.resolution)
    if (wanted && have) score -= Math.abs(have - wanted) / 100
    if (config.quality && body.quality)
      score += config.quality === body.quality ? 1 : 0
    if (config.aspect_ratio && body.aspect_ratio)
      score += config.aspect_ratio === body.aspect_ratio ? 0.5 : 0
    if (score > bestScore) {
      best = option
      bestScore = score
    }
  }
  return best
}

/** The USD estimate string for a validated body. */
export function estimateUsd(prices, endpoint, rawBody) {
  const body = {
    resolution: effective(endpoint, rawBody, "resolution"),
    quality: effective(endpoint, rawBody, "quality"),
    aspect_ratio: effective(endpoint, rawBody, "aspect_ratio"),
  }
  const pricing =
    prices.get(endpoint.id) ?? prices.get(FALLBACK_SLUG[endpoint.id])
  const option = pricing ? pickOption(pricing, body) : undefined
  const unit = option?.unit ?? (endpoint.kind === "video" ? "second" : "image")
  const rate = Number(option?.amount ?? (unit === "second" ? 0.05 : 0.03))
  let quantity
  if (unit === "second") {
    const duration = Number(effective(endpoint, rawBody, "duration"))
    quantity =
      Number.isFinite(duration) && duration > 0 ? Math.ceil(duration) : 5
  } else {
    const batch = Number(effective(endpoint, rawBody, "batch_size"))
    quantity = Number.isInteger(batch) && batch > 0 ? batch : 1
  }
  const usd = Math.round(rate * quantity * 10_000) / 10_000
  return usd.toFixed(4).replace(/0+$/, "").replace(/\.$/, ".0")
}
