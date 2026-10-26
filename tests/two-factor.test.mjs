import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"
import { SLOW, startHarness } from "./generation-harness.mjs"

registerTsResolver()

// Admin two-factor sign-in (decision 13.37): RFC 6238 vectors, drift, the
// session gate (pending until verified, expiry, revocation after 5 wrong
// codes), the single-use bootstrap code, replay refusal, recovery codes
// used once, and normal users untouched.

const totp = await import("../lib/auth/totp.ts")

// RFC 6238 appendix B, SHA-1 seed "12345678901234567890"; the RFC lists 8
// digits, a 6-digit code is the same value modulo 10^6.
const RFC_SECRET = totp.base32Encode(Buffer.from("12345678901234567890"))
const VECTORS = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
]

test("RFC 6238 SHA-1 vectors, 8 and 6 digits", () => {
  for (const [seconds, code] of VECTORS) {
    assert.equal(totp.totp(RFC_SECRET, seconds * 1000, 8), code, String(seconds))
    assert.equal(totp.totp(RFC_SECRET, seconds * 1000), code.slice(2), String(seconds))
  }
  assert.equal(totp.base32Decode(RFC_SECRET).toString(), "12345678901234567890")
})

test("one step of drift either way is accepted, two are not; malformed codes never match", () => {
  const now = 1_700_000_000_000
  const at = (offset) => totp.totp(RFC_SECRET, now + offset * 30_000)
  assert.equal(totp.matchTotp(RFC_SECRET, at(0), now), totp.totpStep(now))
  assert.equal(totp.matchTotp(RFC_SECRET, at(-1), now), totp.totpStep(now) - 1)
  assert.equal(totp.matchTotp(RFC_SECRET, at(1), now), totp.totpStep(now) + 1)
  assert.equal(totp.matchTotp(RFC_SECRET, at(2), now), null)
  assert.equal(totp.matchTotp(RFC_SECRET, at(-2), now), null)
  for (const bad of ["", "12345", "1234567", "abcdef", "12 34 5"]) assert.equal(totp.matchTotp(RFC_SECRET, bad, now), null)
  const uri = totp.otpauthUri(RFC_SECRET, "admin@artifix.test")
  assert.match(uri, /^otpauth:\/\/totp\/Artifix%3Aadmin%40artifix\.test\?/)
  assert.match(uri, /issuer=Artifix/)
  assert.match(uri, /algorithm=SHA1&digits=6&period=30/)
  const codes = totp.generateRecoveryCodes()
  assert.equal(codes.length, 10)
  assert.equal(new Set(codes).size, 10)
  assert.ok(codes.every((code) => /^[a-z2-7]{5}-[a-z2-7]{5}$/.test(code)))
})

// ---------------------------------------------------------------- the gate

let h
let tf
let db
let sms
let smsLib

before(async () => {
  h = await startHarness("artifix-test-two-factor", {
    ADMIN_EMAILS: "listed@artifix.test",
    SUPPORT_EMAILS: "helpdesk@artifix.test",
    ADMIN_RECOVERY_PHONES: "+15550001111,+15550002222",
    OWNER_RECOVERY_EMAIL: "owner@artifix.test",
  })
  if (h.skip) return
  tf = await import("../lib/auth/two-factor.ts")
  sms = await import("../lib/auth/sms-recovery.ts")
  smsLib = await import("../lib/sms/index.ts")
  db = (await import("../lib/db/mongo.ts")).getDb
}, SLOW)

after(async () => {
  if (h && !h.skip) await h.stop()
})

beforeEach(async () => {
  if (!h || h.skip) return
  const database = await db()
  await Promise.all(["users", "sessions", "two_factor", "session_two_factor", "rate_limits"].map((name) => database.collection(name).deleteMany({})))
})

function needsMongo(t) {
  if (!h || h.skip) {
    t.skip(h?.skip ?? "no harness")
    return false
  }
  return true
}

let tokens = 0
async function account(email, extra = {}) {
  const database = await db()
  const _id = new h.ObjectId()
  await database.collection("users").insertOne({ _id, email, role: "user", plan: "free", credits: { subscription: 0, topup: 0 }, createdAt: new Date(), ...extra })
  return { id: _id.toHexString(), _id, email, role: extra.role ?? "user", twoFactorEnabled: extra.twoFactorEnabled }
}
async function session(user, now = new Date()) {
  const sessionToken = `token-${++tokens}-${Math.random()}`
  const expires = new Date(now.getTime() + 30 * 24 * 3600_000)
  await (await db()).collection("sessions").insertOne({ sessionToken, userId: user._id, expires })
  return { sessionToken, expires }
}
const gate = (user, s, now) => tf.gateSession(user, s, now)
const pendingUser = (s, now) => tf.pendingUserFor(s.sessionToken, now)
const sessionExists = async (s) => Boolean(await (await db()).collection("sessions").findOne({ sessionToken: s.sessionToken }))

async function enroll(user, s, now = new Date()) {
  const code = await tf.issueBootstrapCode(user.id, now)
  assert.deepEqual(await tf.redeemBootstrap(await pendingUser(s, now), code, now), { ok: true })
  const secret = await tf.enrollmentSecret(await pendingUser(s, now), now)
  const result = await tf.confirmEnrollment(await pendingUser(s, now), totp.totp(secret, now.getTime()), now)
  assert.equal(result.ok, true)
  return { secret, recoveryCodes: result.recoveryCodes, bootstrap: code }
}

test("normal users pass; admins, listed emails and enrolled (even demoted) accounts are pending", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const member = await account("member@artifix.test")
  assert.equal(await gate(member, await session(member)), "ok")
  for (const user of [
    await account("admin@artifix.test", { role: "admin" }),
    await account("listed@artifix.test"),
    await account("demoted@artifix.test", { twoFactorEnabled: true }),
    await account("helpdesk@artifix.test"),
    await account("support@artifix.test", { role: "support" }),
  ])
    assert.equal(await gate(user, await session(user)), "pending", user.email)
})

test("enrollment needs the single-use bootstrap code; then the session is verified for 12 hours", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const now = new Date("2026-10-25T10:00:00Z")
  const admin = await account("admin@artifix.test", { role: "admin" })
  const s = await session(admin, now)
  assert.equal(await gate(admin, s, now), "pending")
  // Without a bootstrap code there is no secret to show.
  assert.equal(await tf.enrollmentSecret(await pendingUser(s, now), now), null)
  assert.equal((await tf.redeemBootstrap(await pendingUser(s, now), "aaaa-bbbb-cccc-dddd", now)).ok, false)
  const { recoveryCodes, bootstrap } = await enroll(admin, s, now)
  assert.equal(recoveryCodes.length, 10)
  assert.equal(await gate(admin, s, now), "ok")
  const stored = await (await db()).collection("two_factor").findOne({ _id: admin.id })
  assert.ok(stored.secretSealed.startsWith("v1."), "sealed at rest")
  assert.ok(!JSON.stringify(stored).includes(recoveryCodes[0]), "recovery codes stored as hashes")
  assert.equal((await (await db()).collection("users").findOne({ _id: admin._id })).twoFactorEnabled, true)
  // The bootstrap code was used up.
  const other = await session(admin, now)
  assert.equal((await tf.redeemBootstrap(await pendingUser(other, now), bootstrap, now)).ok, false)
  // 12 hours later the session needs a code again.
  assert.equal(await gate(admin, s, new Date(now.getTime() + 12 * 3600_000 + 1000)), "pending")
})

test("a right code after the enrollment window closed says expired, not wrong, and ends the sign-in", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const now = new Date("2026-10-25T10:00:00Z")
  const admin = await account("admin@artifix.test", { role: "admin" })
  const s = await session(admin, now)
  const code = await tf.issueBootstrapCode(admin.id, now)
  assert.deepEqual(await tf.redeemBootstrap(await pendingUser(s, now), code, now), { ok: true })
  const secret = await tf.enrollmentSecret(await pendingUser(s, now), now)
  const late = new Date(now.getTime() + 16 * 60_000)
  const result = await tf.confirmEnrollment(await pendingUser(s, late), totp.totp(secret, late.getTime()), late)
  assert.deepEqual(result, { ok: false, reason: "expired" })
  assert.equal(await sessionExists(s), false)
})

test("a code is accepted once (replay refused); a recovery code works once", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const now = new Date("2026-10-25T10:00:00Z")
  const admin = await account("admin@artifix.test", { role: "admin" })
  const { secret, recoveryCodes } = await enroll(admin, await session(admin, now), now)
  const later = new Date(now.getTime() + 60_000)
  const code = totp.totp(secret, later.getTime())
  const a = await session(admin, later)
  const b = await session(admin, later)
  assert.deepEqual(await tf.verifySecondFactor(await pendingUser(a, later), code, later), { ok: true })
  assert.equal(await gate(admin, a, later), "ok")
  const replay = await tf.verifySecondFactor(await pendingUser(b, later), code, later)
  assert.equal(replay.ok, false)
  assert.equal(await gate(admin, b, later), "pending")
  // Recovery code: once.
  const c = await session(admin, later)
  assert.deepEqual(await tf.verifySecondFactor(await pendingUser(c, later), recoveryCodes[3], later), { ok: true })
  const d = await session(admin, later)
  assert.equal((await tf.verifySecondFactor(await pendingUser(d, later), recoveryCodes[3], later)).ok, false)
})

test("five wrong codes revoke the session; a pending session expires after 15 minutes", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const now = new Date("2026-10-25T10:00:00Z")
  const admin = await account("admin@artifix.test", { role: "admin" })
  await enroll(admin, await session(admin, now), now)
  const s = await session(admin, now)
  assert.equal(await gate(admin, s, now), "pending")
  for (let i = 1; i <= 4; i++) {
    const result = await tf.verifySecondFactor(await pendingUser(s, now), "000000", now)
    assert.deepEqual(result, { ok: false, reason: "wrong", left: 5 - i })
  }
  assert.deepEqual(await tf.verifySecondFactor(await pendingUser(s, now), "000000", now), { ok: false, reason: "revoked" })
  assert.equal(await sessionExists(s), false)
  assert.equal(await pendingUser(s, now), null)
  // A fresh session left pending is revoked after 15 minutes.
  const idle = await session(admin, now)
  assert.equal(await gate(admin, idle, now), "pending")
  assert.equal(await gate(admin, idle, new Date(now.getTime() + 16 * 60_000)), "pending")
  assert.equal(await sessionExists(idle), false)
})

test("the break-glass reset clears enrollment and revokes every session; the requirement stays", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const admin = await account("admin@artifix.test", { role: "admin" })
  const s = await session(admin)
  await enroll(admin, s)
  assert.equal(await gate(admin, s), "ok")
  assert.equal(await tf.resetTwoFactor(admin.id), true)
  assert.equal(await sessionExists(s), false)
  const fresh = await session(admin)
  const user = await pendingUser(fresh)
  assert.equal(user.enrolled, false)
  assert.equal(await gate({ ...admin, role: "user", twoFactorEnabled: true }, fresh), "pending")
})

// ---------------------------------------------------------------- SMS recovery

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

function latest(dir, suffix) {
  const files = readdirSync(dir).filter((name) => name.endsWith(suffix)).map((name) => join(dir, name))
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  return files[0] ? readFileSync(files[0], "utf8") : ""
}
const smsCode = () => /code is: (\d{6})/.exec(latest(smsLib.devSmsDir(), "-1111-code.txt"))[1]

test("numbers are masked; the Twilio adapter speaks the documented Verify and Messages calls", async (t) => {
  assert.equal(smsLib.maskPhone("+639766480000"), "+63•••••0000")
  const { getEnv, resetEnvCache } = await import("../lib/env.ts")
  const saved = { ...process.env }
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: "ACtest123", TWILIO_AUTH_TOKEN: "token123", TWILIO_VERIFY_SERVICE_SID: "VAtest123", TWILIO_MESSAGING_SERVICE_SID: "MGtest123" })
  resetEnvCache()
  t.after(() => {
    for (const key of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VERIFY_SERVICE_SID", "TWILIO_MESSAGING_SERVICE_SID"]) if (saved[key] === undefined) delete process.env[key]
    resetEnvCache()
  })
  assert.equal(getEnv().TWILIO_VERIFY_SERVICE_SID, "VAtest123")
  const calls = []
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), body: String(init.body), auth: init.headers.Authorization })
    return Response.json(String(url).endsWith("VerificationCheck") ? { status: "approved" } : { status: "pending", sid: "x" }, { status: 201 })
  })
  const provider = smsLib.getSmsProvider()
  assert.equal(provider.id, "twilio")
  await provider.startVerification("+15550001111")
  assert.equal(await provider.checkVerification("+15550001111", "123456"), true)
  assert.equal(await provider.sendNotice("+15550001111", "hello"), true)
  assert.deepEqual(calls.map((c) => c.url), [
    "https://verify.twilio.com/v2/Services/VAtest123/Verifications",
    "https://verify.twilio.com/v2/Services/VAtest123/VerificationCheck",
    "https://api.twilio.com/2010-04-01/Accounts/ACtest123/Messages.json",
  ])
  assert.equal(calls[0].body, "To=%2B15550001111&Channel=sms")
  assert.equal(calls[1].body, "To=%2B15550001111&Code=123456")
  assert.match(calls[2].body, /MessagingServiceSid=MGtest123/)
  assert.equal(calls[0].auth, `Basic ${Buffer.from("ACtest123:token123").toString("base64")}`)
})

test("SMS recovery: email + SMS code schedule a reset 24 h out (cancelable), it never signs in, then enrollment needs no bootstrap", SLOW, async (t) => {
  if (!needsMongo(t)) return
  t.mock.method(console, "info", () => {})
  const now = new Date("2026-10-25T10:00:00Z")
  const admin = await account("admin@artifix.test", { role: "admin" })
  await enroll(admin, await session(admin, now), now)
  assert.deepEqual(sms.recoveryPhoneChoices().map((p) => p.label), ["+15•••••1111", "+15•••••2222"])
  const s = await session(admin, now)
  assert.equal(await gate(admin, s, now), "pending")
  assert.deepEqual(await sms.sendRecoverySms(await pendingUser(s, now), 0, now), { ok: true })
  const scheduled = await sms.confirmRecoverySms(await pendingUser(s, now), smsCode(), now)
  assert.equal(scheduled.ok, true)
  assert.equal(scheduled.effectiveAt.getTime(), now.getTime() + 24 * 3600_000)
  // SMS never signs in.
  assert.equal(await gate(admin, s, now), "pending")
  // Everyone was told, with a cancel link; numbers are masked in the notices.
  const notice = latest(join(process.cwd(), ".data", "dev-mail"), "owner@artifix.test-2fa-reset-pending.txt")
  const token = /token=([A-Za-z0-9_-]+)/.exec(notice)[1]
  assert.ok(latest(smsLib.devSmsDir(), "-2222-notice.txt").includes("+15•••••2222"))
  // Cancel, then schedule again and let it run out.
  assert.equal(await sms.cancelSmsReset(token, now), true)
  assert.equal(await sms.cancelSmsReset(token, now), false)
  assert.equal((await pendingUser(s, now)).resetPendingUntil, null)
  await sms.sendRecoverySms(await pendingUser(s, now), 0, now)
  assert.equal((await sms.confirmRecoverySms(await pendingUser(s, now), smsCode(), now)).ok, true)
  const day = new Date(now.getTime() + 24 * 3600_000 + 1000)
  const fresh = await session(admin, day)
  const user = await pendingUser(fresh, day)
  assert.deepEqual([user.enrolled, user.recovered], [false, true])
  assert.equal(await tf.startRecoveredEnrollment(user, day), true)
  const secret = await tf.enrollmentSecret(await pendingUser(fresh, day), day)
  assert.ok(secret, "no bootstrap code was needed")
  assert.equal((await tf.confirmEnrollment(await pendingUser(fresh, day), totp.totp(secret, day.getTime()), day)).ok, true)
})

test("SMS limits: 3 sends an hour, 5 wrong codes revoke the session", SLOW, async (t) => {
  if (!needsMongo(t)) return
  t.mock.method(console, "info", () => {})
  const now = new Date("2026-10-25T10:00:00Z")
  const admin = await account("admin@artifix.test", { role: "admin" })
  await enroll(admin, await session(admin, now), now)
  const s = await session(admin, now)
  await gate(admin, s, now)
  for (let i = 0; i < 3; i++) assert.equal((await sms.sendRecoverySms(await pendingUser(s, now), 1, now)).ok, true)
  assert.equal((await sms.sendRecoverySms(await pendingUser(s, now), 1, now)).ok, false)
  for (let i = 0; i < 4; i++) assert.equal((await sms.confirmRecoverySms(await pendingUser(s, now), "000000", now)).revoked, undefined)
  assert.equal((await sms.confirmRecoverySms(await pendingUser(s, now), "000000", now)).revoked, true)
  assert.equal(await sessionExists(s), false)
})

test("owner package unlock code (13.67): enrolled only, TOTP once (shared with sign-in), recovery once", SLOW, async (t) => {
  if (!needsMongo(t)) return
  const now = new Date("2026-10-26T12:00:00Z")
  const admin = await account("owner-pkg@artifix.test", { role: "admin" })
  // Not enrolled: never accepted.
  assert.equal(await tf.verifyAuthenticatorCode(admin.id, "123456", now), false)
  const s = await session(admin, now)
  await gate(admin, s, now)
  const { secret, recoveryCodes } = await enroll(admin, s, now)
  const later = new Date(now.getTime() + 90_000)
  const code = totp.totp(secret, later.getTime())
  assert.equal(await tf.verifyAuthenticatorCode(admin.id, "000000", later), code === "000000")
  assert.equal(await tf.verifyAuthenticatorCode(admin.id, code, later), true)
  // The same step again is a replay, for the unlock and for sign-in alike.
  assert.equal(await tf.verifyAuthenticatorCode(admin.id, code, later), false)
  assert.equal(await tf.verifyAuthenticatorCode(admin.id, recoveryCodes[0], later), true)
  assert.equal(await tf.verifyAuthenticatorCode(admin.id, recoveryCodes[0], later), false)
  assert.equal(await tf.verifyAuthenticatorCode(admin.id, "not-a-code", later), false)
})
