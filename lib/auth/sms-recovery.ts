import "server-only"

import { randomBytes } from "node:crypto"

import { sendNoticeEmail } from "@/lib/email/notice"
import { getEnv } from "@/lib/env"
import { consumeRateLimit } from "@/lib/rate-limit"
import {
  getSmsProvider,
  isSmsRecoveryAvailable,
  maskPhone,
  recoveryPhones,
} from "@/lib/sms"

import { securityEvent } from "./security-events"
import { hashCode } from "./totp"
import {
  MAX_FAILURES,
  revokeSession,
  sessionState,
  twoFactorCollection,
  updateSessionState,
  type PendingUser,
} from "./two-factor"

/**
 * "Lost your authenticator?" (decision 13.37). SIM-swap safe: an SMS code
 * alone never signs anyone in and never removes the authenticator at once.
 * A reset needs all of
 *
 * 1. a fresh magic-link session (the email factor: the user is pending),
 * 2. a one-time SMS code to one of ADMIN_RECOVERY_PHONES (picked masked),
 * 3. a 24-hour delay, during which the account's email, the owner
 *    (OWNER_RECOVERY_EMAIL) and every recovery phone are told and can
 *    cancel it with one link.
 *
 * Then the next sign-in may enroll a new authenticator without a bootstrap
 * code. Recovery codes and `pnpm admin:reset-2fa` stay the instant options.
 * Limits: 3 SMS per hour per account, 5 code attempts per session.
 */

export const RESET_DELAY_MS = 24 * 3600_000
export const SMS_LIMIT = {
  scope: "auth:2fa-sms",
  limit: 3,
  windowMs: 3600_000,
} as const

export type SmsStep =
  { ok: true } | { ok: false; message: string; revoked?: boolean }

/** The numbers to pick from, masked. */
export function recoveryPhoneChoices(): { index: number; label: string }[] {
  if (!isSmsRecoveryAvailable()) return []
  return recoveryPhones().map((phone, index) => ({
    index,
    label: maskPhone(phone),
  }))
}

export async function sendRecoverySms(
  user: PendingUser,
  index: number,
  now: Date = new Date()
): Promise<SmsStep> {
  const phones = recoveryPhones()
  const provider = getSmsProvider()
  if (!user.enrolled || !provider || !phones[index])
    return { ok: false, message: "SMS recovery isn't available." }
  const limit = await consumeRateLimit(SMS_LIMIT, user.id, { now })
  if (!limit.allowed)
    return {
      ok: false,
      message: "Too many codes were sent. Try again in an hour.",
    }
  await provider.startVerification(phones[index])
  await updateSessionState(user.sessionToken, {
    smsPhoneIndex: index,
    smsFailures: 0,
  })
  await securityEvent("reset_requested", user, [
    `Code sent to ${maskPhone(phones[index])}.`,
  ])
  return { ok: true }
}

export async function confirmRecoverySms(
  user: PendingUser,
  code: string,
  now: Date = new Date()
): Promise<SmsStep & { effectiveAt?: Date }> {
  const provider = getSmsProvider()
  const state = await sessionState(user.sessionToken)
  const phone =
    state?.smsPhoneIndex !== undefined
      ? recoveryPhones()[state.smsPhoneIndex]
      : undefined
  if (!provider || !phone)
    return { ok: false, message: "Request a code first." }
  const approved = await provider.checkVerification(phone, code.trim())
  if (!approved) {
    const after = await updateSessionState(user.sessionToken, {}, "smsFailures")
    if ((after?.smsFailures ?? MAX_FAILURES) >= MAX_FAILURES) {
      await revokeSession(user.sessionToken)
      await securityEvent("session_revoked", user, ["Five wrong SMS codes."])
      return {
        ok: false,
        revoked: true,
        message: "Too many wrong codes. Request a new sign-in link.",
      }
    }
    return { ok: false, message: "That code didn't work." }
  }
  const cancelToken = randomBytes(24).toString("base64url")
  const effectiveAt = new Date(now.getTime() + RESET_DELAY_MS)
  const twoFactor = await twoFactorCollection()
  const scheduled = await twoFactor.updateOne(
    {
      _id: user.id,
      enabledAt: { $exists: true },
      smsReset: { $exists: false },
    },
    {
      $set: {
        smsReset: {
          requestedAt: now,
          effectiveAt,
          cancelTokenHash: hashCode(cancelToken),
          phoneMask: maskPhone(phone),
        },
        updatedAt: now,
      },
    }
  )
  if (scheduled.modifiedCount !== 1)
    return {
      ok: false,
      message: "A reset is already scheduled for this account.",
    }
  await notifyPending(user, cancelToken, effectiveAt)
  return { ok: true, effectiveAt }
}

async function notifyPending(
  user: PendingUser,
  cancelToken: string,
  effectiveAt: Date
): Promise<void> {
  const link = `${getEnv().APP_URL}/login/2fa/recovery/cancel?token=${cancelToken}`
  const when = effectiveAt.toUTCString()
  const text = [
    `Someone used a sign-in link and an SMS code to reset two-factor sign-in for ${user.email}.`,
    `The authenticator will be removed on ${when} unless the reset is canceled.`,
    `If this wasn't you, cancel it now: ${link}`,
  ].join("\n\n")
  const owner = getEnv().OWNER_RECOVERY_EMAIL
  const recipients = [...new Set([user.email, ...(owner ? [owner] : [])])]
  await Promise.all([
    ...recipients.map((to) =>
      sendNoticeEmail({
        to,
        subject: "Two-factor reset scheduled",
        text,
        tag: "2fa-reset-pending",
      }).catch(() => undefined)
    ),
    ...recoveryPhones().map((phone) =>
      getSmsProvider()
        ?.sendNotice(
          phone,
          `Artifix: a two-factor reset for ${user.email} takes effect ${when}. Not you? Cancel: ${link}`
        )
        .catch(() => undefined)
    ),
  ])
  await securityEvent("reset_pending", user, [`Takes effect: ${when}.`])
}

/** The one-link cancel: true when a scheduled reset was canceled. */
export async function cancelSmsReset(
  token: string,
  now: Date = new Date()
): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return false
  const twoFactor = await twoFactorCollection()
  const doc = await twoFactor.findOneAndUpdate(
    {
      "smsReset.cancelTokenHash": hashCode(token),
      "smsReset.effectiveAt": { $gt: now },
    },
    { $unset: { smsReset: "" }, $set: { updatedAt: now } }
  )
  if (!doc) return false
  await securityEvent("reset_canceled", { id: doc._id })
  return true
}
