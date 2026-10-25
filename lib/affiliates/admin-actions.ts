"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireAdminWrite } from "@/lib/admin/guard"
import {
  approveWithdrawal,
  rejectWithdrawal,
  syncWithdrawalById,
} from "@/lib/payouts/withdrawals"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { runAction } from "@/lib/studio/server-db"

import {
  createAffiliateCode,
  reassignCode,
  retryCodeSync,
  setCodeActive,
} from "./codes"

/**
 * Admin actions for affiliate codes and payouts (decision 13.30). Each one
 * checks the admin role and the admin write limit on the server first
 * (members and signed-out callers get "Not found."), validates its input
 * with zod, and logs ids only.
 */

function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = issue?.path.join(".")
    throw new UserError(
      field ? `Invalid ${field}: ${issue?.message}.` : "Invalid request."
    )
  }
  return result.data
}

function audit(action: string, adminId: string, target: string): void {
  console.info(`[admin] ${action}`, { adminId, target })
}

function refresh(path: string): void {
  try {
    revalidatePath(path)
  } catch {
    // Outside a request (tests) there is nothing to revalidate.
  }
}

const objectId = z.string().regex(/^[0-9a-f]{24}$/i, "must be an id")

const createInput = z.object({
  code: z.string().trim().min(1).max(64),
  affiliateEmail: z.email().max(200),
  maxRedemptions: z.coerce.number().int().positive().max(1_000_000).optional(),
  note: z.string().trim().max(200).optional(),
})

export async function adminCreateAffiliateCode(
  data: unknown
): Promise<ActionResult<{ id: string; code: string; stripeSync: string }>> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(createInput, data)
    const record = await createAffiliateCode(
      {
        code: input.code,
        affiliateEmail: input.affiliateEmail,
        ...(input.maxRedemptions
          ? { maxRedemptions: input.maxRedemptions }
          : {}),
        ...(input.note ? { note: input.note } : {}),
      },
      admin.id
    )
    audit("affiliate code created", admin.id, record._id.toHexString())
    refresh("/admin/affiliates")
    return {
      id: record._id.toHexString(),
      code: record.code,
      stripeSync: record.stripeSync,
    }
  })
}

export async function adminSetAffiliateCodeActive(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(z.object({ id: objectId, active: z.boolean() }), data)
    await setCodeActive(input.id, input.active)
    audit(
      input.active ? "affiliate code activated" : "affiliate code deactivated",
      admin.id,
      input.id
    )
    refresh("/admin/affiliates")
    return null
  })
}

export async function adminReassignAffiliateCode(
  data: unknown
): Promise<ActionResult<{ email: string }>> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(
      z.object({ id: objectId, email: z.email().max(200) }),
      data
    )
    const result = await reassignCode(input.id, input.email)
    audit("affiliate code reassigned", admin.id, input.id)
    refresh("/admin/affiliates")
    return result
  })
}

export async function adminSyncAffiliateCode(
  data: unknown
): Promise<ActionResult<{ stripeSync: string }>> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(z.object({ id: objectId }), data)
    const stripeSync = await retryCodeSync(input.id)
    audit("affiliate code synced", admin.id, input.id)
    refresh("/admin/affiliates")
    return { stripeSync }
  })
}

export async function adminApprovePayout(
  data: unknown
): Promise<ActionResult<{ status: string }>> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(z.object({ id: objectId }), data)
    const request = await approveWithdrawal(admin.id, input.id)
    audit("payout approved", admin.id, input.id)
    refresh("/admin/payouts")
    return { status: request.status }
  })
}

export async function adminRejectPayout(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(
      z.object({ id: objectId, note: z.string().trim().min(1).max(300) }),
      data
    )
    await rejectWithdrawal(admin.id, input.id, input.note)
    audit("payout declined", admin.id, input.id)
    refresh("/admin/payouts")
    return null
  })
}

export async function adminSyncPayout(
  data: unknown
): Promise<ActionResult<{ status: string }>> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(z.object({ id: objectId }), data)
    const status = await syncWithdrawalById(input.id)
    audit("payout status checked", admin.id, input.id)
    refresh("/admin/payouts")
    return { status }
  })
}
