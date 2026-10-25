"use server"

import { z } from "zod"

import { getCurrentUserId } from "@/lib/auth/current-user"
import { consumeRateLimit } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { runAction } from "@/lib/studio/server-db"

import type { MatureStatus } from "./eligibility"
import { MATURE_MESSAGES } from "./gate"
import { getMatureStatus, setMatureOptIn } from "./status"

/**
 * The signed-in user's mature content status and switch (decision 13.31).
 * Each action resolves the session user itself; nothing from the browser
 * names the user. The browser only learns whether the switch is offered and
 * whether it is on, never the usage counts.
 */

export type MatureContentState = Pick<
  MatureStatus,
  "eligible" | "optIn" | "enabled"
>

const OPT_IN_LIMIT = {
  scope: "mature:opt-in",
  limit: 20,
  windowMs: 60 * 1000,
} as const

const optInInput = z.object({ on: z.boolean() })

function state(status: MatureStatus): MatureContentState {
  return {
    eligible: status.eligible,
    optIn: status.optIn,
    enabled: status.enabled,
  }
}

export async function getMatureContentState(): Promise<
  ActionResult<MatureContentState>
> {
  return runAction("mature", async () => {
    const userId = await getCurrentUserId()
    if (!userId) return { eligible: false, optIn: false, enabled: false }
    const status = await getMatureStatus(userId)
    return status
      ? state(status)
      : { eligible: false, optIn: false, enabled: false }
  })
}

export async function setMatureContent(
  data: unknown
): Promise<ActionResult<MatureContentState>> {
  return runAction("mature", async () => {
    const input = optInInput.safeParse(data)
    if (!input.success) throw new UserError("Invalid request.")
    const userId = await getCurrentUserId()
    if (!userId) throw new UserError(MATURE_MESSAGES.signIn)
    const limit = await consumeRateLimit(OPT_IN_LIMIT, userId)
    if (!limit.allowed)
      throw new UserError("Too many changes. Wait a minute and try again.")
    return state(await setMatureOptIn(userId, input.data.on))
  })
}
