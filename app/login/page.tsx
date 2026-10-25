import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { AuthPageShell } from "@/components/auth/auth-page-shell"
import { SignInForm } from "@/components/auth/sign-in-form"
import { safeCallbackPath } from "@/lib/auth/constants"
import { getCurrentUserId } from "@/lib/auth/current-user"
import { authErrorMessage } from "@/lib/auth/error-messages"

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in or create an account with a one-time email link.",
  robots: { index: false },
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/**
 * Full-page sign-in (decision 6.7): deep links, proxy.ts redirects and the
 * Auth.js sign-in page. Signed-in visitors go straight to callbackUrl.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const params = await searchParams
  const callbackUrl = safeCallbackPath(first(params.callbackUrl))
  if (await getCurrentUserId()) redirect(callbackUrl)
  const error = first(params.error)

  return (
    <AuthPageShell>
      {error ? (
        <p
          role="alert"
          className="mb-6 rounded-xl border border-q-border-error bg-q-state-error-bg px-3 py-2 text-q-caption-sm-medium text-q-state-error-fg"
        >
          {authErrorMessage(error)}
        </p>
      ) : null}
      <SignInForm
        callbackUrl={callbackUrl}
        subtitle="Sign in to keep creating. New here? The same link creates your account."
      />
    </AuthPageShell>
  )
}
