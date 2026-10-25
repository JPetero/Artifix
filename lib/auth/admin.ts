import "server-only"

import { ObjectId, type ClientSession } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"

/**
 * Admin roles (decision 13.28). An account is an admin when:
 * - ADMIN_EMAILS lists its email (`adminSource: "env"`): applied at account
 *   creation and on every sign-in; removing the email demotes it at its next
 *   sign-in;
 * - or `pnpm admin:grant <email>` made it one (`adminSource: "manual"`),
 *   which ADMIN_EMAILS never demotes.
 * Admins generate without spending credits; everything else (sign-in,
 * ownership, rate limits) is the same for them.
 */

/** True when ADMIN_EMAILS lists `email` (case-insensitive). */
export function isListedAdminEmail(
  email: string | null | undefined,
  list: readonly string[] | undefined = getEnv().ADMIN_EMAILS
): boolean {
  if (!email || !list?.length) return false
  return list.includes(email.trim().toLowerCase())
}

/** True when SUPPORT_EMAILS lists `email` (case-insensitive). */
export function isListedSupportEmail(
  email: string | null | undefined,
  list: readonly string[] | undefined = getEnv().SUPPORT_EMAILS
): boolean {
  if (!email || !list?.length) return false
  return list.includes(email.trim().toLowerCase())
}

export type AdminSync = "promoted" | "demoted" | "unchanged"

/**
 * Brings the account's role in line with ADMIN_EMAILS. Joins `session`
 * when given. Never touches a manual grant.
 */
export async function syncAdminRole(
  userId: string,
  options: { session?: ClientSession; list?: readonly string[] } = {}
): Promise<AdminSync> {
  if (!ObjectId.isValid(userId)) return "unchanged"
  const { users } = await getCollections()
  const _id = new ObjectId(userId)
  const user = await users.findOne(
    { _id },
    {
      session: options.session,
      projection: { email: 1, role: 1, adminSource: 1 },
    }
  )
  if (!user?.role) return "unchanged"
  const listed = isListedAdminEmail(
    user.email,
    options.list ?? getEnv().ADMIN_EMAILS
  )
  if (listed && user.role !== "admin") {
    await users.updateOne(
      { _id },
      { $set: { role: "admin", adminSource: "env" } },
      { session: options.session }
    )
    return "promoted"
  }
  // Support (decision 13.37): SUPPORT_EMAILS, below admin, synced the same way.
  const support = !listed && isListedSupportEmail(user.email)
  if (!listed && user.role === "admin" && user.adminSource === "env") {
    await users.updateOne(
      { _id },
      support
        ? { $set: { role: "support", adminSource: "env" } }
        : { $set: { role: "user" }, $unset: { adminSource: "" } },
      { session: options.session }
    )
    return "demoted"
  }
  if (support && user.role === "user") {
    await users.updateOne(
      { _id },
      { $set: { role: "support", adminSource: "env" } },
      { session: options.session }
    )
    return "promoted"
  }
  if (!support && !listed && user.role === "support") {
    await users.updateOne(
      { _id },
      { $set: { role: "user" }, $unset: { adminSource: "" } },
      { session: options.session }
    )
    return "demoted"
  }
  return "unchanged"
}
