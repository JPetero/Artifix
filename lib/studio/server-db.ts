import "server-only"

import { getCollections, type Collections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"

import { UserError, type ActionResult } from "./action-result"

export const LIBRARY_UNAVAILABLE = "Your library is unavailable right now."
const UNEXPECTED = "Something went wrong. Try again."

/**
 * The collections for a signed-in user's request. A missing MONGODB_URI or a
 * failed connect becomes one neutral message: driver errors can name hosts,
 * and env errors name variables, neither of which belongs in the browser.
 */
export async function libraryCollections(): Promise<Collections> {
  if (!isDatabaseConfigured()) {
    console.error("[library] MongoDB is not configured")
    throw new UserError(LIBRARY_UNAVAILABLE)
  }
  try {
    return await getCollections()
  } catch (caught) {
    console.error("[library] MongoDB connection failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    throw new UserError(LIBRARY_UNAVAILABLE)
  }
}

/**
 * Runs a server action body. A UserError's message goes back to the browser;
 * anything else is logged by name only and answered with a neutral message.
 */
export async function runAction<T>(
  label: string,
  body: () => Promise<T>
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await body() }
  } catch (caught) {
    if (caught instanceof UserError)
      return {
        ok: false,
        error: caught.message,
        ...(caught.code ? { code: caught.code } : {}),
        ...(caught.details ? { details: caught.details } : {}),
      }
    console.error(`[${label}] failed`, {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return { ok: false, error: UNEXPECTED }
  }
}

/** MongoDB's duplicate-key error. */
export function isDuplicateKeyError(caught: unknown): boolean {
  return (
    caught !== null &&
    typeof caught === "object" &&
    "code" in caught &&
    (caught as { code?: unknown }).code === 11000
  )
}
