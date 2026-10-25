import { readAppliedCode } from "@/lib/affiliates/cookie"
import { getCodeBarState, type CodeBarState } from "@/lib/affiliates/reads"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { settleWithin } from "@/lib/site/server"

import { AffiliateCodeField } from "./code-field"

/**
 * The "Have a code?" row (decision 13.30), for /pricing and
 * /account/billing. Server part: reads the applied code (cookie) and the
 * viewer's referral, then hands a plain state to the client field. Hidden
 * while checkout is unavailable, so it never offers a code nothing can use.
 */
export async function AffiliateCodeBar({
  viewerId,
  billingEnabled,
  className,
}: {
  viewerId: string | null
  billingEnabled: boolean
  className?: string
}) {
  if (!billingEnabled || !isDatabaseConfigured()) return null
  const applied = await readAppliedCode()
  const state = await settleWithin<CodeBarState | null>(
    getCodeBarState(viewerId, applied),
    3000,
    null,
    "affiliate code read"
  )
  if (!state) return null
  return (
    <div className={className}>
      <AffiliateCodeField state={state} />
    </div>
  )
}
