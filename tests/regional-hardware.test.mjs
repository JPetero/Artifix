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

test("country prices go as deep as the no-loss guard allows, net of fees (13.63)", () => {
  const floor = policy.worstNetUsdPerCredit()
  // Philippines: Starter monthly drops from 8.99 to the deepest safe x.49/x.99.
  assert.equal(regional.regionalPrice(region("ph"), 8.99, 900), 7.49)
  assert.ok(policy.netUsdPerCredit(6.99, 900) < floor, "one step lower would lose money")
  for (const r of regional.REGIONS)
    for (const o of policy.creditOffers()) {
      const local = regional.regionalPrice(r, o.usd, o.credits)
      if (local !== null)
        assert.ok(policy.netUsdPerCredit(local * r.usdPerUnit, o.credits) >= floor, `${r.id} ${o.usd}`)
    }
  // The worst credit itself (Ultra annual) is never discounted in USD regions.
  for (const r of regional.REGIONS.filter((x) => x.currency === "USD"))
    assert.equal(regional.regionalPrice(r, 691.1, 91560), null)
  // Local currencies keep a price even at or above the US one.
  assert.equal(regional.regionalPrice(region("eu"), 8.99, 900), 8.99)
  // Lower-income countries get the emerging-markets price.
  assert.ok(region("emerging").countries.includes("ID"))
  // Without credits (local tools), every region gets its price.
  assert.equal(regional.regionalOverrides(7.99, 0).length, regional.REGIONS.length)
  const ph = regional.regionalOverrides(8.99, 900).find((o) => o.country_codes.includes("PH"))
  assert.deepEqual(ph.unit_price, { amount: "749", currency_code: "USD" })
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
  // 16 GB of RAM: no pinned memory (13.85); 64 GB keeps it.
  assert.ok(rtx.comfyFlags.includes("--disable-pinned-memory"))
  assert.ok(!hardware.recommend({ gpu: { name: "4090", vramMb: 24564 }, ramMb: 65536, cores: 32, tier: "high" }).comfyFlags.includes("--disable-pinned-memory"))
  assert.ok(!cpu.comfyFlags.includes("--disable-pinned-memory"))
  assert.equal(hardware.recommend({ gpu: { name: "4090", vramMb: 24564 }, ramMb: 65536, cores: 32, tier: "high" }).whisper.model, "large-v3")
})
