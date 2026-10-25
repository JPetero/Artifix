"use server"

import { z } from "zod"

import { getCurrentUser } from "@/lib/auth/current-user"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { consumeRateLimit } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { LIBRARY_UNAVAILABLE, runAction } from "@/lib/studio/server-db"

import { linkMethod, removeMethod, type LinkResult } from "./methods"
import { cancelWithdrawal, requestWithdrawal } from "./withdrawals"

/**
 * The affiliate's payout actions (decision 13.30). Each resolves the
 * session user itself and only touches that user's methods and requests;
 * another user's ids answer "Not found.".
 */

const PAYOUT_LIMIT = { scope: "payouts:user", limit: 20, windowMs: 60_000 }

async function requireUser() {
  const user = await getCurrentUser()
  if (!user) throw new UserError("Sign in to manage payouts.")
  if (!isDatabaseConfigured()) throw new UserError(LIBRARY_UNAVAILABLE)
  const result = await consumeRateLimit(PAYOUT_LIMIT, user.id)
  if (!result.allowed)
    throw new UserError("Too many attempts. Wait a minute and try again.")
  return user
}

const idInput = z.object({ id: z.string().max(64) })

/** Links (or re-links) a payout method; a hosted onboarding answers with a URL. */
export async function linkPayoutMethod(
  data: unknown
): Promise<ActionResult<LinkResult>> {
  return runAction("payouts", async () => {
    const user = await requireUser()
    return linkMethod(user.id, user.email, data)
  })
}

export async function removePayoutMethod(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("payouts", async () => {
    const user = await requireUser()
    const parsed = idInput.safeParse(data)
    if (!parsed.success) throw new UserError("Not found.")
    await removeMethod(user.id, parsed.data.id)
    return null
  })
}

/** Requests a withdrawal of `amountCents` to `methodId`; an admin reviews it. */
export async function requestPayout(
  data: unknown
): Promise<ActionResult<{ id: string }>> {
  return runAction("payouts", async () => {
    const user = await requireUser()
    const request = await requestWithdrawal(user.id, data)
    return { id: request._id.toHexString() }
  })
}

export async function cancelPayout(data: unknown): Promise<ActionResult<null>> {
  return runAction("payouts", async () => {
    const user = await requireUser()
    const parsed = idInput.safeParse(data)
    if (!parsed.success) throw new UserError("Not found.")
    await cancelWithdrawal(user.id, parsed.data.id)
    return null
  })
}
