import "server-only"

import { ObjectId } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"
import type { MATURE_GRANTS } from "@/lib/db/schemas"
import { UserError } from "@/lib/studio/action-result"

import { evaluateMature, matureWindows, type MatureStatus } from "./eligibility"
import { MATURE_MESSAGES, usesRelaxedModeration } from "./gate"

/**
 * Reads a user's mature content status (decision 13.31): the user document
 * plus one count per usage window (completed generations by `createdAt`, on
 * the `{userId, createdAt}` index). Only the generator's content settings,
 * a relaxed submit and the admin page ask, never every page view.
 */

const HEX_ID = /^[0-9a-f]{24}$/

type UserFields = {
  role?: "user" | "admin"
  createdAt?: Date
  termsAcceptedAt?: Date
  matureGrant?: (typeof MATURE_GRANTS)[number]
  matureOptIn?: boolean
}

/** The global switch (MATURE_CONTENT_ENABLED): off unless set to "1". */
export function isMatureContentEnabled(): boolean {
  return getEnv().MATURE_CONTENT_ENABLED === true
}

/** Null when there is no such user. While the feature is off nobody is eligible. */
export async function getMatureStatus(
  userId: string,
  now = new Date()
): Promise<MatureStatus | null> {
  if (!HEX_ID.test(userId)) return null
  const { users, generations } = await getCollections()
  const user = (await users.findOne(
    { _id: new ObjectId(userId) },
    {
      projection: {
        role: 1,
        createdAt: 1,
        termsAcceptedAt: 1,
        matureGrant: 1,
        matureOptIn: 1,
      },
    }
  )) as UserFields | null
  if (!user) return null
  if (!isMatureContentEnabled())
    return {
      eligible: false,
      via: null,
      grant: user.matureGrant ?? "auto",
      optIn: false,
      enabled: false,
      reasons: [],
    }
  const windowCounts = await Promise.all(
    matureWindows(now).map((window) =>
      generations.countDocuments(
        {
          userId,
          status: "completed",
          createdAt: { $gte: window.start, $lt: window.end },
        },
        { limit: 1 }
      )
    )
  )
  return evaluateMature({
    role: user.role === "admin" ? "admin" : "user",
    createdAt: user.createdAt ?? now,
    termsAcceptedAt: user.termsAcceptedAt ?? null,
    matureGrant: user.matureGrant ?? null,
    matureOptIn: user.matureOptIn ?? null,
    windowCounts,
    now,
  })
}

/**
 * The submit check: settings that use a relaxed value need an eligible,
 * opted-in user. Anyone else is refused, whatever the browser sent.
 */
export async function requireMatureAllowed(
  userId: string,
  modelId: string,
  settings: Readonly<Record<string, unknown>>,
  now = new Date()
): Promise<void> {
  if (!usesRelaxedModeration(modelId, settings)) return
  const status = await getMatureStatus(userId, now)
  if (!status?.enabled) throw new UserError(MATURE_MESSAGES.notAllowed)
}

/** Sets the user's own switch; turning it on needs eligibility. */
export async function setMatureOptIn(
  userId: string,
  on: boolean,
  now = new Date()
): Promise<MatureStatus> {
  const status = await getMatureStatus(userId, now)
  if (!status) throw new UserError(MATURE_MESSAGES.signIn)
  if (on && !status.eligible) throw new UserError(MATURE_MESSAGES.notEligible)
  const { users } = await getCollections()
  await users.updateOne(
    { _id: new ObjectId(userId) },
    { $set: { matureOptIn: on } }
  )
  return { ...status, optIn: on, enabled: status.eligible && on }
}

/** An admin's grant, block or reset to the usage rule. */
export async function setMatureGrant(
  userId: string,
  grant: (typeof MATURE_GRANTS)[number],
  adminId: string,
  now = new Date()
): Promise<MatureStatus> {
  if (!isMatureContentEnabled())
    throw new UserError("Mature content is turned off for this site.")
  if (!HEX_ID.test(userId)) throw new UserError("User not found.")
  const { users } = await getCollections()
  const result = await users.updateOne(
    { _id: new ObjectId(userId) },
    grant === "auto"
      ? {
          $unset: { matureGrant: "", matureGrantedBy: "", matureGrantedAt: "" },
        }
      : {
          $set: {
            matureGrant: grant,
            matureGrantedBy: adminId,
            matureGrantedAt: now,
          },
        }
  )
  if (result.matchedCount === 0) throw new UserError("User not found.")
  const status = await getMatureStatus(userId, now)
  if (!status) throw new UserError("User not found.")
  return status
}
