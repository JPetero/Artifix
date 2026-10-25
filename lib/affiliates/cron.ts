import "server-only"

import { syncOpenWithdrawals } from "@/lib/payouts/withdrawals"

import { releaseHeldEarnings } from "./payments"
import { syncPendingCodes } from "./stripe-sync"

/** One affiliate tick: hold → available, payout settlement, Stripe code retries. */
export async function runAffiliateCron(now = new Date()) {
  const released = await releaseHeldEarnings(now)
  const payouts = await syncOpenWithdrawals(now)
  const codesSynced = await syncPendingCodes()
  return { released, payouts, codesSynced }
}
