import "server-only"

import { ObjectId } from "mongodb"
import { z } from "zod"

import { IN_FLIGHT } from "@/lib/affiliates/balance"
import { getCollections } from "@/lib/db/collections"
import { PAYOUT_METHODS, type PayoutMethodId } from "@/lib/db/schemas"
import { getEnv } from "@/lib/env"
import { UserError } from "@/lib/studio/action-result"

import { getProvider } from "./registry"
import { seal } from "./seal"
import { PayoutRejectedError, type PayoutMethodRecord } from "./types"

/**
 * Linked payout methods (decision 13.30): one per kind per user. Linking
 * goes through the provider (Stripe's hosted onboarding, or a form whose
 * fields the provider validates); we store its reference, a display label
 * and, where every payout needs it, the sealed value.
 */

export const linkInputSchema = z.object({
  method: z.enum(PAYOUT_METHODS),
  fields: z.record(z.string(), z.string().max(200)).default({}),
})

export type LinkResult = {
  methodId: string
  status: PayoutMethodRecord["status"]
  label: string
  redirectUrl?: string
}

const NOT_AVAILABLE = "That payout method isn't available."

export async function listMethods(
  userId: string
): Promise<PayoutMethodRecord[]> {
  const { payoutMethods } = await getCollections()
  return payoutMethods.find({ userId }).sort({ createdAt: 1 }).toArray()
}

export async function linkMethod(
  userId: string,
  email: string,
  data: unknown,
  now = new Date()
): Promise<LinkResult> {
  const parsed = linkInputSchema.safeParse(data)
  if (!parsed.success) throw new UserError("Invalid payout method.")
  const { method, fields } = parsed.data
  const provider = getProvider(method)
  if (!provider.isConfigured()) throw new UserError(NOT_AVAILABLE)
  const { payoutMethods } = await getCollections()
  const existing = await payoutMethods.findOne({ userId, method })
  const appUrl = getEnv().APP_URL
  let result
  try {
    result = await provider.onboard({
      userId,
      email,
      fields,
      existing,
      returnUrl: `${appUrl}/account/affiliate?payout=returned`,
      refreshUrl: `${appUrl}/account/affiliate?payout=refresh`,
    })
  } catch (caught) {
    if (caught instanceof PayoutRejectedError)
      throw new UserError(caught.message)
    console.error("[payouts] linking failed", {
      method,
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    throw new UserError(
      "The payout provider didn't accept that. Check the details and try again."
    )
  }
  const set = {
    status: result.status,
    label: result.label,
    updatedAt: now,
    ...(result.providerRef ? { providerRef: result.providerRef } : {}),
    ...(result.last4 ? { last4: result.last4 } : {}),
    ...(result.currency ? { currency: result.currency } : {}),
    ...(result.secret ? { sealed: seal(result.secret) } : {}),
  }
  const saved = await payoutMethods.findOneAndUpdate(
    { userId, method },
    { $set: set, $setOnInsert: { userId, method, createdAt: now } },
    { upsert: true, returnDocument: "after" }
  )
  if (!saved) throw new Error("payout method not saved")
  return {
    methodId: saved._id.toHexString(),
    status: saved.status,
    label: saved.label,
    ...(result.redirectUrl ? { redirectUrl: result.redirectUrl } : {}),
  }
}

/** Re-reads methods that are waiting on the provider (Stripe onboarding). */
export async function refreshPendingMethods(
  userId: string,
  now = new Date()
): Promise<void> {
  const { payoutMethods } = await getCollections()
  const pending = await payoutMethods
    .find({ userId, status: "pending_onboarding" })
    .toArray()
  for (const method of pending) {
    const provider = getProvider(method.method)
    if (!provider.refresh || !provider.isConfigured()) continue
    try {
      const state = await provider.refresh(method)
      if (!state.status) continue
      await payoutMethods.updateOne(
        { _id: method._id },
        {
          $set: {
            status: state.status,
            ...(state.label ? { label: state.label } : {}),
            ...(state.last4 ? { last4: state.last4 } : {}),
            updatedAt: now,
          },
        }
      )
    } catch (caught) {
      console.error("[payouts] refresh failed", {
        method: method.method,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    }
  }
}

export async function removeMethod(
  userId: string,
  methodId: string
): Promise<void> {
  if (!ObjectId.isValid(methodId)) throw new UserError("Not found.")
  const { payoutMethods, payoutRequests } = await getCollections()
  const method = await payoutMethods.findOne({
    _id: new ObjectId(methodId),
    userId,
  })
  if (!method) throw new UserError("Not found.")
  const open = await payoutRequests.countDocuments({
    userId,
    methodId,
    status: { $in: [...IN_FLIGHT] },
  })
  if (open > 0)
    throw new UserError(
      "A withdrawal to this method is in progress. Remove it once that is done."
    )
  await payoutMethods.deleteOne({ _id: method._id, userId })
}

export function isMethodId(value: string): value is PayoutMethodId {
  return (PAYOUT_METHODS as readonly string[]).includes(value)
}
