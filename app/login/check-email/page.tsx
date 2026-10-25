import type { Metadata } from "next"
import Link from "next/link"
import { Mail } from "lucide-react"

import { AuthPageShell } from "@/components/auth/auth-page-shell"
import { magicLinkLifetimeLabel } from "@/lib/auth/constants"

export const metadata: Metadata = {
  title: "Check your email",
  robots: { index: false },
}

/** Auth.js's verify-request page: shown after a link is sent. */
export default function CheckEmailPage() {
  return (
    <AuthPageShell>
      <div
        className="flex flex-col items-center gap-5 text-center"
        role="status"
      >
        <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
          <Mail className="size-6 text-primary" />
        </span>
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em]">
          Check your email
        </h1>
        <p className="text-q-body-sm-regular text-q-text-secondary">
          We sent you a sign-in link. Open it on this device to continue. It
          expires in {magicLinkLifetimeLabel()}.
        </p>
        <p className="text-q-caption-sm-regular text-q-text-secondary">
          No email? Check your spam folder, or request a new link.
        </p>
        <Link
          href="/login"
          className="inline-flex h-10 items-center rounded-[10px] border border-white/10 px-4 text-q-body-sm-semi-bold hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Use a different email
        </Link>
      </div>
    </AuthPageShell>
  )
}
