import type { Metadata } from "next"
import { redirect } from "next/navigation"
import QRCode from "qrcode"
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
import { otpauthUri } from "@/lib/auth/totp"
import {
  enrollmentSecret,
  pendingUserFor,
  startRecoveredEnrollment,
} from "@/lib/auth/two-factor"
import { supportEmail } from "@/lib/support"

export const metadata: Metadata = {
  title: "Set up two-factor sign-in",
  robots: { index: false },
}

/**
 * /login/2fa/setup (decision 13.37). An admin account signs in with an
 * authenticator code; the first enrollment needs a one-time setup code from
 * an operator (`pnpm admin:2fa-bootstrap <email>`), so the email alone can
 * never attach an authenticator. Then: the QR code and the manual key, a
 * first code, and the recovery codes (shown once).
 */
export default async function TwoFactorSetupPage({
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
  let user = await pendingUserFor(await getSessionToken())
  if (!user) redirect("/login")
  if (user.enrolled) redirect(`/login/2fa?next=${encodeURIComponent(next)}`)
  // After an SMS reset took effect, this sign-in enrolls without a setup code.
  if (user.recovered && (await startRecoveredEnrollment(user)))
    user = (await pendingUserFor(user.sessionToken))!
  const secret = await enrollmentSecret(user)
  const qr = secret
    ? await QRCode.toDataURL(otpauthUri(secret, user.email), {
        margin: 1,
        width: 220,
        errorCorrectionLevel: "M",
      })
    : null
  return (
    <AuthPageShell>
      <div className="flex flex-col items-center gap-5 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
          <ShieldCheck className="size-6 text-primary" />
        </span>
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em]">
          Set up two-factor sign-in
        </h1>
        {secret && qr ? (
          <>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Scan this code with Google Authenticator or another authenticator
              app, then enter the 6-digit code it shows. Finish within 15
              minutes of opening your sign-in link.
            </p>
            {/* A data URL: no third-party request (img-src allows data:). */}
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL QR code */}
            <img
              src={qr}
              width={220}
              height={220}
              alt="QR code for your authenticator app"
              className="rounded-lg bg-white p-2"
            />
            <p className="text-q-caption-sm-regular text-q-text-secondary">
              No camera? Enter this key in the app:{" "}
              <code
                aria-label="Manual key"
                className="font-mono text-sm break-all text-foreground"
              >
                {secret}
              </code>
            </p>
            <TwoFactorCodeForm kind="confirm" next={next} />
          </>
        ) : (
          <>
            <p className="text-q-body-sm-regular text-q-text-secondary">
              Admin accounts sign in with a code from an authenticator app. To
              add yours to {user.email}, enter the one-time setup code an
              operator gave you. Operators create one with{" "}
              <code className="font-mono">pnpm admin:2fa-bootstrap</code>; it
              works once, for 30 minutes.
            </p>
            <TwoFactorCodeForm kind="bootstrap" next={next} />
          </>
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
