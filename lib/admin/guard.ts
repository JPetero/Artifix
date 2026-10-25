import "server-only"

import { getCurrentUser, type CurrentUser } from "@/lib/auth/current-user"
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit"
import { UserError } from "@/lib/studio/action-result"

/**
 * The admin check (brief §9 "/admin (role admin)"). Every admin page and
 * server action calls it itself, on the server, against the role stored on
 * the user document (getCurrentUser reads it per request; the session never
 * carries it). A signed-out visitor or a member gets the same answer as a
 * page that does not exist: 404 for pages, "Not found." for actions.
 */

export const ADMIN_NOT_FOUND = "Not found."

/** Admin writes per admin and minute: a runaway script or a stolen session stays bounded. */
export const ADMIN_WRITE_LIMIT = {
  scope: "admin:write",
  limit: 120,
  windowMs: 60 * 1000,
} as const satisfies RateLimitRule

/** The signed-in admin, or null for everyone else. */
export async function getAdmin(): Promise<CurrentUser | null> {
  const user = await getCurrentUser()
  return user?.role === "admin" ? user : null
}

/** For server actions: the admin, or a UserError that reads as "not found". */
export async function requireAdmin(): Promise<CurrentUser> {
  const admin = await getAdmin()
  if (!admin) throw new UserError(ADMIN_NOT_FOUND)
  return admin
}

/** Admins and support (decision 13.37): the read-only and moderation powers. */
export async function getStaff(): Promise<CurrentUser | null> {
  const user = await getCurrentUser()
  return user?.role === "admin" || user?.role === "support" ? user : null
}

/** For support-level server actions: an admin or support user, else "not found". */
export async function requireSupport(): Promise<CurrentUser> {
  const staff = await getStaff()
  if (!staff) throw new UserError(ADMIN_NOT_FOUND)
  return staff
}

/** requireSupport plus the per-user write limit (moderation). */
export async function requireSupportWrite(): Promise<CurrentUser> {
  const staff = await requireSupport()
  const result = await consumeRateLimit(ADMIN_WRITE_LIMIT, staff.id)
  if (!result.allowed)
    throw new UserError("Too many admin changes in a minute. Wait a moment.")
  return staff
}

/** requireAdmin plus the per-admin write limit. */
export async function requireAdminWrite(): Promise<CurrentUser> {
  const admin = await requireAdmin()
  const result = await consumeRateLimit(ADMIN_WRITE_LIMIT, admin.id)
  if (!result.allowed)
    throw new UserError("Too many admin changes in a minute. Wait a moment.")
  return admin
}
