import "server-only"

import { ObjectId } from "mongodb"

import { syncAdminRole } from "@/lib/auth/admin"
import { applyLedgerEntry } from "@/lib/billing/ledger"
import { getCollections } from "@/lib/db/collections"
import { getMongoClient } from "@/lib/db/mongo"
import { newUserExtension } from "@/lib/db/schemas"
import { getEnv } from "@/lib/env"

/**
 * Completes a new account (brief §5): the adapter has inserted the bare
 * Auth.js user. This adds our fields (role "user", empty credit buckets, plan
 * "free", createdAt) and, when SIGNUP_BONUS_CREDITS > 0, grants the bonus to
 * the topup bucket through the ledger. Paddle customers are created at the
 * first checkout (decision 13.39), not here.
 *
 * `termsAcceptedAt` records the 18+ / Terms / Privacy consent: a new account
 * only exists after following a link that was sent because the request
 * carried that consent (lib/auth/magic-link.ts).
 *
 * Both writes run in one transaction, so an account is either complete or
 * still has no `role`. auth.ts calls this from `events.createUser` and again
 * from `events.signIn` while `role` is missing, so an account whose first
 * attempt failed is completed at its next sign-in. Idempotent: a complete
 * account is left alone (no bonus for accounts that predate it), and the
 * bonus is keyed `{signup_bonus, user, userId}` in the ledger.
 *
 * An email listed in ADMIN_EMAILS becomes an admin in the same transaction
 * (decision 13.28; auth.ts re-applies the list at every sign-in).
 */
export async function initializeNewUser(
  userId: string,
  now: Date = new Date()
): Promise<void> {
  if (!ObjectId.isValid(userId)) throw new Error("Invalid new user id.")
  const _id = new ObjectId(userId)
  const { users } = await getCollections()
  const extension = newUserExtension(now)
  const bonus = getEnv().SIGNUP_BONUS_CREDITS

  const client = await getMongoClient()
  const session = client.startSession()
  try {
    await session.withTransaction(
      async () => {
        const result = await users.updateOne(
          { _id, role: { $exists: false } },
          { $set: { ...extension, termsAcceptedAt: now } },
          { session }
        )
        if (result.modifiedCount === 0) return
        await syncAdminRole(userId, { session })
        if (bonus <= 0) return
        await applyLedgerEntry(
          {
            userId,
            delta: bonus,
            bucket: "topup",
            reason: "signup_bonus",
            refType: "user",
            refId: userId,
            note: "Sign-up bonus",
          },
          { session }
        )
      },
      { writeConcern: { w: "majority" } }
    )
  } finally {
    await session.endSession()
  }
}
