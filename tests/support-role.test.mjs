import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"

import { ADMIN, ALICE, SLOW, as, resetAffiliateData, startAffiliateHarness } from "./affiliate-harness.mjs"

// Support role (decision 13.37): SUPPORT_EMAILS promotes and demotes at
// sign-in; support passes requireSupport (users, generations, moderation)
// and is refused, as "Not found.", by every admin-only action.

const SUPPORT = "64e000000000000000000009"

let h
let lib

before(async () => {
  h = await startAffiliateHarness("artifix-test-support", { SUPPORT_EMAILS: "support@example.com" })
  if (h.skip) return
  lib = {
    guard: await import("../lib/admin/guard.ts"),
    admin: await import("../lib/admin/actions.ts"),
    affiliates: await import("../lib/affiliates/admin-actions.ts"),
    role: await import("../lib/auth/admin.ts"),
  }
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  await resetAffiliateData(h)
  await h.collections.users.insertOne({
    _id: new h.ObjectId(SUPPORT),
    email: "support@example.com",
    role: "user",
    plan: "free",
    credits: { subscription: 0, topup: 0 },
    createdAt: new Date(),
  })
  await lib.role.syncAdminRole(SUPPORT)
})

function needsMongo(t) {
  if (!h || h.skip) {
    t.skip(h?.skip ?? "no harness")
    return false
  }
  t.mock.method(console, "info", () => {})
  return true
}

const role = async (id) => (await h.collections.users.findOne({ _id: new h.ObjectId(id) })).role

test("SUPPORT_EMAILS promotes at sign-in and demotes once removed", SLOW, async (t) => {
  if (!needsMongo(t)) return
  assert.equal(await role(SUPPORT), "support")
  assert.equal(await lib.role.syncAdminRole(SUPPORT, { list: [] }), "unchanged")
  const { getEnv, resetEnvCache } = await import("../lib/env.ts")
  const saved = process.env.SUPPORT_EMAILS
  process.env.SUPPORT_EMAILS = ""
  resetEnvCache()
  t.after(() => {
    process.env.SUPPORT_EMAILS = saved
    resetEnvCache()
  })
  assert.equal(getEnv().SUPPORT_EMAILS, undefined)
  assert.equal(await lib.role.syncAdminRole(SUPPORT), "demoted")
  assert.equal(await role(SUPPORT), "user")
})

test("support passes the support guard; a member does not; admins pass both", SLOW, async (t) => {
  if (!needsMongo(t)) return
  as(SUPPORT)
  assert.equal((await lib.guard.requireSupport()).role, "support")
  assert.equal(await lib.guard.getAdmin(), null)
  await assert.rejects(lib.guard.requireAdmin(), /Not found/)
  as(ALICE)
  await assert.rejects(lib.guard.requireSupport(), /Not found/)
  as(ADMIN)
  assert.equal((await lib.guard.requireSupport()).role, "admin")
})

test("every admin-only action refuses support; moderation is allowed", SLOW, async (t) => {
  if (!needsMongo(t)) return
  as(SUPPORT)
  const refused = [
    lib.admin.adjustUserCredits({ userId: ALICE, delta: 100, bucket: "topup", note: "x", refId: crypto.randomUUID() }),
    lib.admin.setUserMatureGrant({ userId: ALICE, grant: "granted" }),
    lib.admin.setModelEnabledAction({ modelId: "z-image-turbo", enabled: false }),
    lib.admin.overrideModelPrice({ modelId: "z-image-turbo", workflowId: null, rule: { type: "flat", usd: 0 } }),
    lib.admin.resetModelPrice({ modelId: "z-image-turbo" }),
    lib.admin.savePreset({}),
    lib.admin.deletePreset({ slug: "x" }),
    lib.affiliates.adminCreateAffiliateCode({ code: "SUPPORT1", affiliateEmail: "alice@example.com" }),
    lib.affiliates.adminSetAffiliateCodeActive({ id: "0".repeat(24), active: false }),
    lib.affiliates.adminReassignAffiliateCode({ id: "0".repeat(24), affiliateEmail: "alice@example.com" }),
    lib.affiliates.adminSyncAffiliateCode({ id: "0".repeat(24) }),
    lib.affiliates.adminApprovePayout({ id: "0".repeat(24) }),
    lib.affiliates.adminRejectPayout({ id: "0".repeat(24), note: "no" }),
    lib.affiliates.adminSyncPayout({ id: "0".repeat(24) }),
  ]
  for (const result of await Promise.all(refused)) assert.deepEqual([result.ok, result.error], [false, "Not found."])
  const moderated = await lib.admin.moderateGeneration({ generationId: crypto.randomUUID(), action: "dismiss" })
  assert.notEqual(moderated.error, "Not found.", "support reaches the moderation action")
})
