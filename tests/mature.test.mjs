import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { registerHooks } from "node:module"
import { after, before, beforeEach, mock, test } from "node:test"

import "./catalog-harness.mjs"
import {
  SLOW,
  as,
  fakeHiggsfield,
  newUser,
  startHarness,
} from "./generation-harness.mjs"

// Mature content permission (decision 13.31): the eligibility math (18+,
// six consecutive 30-day windows with a completed generation, a 180-day-old
// account, admin grant and block, admins always), the admin actions, the
// submit check against a crafted "low" moderation, and the Community
// refusal for runs made with it.

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date("2026-10-25T12:00:00Z")
const ago = (days) => new Date(NOW.getTime() - days * DAY)

const eligibility = await import("../lib/mature/eligibility.ts")
const gate = await import("../lib/mature/gate.ts")
const rules = await import("../lib/community/rules.ts")

const base = {
  role: "user",
  createdAt: ago(200),
  termsAcceptedAt: ago(200),
  matureGrant: null,
  matureOptIn: true,
  windowCounts: [1, 3, 2, 1, 1, 4],
  now: NOW,
}

test("windows: the last six 30-day spans, newest first, back to back", () => {
  const windows = eligibility.matureWindows(NOW)
  assert.equal(windows.length, 6)
  assert.equal(windows[0].end.getTime(), NOW.getTime())
  assert.equal(windows[0].start.getTime(), ago(30).getTime())
  assert.equal(windows[1].end.getTime(), windows[0].start.getTime())
  assert.equal(windows[5].start.getTime(), ago(180).getTime())
})

test("eligible: 18+, 180 days old, a completed generation in each of six windows", () => {
  const status = eligibility.evaluateMature(base)
  assert.deepEqual(
    [status.eligible, status.via, status.enabled],
    [true, "usage", true]
  )
  assert.ok(status.reasons.every((reason) => reason.met))
  // Eligible but not opted in: nothing is enabled.
  const off = eligibility.evaluateMature({ ...base, matureOptIn: false })
  assert.deepEqual([off.eligible, off.enabled], [true, false])
})

test("each window counts: a gap in any one breaks the streak", () => {
  for (const index of [0, 1, 2, 3, 4, 5]) {
    const counts = [1, 1, 1, 1, 1, 1]
    counts[index] = 0
    const status = eligibility.evaluateMature({ ...base, windowCounts: counts })
    assert.equal(status.eligible, false, `gap in window ${index + 1}`)
    assert.equal(status.enabled, false)
    assert.deepEqual(
      status.reasons.filter((r) => !r.met).map((r) => r.id),
      [`window${index + 1}`]
    )
  }
})

test("the 180-day minimum and the 18+ confirmation are required", () => {
  const young = eligibility.evaluateMature({ ...base, createdAt: ago(179) })
  assert.equal(young.eligible, false)
  assert.equal(young.reasons.find((r) => r.id === "accountAge").met, false)
  assert.equal(
    eligibility.evaluateMature({ ...base, createdAt: ago(180) }).eligible,
    true,
    "exactly 180 days is enough"
  )
  const minor = eligibility.evaluateMature({ ...base, termsAcceptedAt: null })
  assert.equal(minor.eligible, false)
  assert.equal(minor.reasons.find((r) => r.id === "adult").met, false)
})

test("an admin grant or block overrides the usage rule; admins always qualify", () => {
  const newcomer = {
    ...base,
    createdAt: ago(2),
    windowCounts: [0, 0, 0, 0, 0, 0],
  }
  assert.equal(eligibility.evaluateMature(newcomer).eligible, false)
  const granted = eligibility.evaluateMature({
    ...newcomer,
    matureGrant: "granted",
  })
  assert.deepEqual([granted.eligible, granted.via], [true, "granted"])
  const blocked = eligibility.evaluateMature({
    ...base,
    matureGrant: "blocked",
  })
  assert.deepEqual([blocked.eligible, blocked.enabled], [false, false])
  const admin = eligibility.evaluateMature({
    ...newcomer,
    role: "admin",
    matureGrant: "blocked",
  })
  assert.deepEqual([admin.eligible, admin.via], [true, "admin"])
})

test("only Marketing Studio Image's and GPT Image's moderation are gated, and relaxed runs are never publishable", () => {
  assert.equal(
    gate.usesRelaxedModeration("marketing-studio-image", { moderation: "low" }),
    true
  )
  assert.equal(
    gate.usesRelaxedModeration("marketing-studio-image", {
      moderation: "auto",
    }),
    false
  )
  assert.equal(
    gate.usesRelaxedModeration("z-image-turbo", { moderation: "low" }),
    false
  )
  const done = {
    status: "completed",
    surface: "image",
    outputs: [
      { kind: "image", url: "https://cdn.test/a.png", r2Key: "u/a/0.png" },
    ],
    modelId: "marketing-studio-image",
  }
  assert.equal(
    rules.publishBlocker({ ...done, settings: { moderation: "auto" } }),
    null
  )
  assert.equal(
    rules.publishBlocker({ ...done, settings: { moderation: "low" } }),
    gate.MATURE_MESSAGES.publish
  )
  // The public reads exclude them too.
  assert.deepEqual(rules.publicFilter().$nor, [
    { modelId: "marketing-studio-image", "settings.moderation": "low" },
    // OpenAI documents the same control (decision 13.33).
    { modelId: "gpt-image-2", "settings.moderation": "low" },
    // And GPT Image 2.5 (decision 13.36).
    { modelId: "gpt-image-2.5", "settings.moderation": "low" },
  ])
  assert.equal(gate.usesRelaxedModeration("gpt-image-2", { moderation: "low" }), true)
})

// Against a real MongoDB ------------------------------------------------------

const ADMIN = "64e000000000000000000001"
const MEMBER = "64e000000000000000000002"
const VETERAN = "64e000000000000000000003"

const root = new URL("../", import.meta.url)
const href = (path) => new URL(path, root).href

// getCurrentUser reads the role from the user document (lib/auth/current-user.ts).
const CURRENT_USER_STUB = `data:text/javascript,${encodeURIComponent(`
import { UserError } from ${JSON.stringify(href("lib/studio/action-result.ts"))};
import { getCollections } from ${JSON.stringify(href("lib/db/collections.ts"))};
export { SIGN_IN_REQUIRED } from ${JSON.stringify(href("lib/auth/messages.ts"))};
export function isAuthAvailable() { return true; }
export async function getCurrentUserId() { return globalThis.__testUserId ?? null; }
export async function requireUserId(message) {
  const id = globalThis.__testUserId;
  if (!id) throw new UserError(message);
  return id;
}
export async function getCurrentUser() {
  const id = globalThis.__testUserId;
  if (!id) return null;
  const { users } = await getCollections();
  const user = await users.findOne({ _id: new globalThis.__ObjectId(id) });
  if (!user) return null;
  const role = user.role === "admin" ? "admin" : "user";
  return { id, email: user.email, role, isAdmin: role === "admin" };
}
`)}`

let h
let lib

before(async () => {
  h = await startHarness("artifix-test-mature", { MATURE_CONTENT_ENABLED: "1" })
  if (h.skip) return
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/lib/auth/current-user")
        return { url: CURRENT_USER_STUB, shortCircuit: true }
      return nextResolve(specifier, context)
    },
  })
  globalThis.__ObjectId = h.ObjectId
  mock.method(console, "info", () => {})
  await newUser(h.collections, h.ObjectId, ADMIN, undefined, { role: "admin" })
  await newUser(h.collections, h.ObjectId, MEMBER, undefined, {
    termsAcceptedAt: new Date(),
  })
  await newUser(h.collections, h.ObjectId, VETERAN, undefined, {
    createdAt: new Date(Date.now() - 200 * DAY),
    termsAcceptedAt: new Date(Date.now() - 200 * DAY),
  })
  lib = {
    admin: await import("../lib/admin/actions.ts"),
    status: await import("../lib/mature/status.ts"),
    mature: await import("../lib/mature/actions.ts"),
    generate: await import("../generation/actions.ts"),
    publish: await import("../lib/community/publish.ts"),
  }
}, SLOW)

after(async () => {
  delete globalThis.__ObjectId
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  await h.collections.generations.deleteMany({})
  await h.collections.rateLimits.deleteMany({})
  await h.collections.users.updateMany(
    {},
    {
      $unset: {
        matureGrant: "",
        matureGrantedBy: "",
        matureGrantedAt: "",
        matureOptIn: "",
      },
    }
  )
  as(null)
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  return true
}

const relaxedPlane = () => ({
  model: "marketing-studio-image",
  prompt: { text: "A perfume bottle on wet black stone" },
  media: {},
  settings: { moderation: "low" },
})

async function completedRun(userId, settings, createdAt = new Date()) {
  const id = randomUUID()
  await h.collections.generations.insertOne({
    _id: id,
    userId,
    surface: "image",
    modelId: "marketing-studio-image",
    modelPath: "marketing-studio/image/flare",
    prompt: "A perfume bottle",
    settings,
    media: [],
    status: "completed",
    cost: 0,
    outputs: [
      {
        kind: "image",
        url: `http://localhost:3105/media/u/${userId}/${id}/0.png`,
        r2Key: `u/${userId}/${id}/0.png`,
      },
    ],
    isPublic: false,
    createdAt,
    updatedAt: createdAt,
  })
  return id
}

test(
  "the usage rule reads completed generations per window from the database",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    for (const days of [5, 40, 75, 100, 130, 170])
      await completedRun(VETERAN, {}, new Date(Date.now() - days * DAY))
    const status = await lib.status.getMatureStatus(VETERAN)
    assert.deepEqual([status.eligible, status.via], [true, "usage"])
    // A new account never qualifies by usage.
    const member = await lib.status.getMatureStatus(MEMBER)
    assert.equal(member.eligible, false)
  }
)

test(
  "admin grant / block / reset: admins only, eligibility follows",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    as(MEMBER)
    assert.deepEqual(
      await lib.admin.setUserMatureGrant({ userId: MEMBER, grant: "granted" }),
      { ok: false, error: "Not found." },
      "a member cannot grant"
    )
    as(ADMIN)
    const granted = await lib.admin.setUserMatureGrant({
      userId: MEMBER,
      grant: "granted",
    })
    assert.deepEqual(granted, {
      ok: true,
      data: { eligible: true, grant: "granted" },
    })
    const stored = await h.collections.users.findOne({
      _id: new h.ObjectId(MEMBER),
    })
    assert.equal(stored.matureGrant, "granted")
    assert.equal(stored.matureGrantedBy, ADMIN)
    assert.ok(stored.matureGrantedAt instanceof Date)
    const blocked = await lib.admin.setUserMatureGrant({
      userId: MEMBER,
      grant: "blocked",
    })
    assert.deepEqual(blocked.data, { eligible: false, grant: "blocked" })
    const reset = await lib.admin.setUserMatureGrant({
      userId: MEMBER,
      grant: "auto",
    })
    assert.deepEqual(reset.data, { eligible: false, grant: "auto" })
    const after = await h.collections.users.findOne({
      _id: new h.ObjectId(MEMBER),
    })
    assert.equal(after.matureGrant, undefined)
    assert.equal(
      (
        await lib.admin.setUserMatureGrant({
          userId: MEMBER,
          grant: "everything",
        })
      ).ok,
      false
    )
  }
)

test(
  "the user's switch: refused while not eligible, on after a grant",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    as(MEMBER)
    assert.deepEqual(await lib.mature.getMatureContentState(), {
      ok: true,
      data: { eligible: false, optIn: false, enabled: false },
    })
    assert.deepEqual(await lib.mature.setMatureContent({ on: true }), {
      ok: false,
      error: "Mature content isn't available for your account.",
    })
    await lib.status.setMatureGrant(MEMBER, "granted", ADMIN)
    assert.deepEqual(await lib.mature.setMatureContent({ on: true }), {
      ok: true,
      data: { eligible: true, optIn: true, enabled: true },
    })
  }
)

test(
  "submit: a crafted relaxed moderation from a non-eligible user is refused before anything is sent",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const hf = fakeHiggsfield(t)
    as(MEMBER)
    const refused = await lib.generate.submitGeneration(relaxedPlane())
    assert.deepEqual(refused, {
      ok: false,
      error: gate.MATURE_MESSAGES.notAllowed,
    })
    assert.equal(hf.submits.length, 0)
    assert.equal(await h.collections.generations.countDocuments({}), 0)
    // Eligible but not opted in: still refused.
    await lib.status.setMatureGrant(MEMBER, "granted", ADMIN)
    assert.equal(
      (await lib.generate.submitGeneration(relaxedPlane())).ok,
      false
    )
    // Opted in: it goes through with moderation "low".
    await lib.status.setMatureOptIn(MEMBER, true)
    const accepted = await lib.generate.submitGeneration(relaxedPlane())
    assert.equal(accepted.ok, true, accepted.error)
    assert.equal(hf.submits.length, 1)
    assert.equal(JSON.parse(hf.submits[0].body).moderation, "low")
    // Standard moderation needs nothing.
    as(VETERAN)
    const standard = await lib.generate.submitGeneration({
      ...relaxedPlane(),
      settings: { moderation: "auto" },
    })
    assert.equal(standard.ok, true, standard.error)
  }
)

test(
  "publish: a relaxed-moderation run can never go to Community",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const relaxed = await completedRun(MEMBER, { moderation: "low" })
    await assert.rejects(
      lib.publish.publishOwned(MEMBER, relaxed),
      (error) => error.message === gate.MATURE_MESSAGES.publish
    )
    const doc = await h.collections.generations.findOne({ _id: relaxed })
    assert.equal(doc.isPublic, false)
    const standard = await completedRun(MEMBER, { moderation: "auto" })
    await lib.publish.publishOwned(MEMBER, standard)
    assert.equal(
      (await h.collections.generations.findOne({ _id: standard })).isPublic,
      true
    )
  }
)

test(
  "MATURE_CONTENT_ENABLED off: nobody is eligible, the server refuses relaxed moderation, admins cannot grant",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    const { resetEnvCache } = await import("../lib/env.ts")
    process.env.MATURE_CONTENT_ENABLED = ""
    resetEnvCache()
    t.after(() => {
      process.env.MATURE_CONTENT_ENABLED = "1"
      resetEnvCache()
    })
    for (const days of [5, 40, 75, 100, 130, 170])
      await completedRun(VETERAN, {}, new Date(Date.now() - days * DAY))
    for (const id of [VETERAN, ADMIN]) {
      const status = await lib.status.getMatureStatus(id)
      assert.deepEqual([status.eligible, status.enabled], [false, false], id)
    }
    await assert.rejects(
      lib.status.requireMatureAllowed(ADMIN, "marketing-studio-image", { moderation: "low" }),
      /relaxed|turned on|isn't/i
    )
    as(ADMIN)
    const grant = await lib.admin.setUserMatureGrant({ userId: VETERAN, grant: "granted" })
    assert.equal(grant.ok, false)
  }
)
