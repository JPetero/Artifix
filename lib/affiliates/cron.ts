import "server-only"

import { syncOpenWithdrawals } from "@/lib/payouts/withdrawals"

import { releaseHeldEarnings } from "./payments"

/** One affiliate tick: hold → available, then payout settlement. */
export async function runAffiliateCron(now = new Date()) {
  const released = await releaseHeldEarnings(now)
  const payouts = await syncOpenWithdrawals(now)
  return { released, payouts }
}
