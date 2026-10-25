import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Smartphone } from "lucide-react"

import { AuthPageShell } from "@/components/auth/auth-page-shell"
import { SmsRecoveryForm } from "@/components/auth/sms-recovery-form"
import { TwoFactorSignOut } from "@/components/auth/two-factor-forms"
import { getSessionToken, isTwoFactorPending } from "@/lib/auth/current-user"
import { recoveryPhoneChoices } from "@/lib/auth/sms-recovery"
import { pendingUserFor } from "@/lib/auth/two-factor"
import { supportEmail } from "@/lib/support"

export const metadata: Metadata = {
  title: "Lost your authenticator?",
  robots: { index: false },
}

/**
 * /login/2fa/recovery (decision 13.37): a fresh sign-in link plus an SMS
 * code schedules an authenticator reset 24 hours out. It never signs in.
 */
export default async function SmsRecoveryPage() {
  if (!(await isTwoFactorPending())) redirect("/login")
  const user = await pendingUserFor(await getSessionToken())
  if (!user?.enrolled) redirect("/login/2fa")
  const phones = recoveryPhoneChoices()
  return (
    <AuthPageShell>
      <div className="flex flex-col items-center gap-5 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
          <Smartphone className="size-6 text-primary" />
        </span>
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em]">
          Lost your authenticator?
        </h1>
        <p className="text-q-body-sm-regular text-q-text-secondary">
          A recovery code works at once. Without one, confirm a code sent to a
          recovery number: the authenticator is removed 24 hours later, unless
          someone cancels it from the notice we send to your email and every
          recovery number.
        </p>
        {user.resetPendingUntil ? (
          <p role="status" className="text-q-body-sm-regular">
            A reset is already scheduled for{" "}
            {user.resetPendingUntil.toUTCString()}.
          </p>
        ) : phones.length > 0 ? (
          <SmsRecoveryForm phones={phones} />
        ) : (
          <p className="text-q-body-sm-regular">
            SMS recovery isn&apos;t set up.
          </p>
        )}
        <p className="text-q-caption-sm-regular text-q-text-secondary">
          Can&apos;t sign in? Contact{" "}
          <a className="underline" href={`mailto:${supportEmail()}`}>
            {supportEmail()}
          </a>
          .
        </p>
        <TwoFactorSignOut />
      </div>
    </AuthPageShell>
  )
}
