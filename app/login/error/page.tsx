import type { Metadata } from "next"
import Link from "next/link"
import { CircleAlert } from "lucide-react"

import { AuthPageShell } from "@/components/auth/auth-page-shell"
import { authErrorMessage, isExpiredLinkError } from "@/lib/auth/error-messages"

export const metadata: Metadata = {
  title: "Sign-in problem",
  robots: { index: false },
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** Auth.js's error page: maps its codes to plain messages. */
export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const raw = (await searchParams).error
  const code = Array.isArray(raw) ? raw[0] : raw
  const expired = isExpiredLinkError(code)
  return (
    <AuthPageShell>
      <div className="flex flex-col items-center gap-5 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
          <CircleAlert className="size-6 text-q-state-error-fg" />
        </span>
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em]">
          {expired ? "Link expired" : "Couldn’t sign you in"}
        </h1>
        <p
          role="alert"
          className="text-q-body-sm-regular text-q-text-secondary"
        >
          {authErrorMessage(code)}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link
            href="/login"
            className="inline-flex h-10 items-center rounded-[10px] bg-white px-4 text-q-body-sm-semi-bold text-[#131517] hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {expired ? "Get a new link" : "Try again"}
          </Link>
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-[10px] border border-white/10 px-4 text-q-body-sm-semi-bold hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Back to the studio
          </Link>
        </div>
      </div>
    </AuthPageShell>
  )
}
