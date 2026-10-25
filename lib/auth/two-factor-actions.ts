"use server"

import { z } from "zod"

import { getCurrentUser, getSessionToken } from "@/lib/auth/current-user"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { runAction } from "@/lib/studio/server-db"

import {
  cancelSmsReset,
  confirmRecoverySms,
  sendRecoverySms,
} from "./sms-recovery"
import {
  confirmEnrollment,
  pendingUserFor,
  redeemBootstrap,
  regenerateRecoveryCodes,
  resetTwoFactor,
  verifySecondFactor,
  type AttemptResult,
} from "./two-factor"

/**
 * The two-factor server actions (decision 13.37). The sign-in ones act on
 * the pending session behind this request's cookie (it has no `auth()`
 * user by design); the management ones need a verified admin session and
 * a current code.
 */

const codeInput = z.object({ code: z.string().trim().min(6).max(40) })

const REVOKED = "Too many wrong codes. Request a new sign-in link."
const EXPIRED =
  "This setup timed out (15 minutes). Request a new sign-in link and a new setup code, then scan the new QR code."

async function pending() {
  const user = await pendingUserFor(await getSessionToken())
  if (!user)
    throw new UserError("Your sign-in expired. Request a new sign-in link.")
  return user
}

function answer(result: AttemptResult, wrong: string): void {
  if (result.ok) return
  if (result.reason === "revoked") throw new UserError(REVOKED)
  if (result.reason === "expired") throw new UserError(EXPIRED)
  throw new UserError(
    `${wrong} ${result.left} ${result.left === 1 ? "try" : "tries"} left.`
  )
}

function parse(data: unknown): string {
  const parsed = codeInput.safeParse(data)
  if (!parsed.success) throw new UserError("Enter the code.")
  return parsed.data.code
}

/** /login/2fa: a TOTP or a recovery code. */
export async function verifyTwoFactorCode(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("auth", async () => {
    const code = parse(data)
    answer(
      await verifySecondFactor(await pending(), code),
      "That code didn't work."
    )
    return null
  })
}

/** /login/2fa/setup step 1: the operator's bootstrap code. */
export async function redeemBootstrapCode(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("auth", async () => {
    const code = parse(data)
    answer(
      await redeemBootstrap(await pending(), code),
      "That setup code isn't valid or has expired."
    )
    return null
  })
}

/** /login/2fa/setup step 2: the first authenticator code; answers the recovery codes once. */
export async function confirmTwoFactorSetup(
  data: unknown
): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  return runAction("auth", async () => {
    const code = parse(data)
    const result = await confirmEnrollment(await pending(), code)
    if (!result.ok) answer(result, "That code didn't work.")
    return {
      recoveryCodes: (result as { recoveryCodes: string[] }).recoveryCodes,
    }
  })
}

async function verifiedAdmin() {
  const user = await getCurrentUser()
  if (!user || (user.role !== "admin" && user.role !== "support"))
    throw new UserError("Not found.")
  return user
}

/** /admin/security: new recovery codes (the old ones stop working). */
export async function regenerateRecoveryCodesAction(
  data: unknown
): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  return runAction("auth", async () => {
    const code = parse(data)
    const user = await verifiedAdmin()
    const codes = await regenerateRecoveryCodes(user.id, code)
    if (!codes) throw new UserError("That code didn't work.")
    return { recoveryCodes: codes }
  })
}

/** /admin/security: removes the authenticator and signs out everywhere. */
export async function resetTwoFactorAction(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("auth", async () => {
    const code = parse(data)
    const user = await verifiedAdmin()
    if (!(await resetTwoFactor(user.id, { code })))
      throw new UserError("That code didn't work.")
    return null
  })
}

// Lost authenticator: SMS + 24-hour delay (sms-recovery.ts) ------------------------

const phoneInput = z.object({ index: z.int().min(0).max(9) })
const tokenInput = z.object({ token: z.string().min(20).max(64) })

/** Sends an SMS code to the picked recovery number (masked in the UI). */
export async function sendRecoverySmsAction(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("auth", async () => {
    const parsed = phoneInput.safeParse(data)
    if (!parsed.success) throw new UserError("Pick a number.")
    const result = await sendRecoverySms(await pending(), parsed.data.index)
    if (!result.ok) throw new UserError(result.message)
    return null
  })
}

/** Confirms the SMS code: schedules the reset 24 hours out, and tells everyone. */
export async function confirmRecoverySmsAction(
  data: unknown
): Promise<ActionResult<{ effectiveAt: string }>> {
  return runAction("auth", async () => {
    const code = parse(data)
    const result = await confirmRecoverySms(await pending(), code)
    if (!result.ok) throw new UserError(result.message)
    return { effectiveAt: result.effectiveAt!.toISOString() }
  })
}

/** The one-link cancel from the notices. Works signed out. */
export async function cancelSmsResetAction(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("auth", async () => {
    const parsed = tokenInput.safeParse(data)
    if (!parsed.success || !(await cancelSmsReset(parsed.data.token)))
      throw new UserError(
        "This link is no longer valid: the reset already took effect or was canceled."
      )
    return null
  })
}
