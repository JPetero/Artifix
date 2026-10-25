import "server-only"

import { ObjectId } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import { affiliateCodeValueSchema } from "@/lib/db/schemas"
import { UserError } from "@/lib/studio/action-result"
import { isDuplicateKeyError } from "@/lib/studio/server-db"

import { AFFILIATE_DEFAULTS } from "./config"
import {
  syncCodeToStripe,
  syncPromotionActive,
  type AffiliateCodeRecord,
} from "./stripe-sync"

/**
 * Affiliate codes (decision 13.30): created by admins and assigned to one
 * user each. Codes compare case-insensitively (stored upper-case).
 */

export const CODE_MESSAGES = {
  invalid: "Enter a code of 4–24 letters, digits or hyphens.",
  unknown: "That code isn't valid.",
  inactive: "That code is no longer active.",
  own: "You can't use your own affiliate code.",
  full: "That code has reached its limit.",
  taken: "That code already exists. Pick another.",
  userMissing: "No account uses that email address.",
} as const

/** The stored form of a code, or null when it does not fit the format. */
export function parseCode(value: unknown): string | null {
  const parsed = affiliateCodeValueSchema.safeParse(
    typeof value === "string" ? value : ""
  )
  return parsed.success ? parsed.data : null
}

export async function findCode(
  code: string
): Promise<AffiliateCodeRecord | null> {
  const normalized = parseCode(code)
  if (!normalized) return null
  const { affiliateCodes } = await getCollections()
  return affiliateCodes.findOne({ code: normalized })
}

export type CodeCheck =
  { ok: true; record: AffiliateCodeRecord } | { ok: false; message: string }

/**
 * Whether `buyerId` (or a signed-out visitor) may apply `code` to a new
 * attribution: it exists, is active, has room, and is not the buyer's own.
 */
export async function checkCodeForBuyer(
  code: string,
  buyerId: string | null
): Promise<CodeCheck> {
  if (!parseCode(code)) return { ok: false, message: CODE_MESSAGES.invalid }
  const record = await findCode(code)
  if (!record) return { ok: false, message: CODE_MESSAGES.unknown }
  if (!record.active) return { ok: false, message: CODE_MESSAGES.inactive }
  if (buyerId && record.affiliateUserId === buyerId)
    return { ok: false, message: CODE_MESSAGES.own }
  if (
    record.maxRedemptions !== undefined &&
    record.redemptions >= record.maxRedemptions
  )
    return { ok: false, message: CODE_MESSAGES.full }
  return { ok: true, record }
}

/** The user with this email (case-insensitive), or null. */
export async function findUserByEmail(
  email: string
): Promise<{ id: string; email: string } | null> {
  const { users } = await getCollections()
  const normalized = email.trim().toLowerCase()
  const user =
    (await users.findOne(
      { email: normalized },
      { projection: { email: 1 } }
    )) ??
    (await users.findOne(
      {
        email: {
          $regex: `^${normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          $options: "i",
        },
      },
      { projection: { email: 1 } }
    ))
  return user ? { id: user._id.toHexString(), email: user.email } : null
}

export type CreateCodeInput = {
  code: string
  affiliateEmail: string
  maxRedemptions?: number
  note?: string
}

/** Creates a code for the user with `affiliateEmail`, then syncs it to Stripe. */
export async function createAffiliateCode(
  input: CreateCodeInput,
  adminId: string,
  now = new Date()
): Promise<AffiliateCodeRecord> {
  const code = parseCode(input.code)
  if (!code) throw new UserError(CODE_MESSAGES.invalid)
  const affiliate = await findUserByEmail(input.affiliateEmail)
  if (!affiliate) throw new UserError(CODE_MESSAGES.userMissing)
  const { affiliateCodes } = await getCollections()
  const doc = {
    code,
    affiliateUserId: affiliate.id,
    discountPercent: AFFILIATE_DEFAULTS.discountPercent,
    commissionPercent: AFFILIATE_DEFAULTS.commissionPercent,
    windowMonths: AFFILIATE_DEFAULTS.windowMonths,
    active: true,
    ...(input.maxRedemptions ? { maxRedemptions: input.maxRedemptions } : {}),
    redemptions: 0,
    createdBy: adminId,
    createdAt: now,
    updatedAt: now,
    ...(input.note ? { note: input.note } : {}),
    stripeSync: "pending" as const,
  }
  let _id: ObjectId
  try {
    _id = (await affiliateCodes.insertOne(doc)).insertedId
  } catch (caught) {
    if (isDuplicateKeyError(caught)) throw new UserError(CODE_MESSAGES.taken)
    throw caught
  }
  return syncCodeToStripe({ _id, ...doc })
}

async function codeById(id: string): Promise<AffiliateCodeRecord> {
  if (!ObjectId.isValid(id)) throw new UserError("Not found.")
  const { affiliateCodes } = await getCollections()
  const record = await affiliateCodes.findOne({ _id: new ObjectId(id) })
  if (!record) throw new UserError("Not found.")
  return record
}

/** Turns a code on or off. Existing referrals keep their window either way. */
export async function setCodeActive(
  id: string,
  active: boolean,
  now = new Date()
): Promise<void> {
  const record = await codeById(id)
  const { affiliateCodes } = await getCollections()
  await affiliateCodes.updateOne(
    { _id: record._id },
    active
      ? { $set: { active, updatedAt: now }, $unset: { deactivatedAt: "" } }
      : { $set: { active, updatedAt: now, deactivatedAt: now } }
  )
  await syncPromotionActive(record, active)
}

/**
 * Assigns a code to another user. Future commissions on the code's new
 * customers go to them; referrals already made keep their affiliate.
 */
export async function reassignCode(
  id: string,
  email: string,
  now = new Date()
): Promise<{ email: string }> {
  const record = await codeById(id)
  const affiliate = await findUserByEmail(email)
  if (!affiliate) throw new UserError(CODE_MESSAGES.userMissing)
  const { affiliateCodes } = await getCollections()
  await affiliateCodes.updateOne(
    { _id: record._id },
    { $set: { affiliateUserId: affiliate.id, updatedAt: now } }
  )
  return { email: affiliate.email }
}

/** Retries the Stripe sync of one code. */
export async function retryCodeSync(id: string): Promise<string> {
  const record = await codeById(id)
  const after = await syncCodeToStripe({ ...record, stripeSync: "pending" })
  return after.stripeSync
}

export async function listCodesForAffiliate(
  userId: string
): Promise<AffiliateCodeRecord[]> {
  const { affiliateCodes } = await getCollections()
  return affiliateCodes
    .find({ affiliateUserId: userId })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()
}
