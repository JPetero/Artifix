import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.45: country prices with the no-loss guard, and the hardware
// tiers that pick the local tools' settings (CPU-only PCs included).

registerTsResolver()
const regional = await import("../lib/billing/regional.ts")
const policy = await import("../lib/billing/pricing-policy.ts")
const hardware = await import("../lib/local-gpu/hardware.ts")

const region = (id) => regional.REGIONS.find((r) => r.id === id)

test("price rounding: x.99, the nearer of x.49 / x.99, whole x9", () => {
  assert.equal(regional.roundPrice(7.19, "99"), 6.99)
  assert.equal(regional.roundPrice(7.6, "99"), 7.99)
  assert.equal(regional.roundPrice(7.64, "49-99"), 7.49)
  assert.equal(regional.roundPrice(7.9, "49-99"), 7.99)
  assert.equal(regional.roundPrice(584, "whole"), 579)
})

test("country prices never sell a credit below the cheapest credit (no loss)", () => {
  const floor = policy.cheapestUsdPerCredit()
  // Philippines: Starter monthly is a USD price worth about ₱500.
  assert.equal(regional.regionalPrice(region("ph"), 8.99, 900), 8.49)
  for (const r of regional.REGIONS)
    for (const [usd, credits] of [[8.99, 900], [26.99, 2780], [71.99, 7630], [691.1, 91560], [10, 1050]]) {
      const local = regional.regionalPrice(r, usd, credits)
      if (local !== null) assert.ok((local * r.usdPerUnit) / credits >= floor, `${r.id} ${usd}`)
    }
  // The cheapest credit itself can never be discounted.
  for (const r of regional.REGIONS.filter((x) => x.factor * x.usdPerUnit < 1))
    assert.equal(regional.regionalPrice(r, 691.1, 91560), null)
  // Without credits (local tools), every region gets its price.
  assert.equal(regional.regionalOverrides(7.99, 0).length, regional.REGIONS.length)
  const ph = regional.regionalOverrides(8.99, 900).find((o) => o.country_codes.includes("PH"))
  assert.deepEqual(ph.unit_price, { amount: "849", currency_code: "USD" })
})

test("hardware tiers: nvidia-smi parsing and the settings per tier", () => {
  assert.deepEqual(hardware.parseNvidiaSmi("NVIDIA GeForce RTX 4060, 8188\n"), { name: "NVIDIA GeForce RTX 4060", vramMb: 8188 })
  assert.equal(hardware.parseNvidiaSmi(""), null)
  assert.equal(hardware.parseNvidiaSmi("garbage"), null)
  assert.equal(hardware.tierFor(null), "cpu")
  assert.equal(hardware.tierFor({ name: "x", vramMb: 4096 }), "low")
  assert.equal(hardware.tierFor({ name: "x", vramMb: 8188 }), "standard")
  assert.equal(hardware.tierFor({ name: "x", vramMb: 16384 }), "high")

  const cpu = hardware.recommend({ gpu: null, ramMb: 8192, cores: 8, tier: "cpu" })
  assert.ok(cpu.comfyFlags.includes("--cpu"))
  assert.equal(cpu.encoder, "libx264")
  assert.equal(cpu.whisper.device, "cpu")
  assert.match(cpu.notice, /slower/)
  // RAM headroom: a quarter of RAM, 2–8 GB.
  assert.equal(cpu.comfyFlags[cpu.comfyFlags.indexOf("--cache-ram") + 1], "2")

  const rtx = hardware.recommend({ gpu: { name: "RTX 4060", vramMb: 8188 }, ramMb: 16179, cores: 16, tier: "standard" })
  assert.ok(rtx.comfyFlags.includes("--enable-dynamic-vram"))
  assert.ok(!rtx.comfyFlags.includes("--cpu"))
  assert.equal(rtx.encoder, "h264_nvenc")
  // Quality first (13.50): the same most-accurate speech model on every tier.
  assert.deepEqual(rtx.whisper, { device: "cuda", model: "large-v3" })
  assert.equal(cpu.whisper.model, "large-v3")
  assert.equal(rtx.comfyFlags[rtx.comfyFlags.indexOf("--cache-ram") + 1], "4")
  assert.equal(hardware.recommend({ gpu: { name: "4090", vramMb: 24564 }, ramMb: 65536, cores: 32, tier: "high" }).whisper.model, "large-v3")
})
