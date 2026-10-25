"use server"

import { z } from "zod"

import { getCurrentUserId } from "@/lib/auth/current-user"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { clientIp, consumeRateLimit } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { LIBRARY_UNAVAILABLE, runAction } from "@/lib/studio/server-db"

import { CODE_MESSAGES, checkCodeForBuyer } from "./codes"
import { writeAppliedCode } from "./cookie"
import { getReferral } from "./payments"

/**
 * "Have a code?" (decision 13.30): applying a code checks it and keeps it
 * in a first-party cookie for 30 days; checkout reads it from there. Works
 * signed out (the cookie survives sign-up); signed in, the buyer's own code
 * is refused. A customer who already has a referral keeps it.
 */

const APPLY_LIMIT = { scope: "affiliate:apply", limit: 20, windowMs: 60_000 }

const applyInput = z.object({ code: z.string().max(64) })

export type AppliedCode = {
  code: string
  discountPercent: number
  windowMonths: number
}

async function limit(userId: string | null): Promise<void> {
  let identifier = userId
  if (!identifier) {
    try {
      const { headers } = await import("next/headers")
      identifier = `ip:${clientIp(await headers()) ?? "unknown"}`
    } catch {
      identifier = "ip:unknown"
    }
  }
  const result = await consumeRateLimit(APPLY_LIMIT, identifier)
  if (!result.allowed)
    throw new UserError("Too many attempts. Wait a minute and try again.")
}

/** Checks `code` and remembers it for checkout. */
export async function applyAffiliateCode(
  data: unknown
): Promise<ActionResult<AppliedCode>> {
  return runAction("affiliates", async () => {
    const parsed = applyInput.safeParse(data)
    if (!parsed.success) throw new UserError(CODE_MESSAGES.invalid)
    if (!isDatabaseConfigured()) throw new UserError(LIBRARY_UNAVAILABLE)
    const userId = await getCurrentUserId()
    await limit(userId)
    if (userId && (await getReferral(userId)))
      throw new UserError(
        "Your account already has a referral discount; a new code can't replace it."
      )
    const check = await checkCodeForBuyer(parsed.data.code, userId)
    if (!check.ok) throw new UserError(check.message)
    await writeAppliedCode(check.record.code)
    return {
      code: check.record.code,
      discountPercent: check.record.discountPercent,
      windowMonths: check.record.windowMonths,
    }
  })
}

/** Forgets the applied code. */
export async function removeAffiliateCode(): Promise<ActionResult<null>> {
  return runAction("affiliates", async () => {
    await writeAppliedCode(null)
    return null
  })
}
