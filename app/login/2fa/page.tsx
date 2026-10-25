import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { ShieldCheck } from "lucide-react"

import { AuthPageShell } from "@/components/auth/auth-page-shell"
import {
  TwoFactorCodeForm,
  TwoFactorSignOut,
} from "@/components/auth/two-factor-forms"
import { safeCallbackPath } from "@/lib/auth/constants"
import {
  getCurrentUserId,
  getSessionToken,
  isTwoFactorPending,
} from "@/lib/auth/current-user"
import { pendingUserFor } from "@/lib/auth/two-factor"
import { recoveryPhoneChoices } from "@/lib/auth/sms-recovery"
import { supportEmail } from "@/lib/support"
import Link from "next/link"

export const metadata: Metadata = {
  title: "Two-factor sign-in",
  robots: { index: false },
}

/**
 * /login/2fa (decision 13.37): a session signed in by link that still needs
 * its authenticator code. Nothing else is open to it.
 */
export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const next = safeCallbackPath(
    typeof params.next === "string" ? params.next : undefined
  )
  if (!(await isTwoFactorPending())) {
    if (await getCurrentUserId()) redirect(next)
    redirect("/login")
  }
  const user = await pendingUserFor(await getSessionToken())
  if (!user) redirect("/login")
  if (!user.enrolled)
    redirect(`/login/2fa/setup?next=${encodeURIComponent(next)}`)
  return (
    <AuthPageShell>
      <div className="flex flex-col items-center gap-5 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
          <ShieldCheck className="size-6 text-primary" />
        </span>
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em]">
          Two-factor sign-in
        </h1>
        <p className="text-q-body-sm-regular text-q-text-secondary">
          Enter the 6-digit code from your authenticator app for {user.email},
          or one of your recovery codes.
        </p>
        <TwoFactorCodeForm kind="verify" next={next} />
        {user.resetPendingUntil ? (
          <p
            role="status"
            className="text-q-caption-sm-regular text-q-text-secondary"
          >
            A reset of your authenticator is scheduled for{" "}
            {user.resetPendingUntil.toUTCString()}.
          </p>
        ) : recoveryPhoneChoices().length > 0 ? (
          <Link
            href={`/login/2fa/recovery?next=${encodeURIComponent(next)}`}
            className="text-q-caption-sm-regular underline-offset-4 hover:underline"
          >
            Lost your authenticator?
          </Link>
        ) : null}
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
