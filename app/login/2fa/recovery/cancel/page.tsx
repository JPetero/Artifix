import type { Metadata } from "next"
import { ShieldAlert } from "lucide-react"

import { AuthPageShell } from "@/components/auth/auth-page-shell"
import { CancelResetButton } from "@/components/auth/sms-recovery-form"

export const metadata: Metadata = {
  title: "Cancel the two-factor reset",
  robots: { index: false },
}

/**
 * /login/2fa/recovery/cancel?token= (decision 13.37): the link in the
 * pending-reset notices. A button, not the GET itself, cancels, so link
 * scanners cannot use it up.
 */
export default async function CancelResetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const token = (await searchParams).token
  return (
    <AuthPageShell>
      <div className="flex flex-col items-center gap-5 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
          <ShieldAlert className="size-6 text-primary" />
        </span>
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em]">
          Cancel the two-factor reset
        </h1>
        <p className="text-q-body-sm-regular text-q-text-secondary">
          If you did not ask to remove your authenticator, cancel the reset. The
          account keeps its current authenticator.
        </p>
        {typeof token === "string" ? (
          <CancelResetButton token={token} />
        ) : (
          <p role="alert">This link is incomplete.</p>
        )}
      </div>
    </AuthPageShell>
  )
}
