import "server-only"

import { ObjectId } from "mongodb"
import { cache } from "react"

import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import type { UserExtension } from "@/lib/db/schemas"
import { getEnv } from "@/lib/env"
import { UserError } from "@/lib/studio/action-result"

import type { SignInRequiredMessage } from "./messages"

export { SIGN_IN_REQUIRED } from "./messages"
export type { SignInRequiredMessage } from "./messages"

/** What the UI may know about the signed-in user (never credits). */
export type CurrentUser = {
  id: string
  email: string
  role: UserExtension["role"]
  /** role === "admin": generations are free for admins (decision 13.28). */
  isAdmin: boolean
}

/**
 * True when sessions can exist: database sessions need MongoDB, and Auth.js
 * needs AUTH_SECRET. In development without them everyone is signed out
 * (production refuses to boot without them).
 */
export function isAuthAvailable(): boolean {
  return isDatabaseConfigured() && Boolean(getEnv().AUTH_SECRET)
}

/**
 * The Auth.js session, once per request. `@/auth` is imported lazily so
 * modules that only need the signed-out answer never load next-auth.
 */
const readSession = cache(async () => {
  if (!isAuthAvailable()) return null
  const { auth } = await import("@/auth")
  const session = await auth()
  // A session waiting for its authenticator code is signed out everywhere
  // (decision 13.37); only isTwoFactorPending() sees it.
  if ((session as { twoFactor?: string } | null)?.twoFactor === "pending")
    return { twoFactor: "pending" as const, user: undefined }
  return session
})

/**
 * The signed-in user's id (the adapter's user `_id` as a hex string), or null.
 * Every server action and route handler calls this itself and scopes every
 * read and write to the id it returns (brief §5, §10).
 */
export async function getCurrentUserId(): Promise<string | null> {
  return (await readSession())?.user?.id ?? null
}

/** The signed-in user's id, email and role, or null. One user lookup. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await readSession()
  const id = session?.user?.id
  if (!id || !ObjectId.isValid(id)) return null
  const { users } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(id) },
    { projection: { email: 1, role: 1 } }
  )
  if (!user?.email) return null
  const role =
    user.role === "admin" || user.role === "support" ? user.role : "user"
  return { id, email: user.email, role, isAdmin: role === "admin" }
})

/** The session cookie's token (http or https name), or null. */
export async function getSessionToken(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers")
    const store = await cookies()
    for (const name of [
      "__Secure-authjs.session-token",
      "authjs.session-token",
    ]) {
      const value = store.get(name)?.value
      if (value) return value
    }
  } catch {
    // Outside a request.
  }
  return null
}

/**
 * True when this request's session is waiting for its authenticator code
 * (decision 13.37). Such a session is signed out everywhere else; the root
 * layout sends its pages to /login/2fa.
 */
export async function isTwoFactorPending(): Promise<boolean> {
  const session = await readSession()
  return Boolean(
    session && "twoFactor" in session && session.twoFactor === "pending"
  )
}

/** The user id, or a UserError carrying the sign-in message for this action. */
export async function requireUserId(
  message: SignInRequiredMessage
): Promise<string> {
  const userId = await getCurrentUserId()
  if (!userId) throw new UserError(message)
  return userId
}
