import type { Metadata } from "next"

import { TwoFactorCodeForm } from "@/components/auth/two-factor-forms"
import { requireSupportPage } from "@/lib/admin/page-guard"
import { recoveryCodesLeft } from "@/lib/auth/two-factor"

export const metadata: Metadata = { title: "Security · Admin" }

/** /admin/security (decision 13.37): recovery codes and the authenticator. */
export default async function AdminSecurityPage() {
  const admin = await requireSupportPage()
  const left = await recoveryCodesLeft(admin.id)
  return (
    <div className="flex max-w-xl flex-col gap-6">
      <h1 className="text-2xl font-semibold">Security</h1>
      <section aria-labelledby="recovery" className="flex flex-col gap-3">
        <h2 id="recovery" className="text-lg font-semibold">
          Recovery codes
        </h2>
        <p className="text-sm text-muted-foreground">
          {left} of 10 unused. New codes replace all the old ones. Enter a
          current code from your app to continue.
        </p>
        <TwoFactorCodeForm kind="regenerate" />
      </section>
      <section aria-labelledby="reset" className="flex flex-col gap-3">
        <h2 id="reset" className="text-lg font-semibold">
          Remove the authenticator
        </h2>
        <p className="text-sm text-muted-foreground">
          Signs you out everywhere. Your next sign-in needs a new setup code
          from an operator.
        </p>
        <TwoFactorCodeForm kind="reset" />
      </section>
    </div>
  )
}
