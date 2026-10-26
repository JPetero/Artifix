import "server-only"

import { createHash, randomBytes } from "node:crypto"

import { ObjectId, type Db } from "mongodb"

import { getDb } from "@/lib/db/mongo"
import { COLLECTION_NAMES } from "@/lib/db/names"
import { getEnv } from "@/lib/env"
import { seal, unseal } from "@/lib/payouts/seal"
import { consumeRateLimit } from "@/lib/rate-limit"

import { isListedAdminEmail, isListedSupportEmail } from "./admin"
import { securityEvent } from "./security-events"
import { SESSION_MAX_AGE_SECONDS } from "./constants"
import {
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashCode,
  matchTotp,
} from "./totp"

/**
 * Two-factor sign-in (decision 13.37). Admins, every ADMIN_EMAILS address
 * and every account that ever enrolled must enter an authenticator code
 * after the magic link. Until then the session is "pending": the Auth.js
 * session callback answers it without a user (auth.ts), so every page,
 * server action and route handler treats it as signed out, and the root
 * layout sends its pages to /login/2fa.
 *
 * - `two_factor` (one document per user id): the sealed TOTP secret, the
 *   last accepted step (replays are refused), recovery code hashes, and the
 *   one-time bootstrap code hash an operator issues for the first
 *   enrollment (`pnpm admin:2fa-bootstrap`), so an email alone can never
 *   enroll an authenticator.
 * - `session_two_factor` (one document per session, keyed by the SHA-256
 *   of its token): pending since when, verified until when, failed attempts.
 *
 * A verification lasts ADMIN_2FA_SESSION_HOURS (12) and ends at sign-out; a
 * session left pending for 15 minutes, or with 5 wrong codes, is revoked.
 */

export const PENDING_MAX_MS = 15 * 60_000
export const MAX_FAILURES = 5
export const BOOTSTRAP_TTL_MS = 30 * 60_000
const ENROLL_TTL_MS = 15 * 60_000
export const TWO_FACTOR_LIMIT = {
  scope: "auth:2fa",
  limit: MAX_FAILURES,
  windowMs: 10 * 60_000,
} as const

export type TwoFactorDocument = {
  _id: string
  secretSealed?: string
  enabledAt?: Date
  lastStep?: number
  recovery?: { hash: string; usedAt?: Date }[]
  bootstrapHash?: string
  bootstrapExpiresAt?: Date
  pendingSecretSealed?: string
  pendingSessionHash?: string
  pendingExpiresAt?: Date
  /** A lost-authenticator reset by SMS, waiting out its delay (sms-recovery.ts). */
  smsReset?: {
    requestedAt: Date
    effectiveAt: Date
    cancelTokenHash: string
    phoneMask: string
  }
  /** Set when an SMS reset took effect: the next enrollment needs no bootstrap code. */
  enrollWithoutBootstrap?: boolean
  updatedAt: Date
}

export type SessionTwoFactorDocument = {
  _id: string
  userId: string
  pendingSince: Date
  verifiedAt?: Date
  verifiedUntil?: Date
  failures: number
  /** SMS recovery: the number picked (an index into ADMIN_RECOVERY_PHONES) and wrong codes. */
  smsPhoneIndex?: number
  smsFailures?: number
  purgeAt: Date
}

export type GateUser = {
  id: string
  email?: string | null
  role?: string | null
  twoFactorEnabled?: boolean | null
}

export type GateResult = "ok" | "pending"

async function collections(db?: Db) {
  const database = db ?? (await getDb())
  return {
    users: database.collection(COLLECTION_NAMES.users),
    twoFactor: database.collection<TwoFactorDocument>(
      COLLECTION_NAMES.twoFactor
    ),
    sessions2fa: database.collection<SessionTwoFactorDocument>(
      COLLECTION_NAMES.sessionTwoFactor
    ),
    authSessions: database.collection(COLLECTION_NAMES.sessions),
  }
}

export function tokenHash(sessionToken: string): string {
  return createHash("sha256").update(sessionToken).digest("hex")
}

/** Admins, ADMIN_EMAILS addresses and enrolled accounts need a code. */
export function requiresTwoFactor(user: GateUser): boolean {
  return (
    user.role === "admin" ||
    user.role === "support" ||
    Boolean(user.twoFactorEnabled) ||
    (user.email
      ? isListedAdminEmail(user.email) || isListedSupportEmail(user.email)
      : false)
  )
}

function verifiedHours(): number {
  return getEnv().ADMIN_2FA_SESSION_HOURS ?? 12
}

/** Deletes the Auth.js session and its 2FA state: a new magic link is needed. */
export async function revokeSession(sessionToken: string): Promise<void> {
  const { authSessions, sessions2fa } = await collections()
  await Promise.all([
    authSessions.deleteOne({ sessionToken }),
    sessions2fa.deleteOne({ _id: tokenHash(sessionToken) }),
  ])
}

/**
 * The session's state for a user who needs a code. Called by the Auth.js
 * session callback on every request of such a user (one read).
 */
export async function gateSession(
  user: GateUser,
  session: { sessionToken?: string; expires: Date | string },
  now: Date = new Date()
): Promise<GateResult> {
  if (!requiresTwoFactor(user)) return "ok"
  const token = session.sessionToken
  if (!token) return "pending"
  const { sessions2fa } = await collections()
  const id = tokenHash(token)
  const expires = new Date(session.expires)
  const createdAt = new Date(expires.getTime() - SESSION_MAX_AGE_SECONDS * 1000)
  let state = await sessions2fa.findOne({ _id: id })
  if (!state) {
    await sessions2fa
      .updateOne(
        { _id: id },
        {
          $setOnInsert: {
            userId: user.id,
            pendingSince: createdAt < now ? createdAt : now,
            failures: 0,
            purgeAt: expires,
          },
        },
        { upsert: true }
      )
      .catch(() => undefined)
    state = await sessions2fa.findOne({ _id: id })
    if (!state) return "pending"
  }
  if (state.userId !== user.id) return "pending"
  if (state.verifiedUntil && state.verifiedUntil > now) return "ok"
  // A verification ran out: the session waits for a code again.
  if (state.verifiedUntil) {
    await sessions2fa.updateOne(
      { _id: id, verifiedUntil: state.verifiedUntil },
      {
        $set: { pendingSince: now },
        $unset: { verifiedUntil: "", verifiedAt: "" },
      }
    )
    return "pending"
  }
  if (now.getTime() - state.pendingSince.getTime() > PENDING_MAX_MS) {
    await revokeSession(token)
    return "pending"
  }
  return "pending"
}

/** Clears a session's 2FA state (sign-out). */
export async function forgetSession(sessionToken: string): Promise<void> {
  const { sessions2fa } = await collections()
  await sessions2fa.deleteOne({ _id: tokenHash(sessionToken) })
}

// The pending user ---------------------------------------------------------------

export type PendingUser = {
  id: string
  email: string
  sessionToken: string
  enrolled: boolean
  /** This session redeemed a bootstrap code and may finish enrolling. */
  enrolling: boolean
  /** An SMS reset took effect: enrollment needs no bootstrap code. */
  recovered: boolean
  /** An SMS reset is waiting out its delay. */
  resetPendingUntil: Date | null
}

/** The user behind a session token, straight from the database (pending sessions have no `auth()` user). */
export async function pendingUserFor(
  sessionToken: string | null,
  now: Date = new Date()
): Promise<PendingUser | null> {
  if (!sessionToken) return null
  const { authSessions, users, twoFactor } = await collections()
  const session = await authSessions.findOne({ sessionToken })
  if (!session || new Date(session.expires as Date) <= now) return null
  const userId = session.userId as ObjectId
  const user = await users.findOne({ _id: userId })
  if (!user?.email) return null
  const id = userId.toHexString()
  await applyDueSmsReset(id, now)
  const doc = await twoFactor.findOne({ _id: id })
  return {
    id,
    email: String(user.email),
    sessionToken,
    enrolled: Boolean(doc?.enabledAt && doc.secretSealed),
    enrolling: Boolean(
      doc?.pendingSecretSealed &&
      doc.pendingSessionHash === tokenHash(sessionToken) &&
      doc.pendingExpiresAt &&
      doc.pendingExpiresAt > now
    ),
    recovered: Boolean(doc?.enrollWithoutBootstrap),
    resetPendingUntil: doc?.smsReset?.effectiveAt ?? null,
  }
}

/** An SMS reset whose delay has passed takes effect (decision 13.37). */
export async function applyDueSmsReset(
  userId: string,
  now: Date
): Promise<boolean> {
  const { twoFactor } = await collections()
  const applied = await twoFactor.updateOne(
    { _id: userId, "smsReset.effectiveAt": { $lte: now } },
    {
      $set: { enrollWithoutBootstrap: true, updatedAt: now },
      $unset: {
        smsReset: "",
        secretSealed: "",
        enabledAt: "",
        lastStep: "",
        recovery: "",
      },
    }
  )
  if (applied.modifiedCount === 1)
    await securityEvent("reset_completed", { id: userId })
  return applied.modifiedCount === 1
}

/** After an SMS reset: this session may enroll a new authenticator. */
export async function startRecoveredEnrollment(
  user: PendingUser,
  now: Date = new Date()
): Promise<boolean> {
  if (!user.recovered || user.enrolled) return false
  const { twoFactor } = await collections()
  const started = await twoFactor.updateOne(
    {
      _id: user.id,
      enrollWithoutBootstrap: true,
      enabledAt: { $exists: false },
    },
    {
      $set: {
        pendingSecretSealed: seal(
          { secret: generateTotpSecret() },
          "admin-totp-v1"
        ),
        pendingSessionHash: tokenHash(user.sessionToken),
        pendingExpiresAt: new Date(now.getTime() + ENROLL_TTL_MS),
        updatedAt: now,
      },
      $unset: { enrollWithoutBootstrap: "" },
    }
  )
  return started.modifiedCount === 1
}

/** Session-level helpers for SMS recovery (sms-recovery.ts). */
export async function sessionState(sessionToken: string) {
  const { sessions2fa } = await collections()
  return sessions2fa.findOne({ _id: tokenHash(sessionToken) })
}

export async function updateSessionState(
  sessionToken: string,
  update: Partial<
    Pick<SessionTwoFactorDocument, "smsPhoneIndex" | "smsFailures">
  >,
  increment?: "smsFailures"
): Promise<SessionTwoFactorDocument | null> {
  const { sessions2fa } = await collections()
  return sessions2fa.findOneAndUpdate(
    { _id: tokenHash(sessionToken) },
    {
      ...(Object.keys(update).length ? { $set: update } : {}),
      ...(increment ? { $inc: { [increment]: 1 } } : {}),
    },
    { returnDocument: "after" }
  )
}

export async function twoFactorCollection() {
  return (await collections()).twoFactor
}

// Attempts -------------------------------------------------------------------------

export type AttemptResult =
  | { ok: true }
  | { ok: false; reason: "wrong"; left: number }
  | { ok: false; reason: "revoked" }
  /** The enrollment window closed: the session is revoked, not counted as a wrong code. */
  | { ok: false; reason: "expired" }

/** One failed attempt: 5 on the session or 5 in 10 minutes for the user revoke it. */
async function fail(user: PendingUser, now: Date): Promise<AttemptResult> {
  const { sessions2fa } = await collections()
  const state = await sessions2fa.findOneAndUpdate(
    { _id: tokenHash(user.sessionToken) },
    { $inc: { failures: 1 } },
    { returnDocument: "after" }
  )
  const limit = await consumeRateLimit(TWO_FACTOR_LIMIT, user.id, { now })
  const failures = state?.failures ?? MAX_FAILURES
  if (failures >= MAX_FAILURES || !limit.allowed) {
    await revokeSession(user.sessionToken)
    await securityEvent("session_revoked", user, ["Five wrong codes in a row."])
    return { ok: false, reason: "revoked" }
  }
  return { ok: false, reason: "wrong", left: MAX_FAILURES - failures }
}

async function markVerified(user: PendingUser, now: Date): Promise<void> {
  const { sessions2fa } = await collections()
  const until = new Date(now.getTime() + verifiedHours() * 3600_000)
  await sessions2fa.updateOne(
    { _id: tokenHash(user.sessionToken) },
    {
      $set: {
        userId: user.id,
        verifiedAt: now,
        verifiedUntil: until,
        failures: 0,
      },
      $setOnInsert: {
        pendingSince: now,
        purgeAt: new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000),
      },
    },
    { upsert: true }
  )
}

function secretOf(sealed: string | undefined): string | null {
  if (!sealed) return null
  try {
    return unseal(sealed, "admin-totp-v1").secret ?? null
  } catch {
    return null
  }
}

/**
 * Verifies a TOTP (or a recovery code) for a pending session. A TOTP step
 * is accepted once: the step must be above the last one accepted.
 */
export async function verifySecondFactor(
  user: PendingUser,
  code: string,
  now: Date = new Date()
): Promise<AttemptResult> {
  const { twoFactor } = await collections()
  const doc = await twoFactor.findOne({ _id: user.id })
  const secret = secretOf(doc?.secretSealed)
  if (!doc?.enabledAt || !secret) return fail(user, now)
  const clean = code.trim()
  if (/^\d{3}\s?\d{3}$/.test(clean)) {
    const step = matchTotp(secret, clean.replace(/\s/g, ""), now.getTime())
    if (step === null) return fail(user, now)
    const accepted = await twoFactor.updateOne(
      {
        _id: user.id,
        $or: [{ lastStep: { $exists: false } }, { lastStep: { $lt: step } }],
      },
      { $set: { lastStep: step, updatedAt: now } }
    )
    if (accepted.modifiedCount !== 1) return fail(user, now)
    await markVerified(user, now)
    return { ok: true }
  }
  // A recovery code: used once.
  const hash = hashCode(clean)
  const used = await twoFactor.updateOne(
    {
      _id: user.id,
      recovery: { $elemMatch: { hash, usedAt: { $exists: false } } },
    },
    { $set: { "recovery.$.usedAt": now, updatedAt: now } }
  )
  if (used.modifiedCount !== 1) return fail(user, now)
  await securityEvent("recovery_code_used", user)
  await markVerified(user, now)
  return { ok: true }
}

/**
 * An authenticator (or recovery) code for an account outside a sign-in:
 * the owner package unlock (decision 13.67). Same rules as sign-in: the
 * account must have enrolled, a TOTP step is accepted once (above the last
 * one accepted, shared with sign-in), and a recovery code works once.
 * Attempt limits belong to the caller.
 */
export async function verifyAuthenticatorCode(
  userId: string,
  code: string,
  now: Date = new Date()
): Promise<boolean> {
  const { twoFactor } = await collections()
  const doc = await twoFactor.findOne({ _id: userId })
  const secret = secretOf(doc?.secretSealed)
  if (!doc?.enabledAt || !secret) return false
  const clean = code.trim()
  if (/^\d{3}\s?\d{3}$/.test(clean)) {
    const step = matchTotp(secret, clean.replace(/\s/g, ""), now.getTime())
    if (step === null) return false
    const accepted = await twoFactor.updateOne(
      {
        _id: userId,
        $or: [{ lastStep: { $exists: false } }, { lastStep: { $lt: step } }],
      },
      { $set: { lastStep: step, updatedAt: now } }
    )
    return accepted.modifiedCount === 1
  }
  const used = await twoFactor.updateOne(
    {
      _id: userId,
      recovery: {
        $elemMatch: { hash: hashCode(clean), usedAt: { $exists: false } },
      },
    },
    { $set: { "recovery.$.usedAt": now, updatedAt: now } }
  )
  return used.modifiedCount === 1
}

// Enrollment ------------------------------------------------------------------------

/** `pnpm admin:2fa-bootstrap`: a single-use code valid for 30 minutes. */
export async function issueBootstrapCode(
  userId: string,
  now: Date = new Date(),
  db?: Db
): Promise<string> {
  const { twoFactor } = await collections(db)
  const raw = base32Encode(randomBytes(10)).toLowerCase()
  const code = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`
  await twoFactor.updateOne(
    { _id: userId },
    {
      $set: {
        bootstrapHash: hashCode(code),
        bootstrapExpiresAt: new Date(now.getTime() + BOOTSTRAP_TTL_MS),
        updatedAt: now,
      },
    },
    { upsert: true }
  )
  await securityEvent("bootstrap_issued", { id: userId })
  return code
}

/**
 * Redeems a bootstrap code (single use) and starts enrollment for this
 * session: a new secret, sealed, that only this session can confirm.
 */
export async function redeemBootstrap(
  user: PendingUser,
  code: string,
  now: Date = new Date()
): Promise<AttemptResult> {
  if (user.enrolled) return fail(user, now)
  const { twoFactor } = await collections()
  const secret = generateTotpSecret()
  const redeemed = await twoFactor.updateOne(
    {
      _id: user.id,
      bootstrapHash: hashCode(code),
      bootstrapExpiresAt: { $gt: now },
      enabledAt: { $exists: false },
    },
    {
      $set: {
        pendingSecretSealed: seal({ secret }, "admin-totp-v1"),
        pendingSessionHash: tokenHash(user.sessionToken),
        pendingExpiresAt: new Date(now.getTime() + ENROLL_TTL_MS),
        updatedAt: now,
      },
      $unset: { bootstrapHash: "", bootstrapExpiresAt: "" },
    }
  )
  if (redeemed.modifiedCount !== 1) return fail(user, now)
  return { ok: true }
}

/** The secret this session is enrolling (for the QR code), or null. */
export async function enrollmentSecret(
  user: PendingUser,
  now: Date = new Date()
): Promise<string | null> {
  if (!user.enrolling) return null
  const { twoFactor } = await collections()
  const doc = await twoFactor.findOne({ _id: user.id })
  if (!doc?.pendingExpiresAt || doc.pendingExpiresAt <= now) return null
  return secretOf(doc.pendingSecretSealed)
}

/** Confirms enrollment with a first code: the secret is kept, recovery codes issued (shown once). */
export async function confirmEnrollment(
  user: PendingUser,
  code: string,
  now: Date = new Date()
): Promise<
  { ok: true; recoveryCodes: string[] } | Exclude<AttemptResult, { ok: true }>
> {
  const secret = await enrollmentSecret(user, now)
  if (!secret) {
    // The QR code on screen belongs to a window that closed (or never
    // opened for this session): say so instead of "wrong code".
    await revokeSession(user.sessionToken)
    return { ok: false, reason: "expired" }
  }
  const step = matchTotp(secret, code, now.getTime())
  if (step === null)
    return fail(user, now) as Promise<Exclude<AttemptResult, { ok: true }>>
  const recoveryCodes = generateRecoveryCodes()
  const { twoFactor, users } = await collections()
  const done = await twoFactor.updateOne(
    {
      _id: user.id,
      pendingSessionHash: tokenHash(user.sessionToken),
      enabledAt: { $exists: false },
    },
    {
      $set: {
        secretSealed: seal({ secret }, "admin-totp-v1"),
        enabledAt: now,
        lastStep: step,
        recovery: recoveryCodes.map((value) => ({ hash: hashCode(value) })),
        updatedAt: now,
      },
      $unset: {
        pendingSecretSealed: "",
        pendingSessionHash: "",
        pendingExpiresAt: "",
      },
    }
  )
  if (done.modifiedCount !== 1)
    return fail(user, now) as Promise<Exclude<AttemptResult, { ok: true }>>
  // The requirement now sticks to the account, even after a demotion.
  await users.updateOne(
    { _id: new ObjectId(user.id) },
    { $set: { twoFactorEnabled: true } }
  )
  await markVerified(user, now)
  await securityEvent("enrolled", user)
  return { ok: true, recoveryCodes }
}

// Management (a verified session) --------------------------------------------------------

/** Checks a current TOTP for a verified user (management actions), replay-safe. */
async function currentCode(
  userId: string,
  code: string,
  now: Date
): Promise<boolean> {
  const { twoFactor } = await collections()
  const doc = await twoFactor.findOne({ _id: userId })
  const secret = secretOf(doc?.secretSealed)
  if (!secret) return false
  const limit = await consumeRateLimit(TWO_FACTOR_LIMIT, userId, { now })
  if (!limit.allowed) return false
  const step = matchTotp(secret, code, now.getTime())
  if (step === null) return false
  const accepted = await twoFactor.updateOne(
    {
      _id: userId,
      $or: [{ lastStep: { $exists: false } }, { lastStep: { $lt: step } }],
    },
    { $set: { lastStep: step, updatedAt: now } }
  )
  return accepted.modifiedCount === 1
}

export async function regenerateRecoveryCodes(
  userId: string,
  code: string,
  now: Date = new Date()
): Promise<string[] | null> {
  if (!(await currentCode(userId, code, now))) return null
  const recoveryCodes = generateRecoveryCodes()
  const { twoFactor } = await collections()
  await twoFactor.updateOne(
    { _id: userId },
    {
      $set: {
        recovery: recoveryCodes.map((value) => ({ hash: hashCode(value) })),
        updatedAt: now,
      },
    }
  )
  await securityEvent("recovery_codes_regenerated", { id: userId })
  return recoveryCodes
}

/** Recovery codes still unused, for the management page. */
export async function recoveryCodesLeft(userId: string): Promise<number> {
  const { twoFactor } = await collections()
  const doc = await twoFactor.findOne({ _id: userId })
  return (doc?.recovery ?? []).filter((entry) => !entry.usedAt).length
}

/**
 * Clears the enrollment and revokes every session of the user: the next
 * sign-in needs a new bootstrap code. With `code`, a current TOTP is
 * required (the admin page); without, it is the CLI break-glass.
 */
export async function resetTwoFactor(
  userId: string,
  options: { code?: string; now?: Date; db?: Db } = {}
): Promise<boolean> {
  const now = options.now ?? new Date()
  if (
    options.code !== undefined &&
    !(await currentCode(userId, options.code, now))
  )
    return false
  const { twoFactor, sessions2fa, authSessions } = await collections(options.db)
  await twoFactor.deleteOne({ _id: userId })
  await sessions2fa.deleteMany({ userId })
  if (ObjectId.isValid(userId))
    await authSessions.deleteMany({ userId: new ObjectId(userId) })
  await securityEvent(
    options.code !== undefined ? "reset_completed" : "reset_by_operator",
    { id: userId }
  )
  return true
}
