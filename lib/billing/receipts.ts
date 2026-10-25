import "server-only"

import { ObjectId } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"

import { getBalance } from "./ledger"

/**
 * The "Credits added" receipt (brief §8), sent once per granted top-up (the
 * webhook calls this only when the ledger entry was new), after the
 * response. A failed send is logged and never undoes the grant. The email
 * module (React Email) loads on first use, so the webhook stays light.
 */
export async function sendCreditsAddedReceipt(input: {
  userId: string
  packName: string
  credits: number
}): Promise<void> {
  try {
    const { users } = await getCollections()
    const user = await users.findOne(
      { _id: new ObjectId(input.userId) },
      { projection: { email: 1 } }
    )
    if (!user?.email) return
    const balance = await getBalance(input.userId)
    const { sendCreditsAddedEmail } = await import("@/lib/email")
    await sendCreditsAddedEmail({
      to: user.email,
      packName: input.packName,
      credits: input.credits,
      balance: balance?.total ?? input.credits,
      accountUrl: `${getEnv().APP_URL}/account`,
    })
  } catch (caught) {
    console.error("[billing] credits-added receipt failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
  }
}
