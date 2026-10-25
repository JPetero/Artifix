import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"

import { SLOW, newUser, startHarness } from "./generation-harness.mjs"

// Admin roles (decision 13.28): ADMIN_EMAILS promotes at account creation
// and at every sign-in, and demotes an env-made admin once removed; a
// manual grant (pnpm admin:grant) is never demoted by the list.
const LISTED = "64b000000000000000000041"
const OTHER = "64b000000000000000000042"
const MANUAL = "64b000000000000000000043"

let h
let lib

before(async () => {
  h = await startHarness("artifix-test-admin-role", {
    ADMIN_EMAILS: " Boss@Example.com , ops@example.com",
  })
  if (h.skip) return
  lib = {
    admin: await import("../lib/auth/admin.ts"),
    newUser: await import("../lib/auth/new-user.ts"),
    schema: await import("../lib/env-schema.ts"),
  }
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  await h.collections.users.deleteMany({})
  await h.collections.creditLedger.deleteMany({})
})

function needsMongo(t) {
  if (h.skip) {
    t.skip(h.skip)
    return false
  }
  return true
}

const role = async (id) => {
  const user = await h.collections.users.findOne({ _id: new h.ObjectId(id) })
  return [user.role, user.adminSource]
}

test("ADMIN_EMAILS parses as a lower-cased list and refuses junk", () => {
  const ok = lib.schema.parseServerEnv({
    ADMIN_EMAILS: "A@x.io, b@y.io,a@x.io",
  })
  assert.deepEqual(ok.env.ADMIN_EMAILS, ["a@x.io", "b@y.io"])
  assert.deepEqual(ok.issues, [])
  const bad = lib.schema.parseServerEnv({
    ADMIN_EMAILS: "a@x.io, not-an-email",
  })
  assert.deepEqual(
    bad.issues.map((i) => i.variable),
    ["ADMIN_EMAILS"]
  )
  assert.equal(lib.admin.isListedAdminEmail("BOSS@example.com"), true)
  assert.equal(lib.admin.isListedAdminEmail("someone@example.com"), false)
})

test("a listed email becomes an admin at account creation", SLOW, async (t) => {
  if (!needsMongo(t)) return
  for (const [id, email] of [
    [LISTED, "boss@example.com"],
    [OTHER, "user@example.com"],
  ])
    await h.collections.users.insertOne({
      _id: new h.ObjectId(id),
      email,
      emailVerified: null,
    })
  await lib.newUser.initializeNewUser(LISTED)
  await lib.newUser.initializeNewUser(OTHER)
  assert.deepEqual(await role(LISTED), ["admin", "env"])
  assert.deepEqual(await role(OTHER), ["user", undefined])
})

test(
  "sign-in sync: listed emails are promoted, removed ones demoted, manual grants kept",
  SLOW,
  async (t) => {
    if (!needsMongo(t)) return
    await newUser(h.collections, h.ObjectId, LISTED, undefined, {
      email: "ops@example.com",
    })
    await newUser(h.collections, h.ObjectId, OTHER, undefined, {
      email: "former@example.com",
      role: "admin",
      adminSource: "env",
    })
    await newUser(h.collections, h.ObjectId, MANUAL, undefined, {
      email: "manual@example.com",
      role: "admin",
      adminSource: "manual",
    })
    assert.equal(await lib.admin.syncAdminRole(LISTED), "promoted")
    assert.equal(await lib.admin.syncAdminRole(LISTED), "unchanged")
    assert.equal(
      await lib.admin.syncAdminRole(OTHER),
      "demoted",
      "removed from ADMIN_EMAILS"
    )
    assert.equal(
      await lib.admin.syncAdminRole(MANUAL),
      "unchanged",
      "a manual grant is not the list's to revoke"
    )
    assert.deepEqual(await role(LISTED), ["admin", "env"])
    assert.deepEqual(await role(OTHER), ["user", undefined])
    assert.deepEqual(await role(MANUAL), ["admin", "manual"])
    // Removing the email later demotes at the next sign-in.
    assert.equal(
      await lib.admin.syncAdminRole(LISTED, { list: ["boss@example.com"] }),
      "demoted"
    )
    assert.deepEqual(await role(LISTED), ["user", undefined])
  }
)
