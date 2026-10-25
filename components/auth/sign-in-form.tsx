"use client"

import {
  useId,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react"
import Link from "next/link"
import { ArrowLeft, Loader2, Mail } from "lucide-react"

import { Input } from "@/components/ui/input"
import { requestMagicLink, signInWithGoogle } from "@/lib/auth/actions"
import {
  EMAIL_SIGN_IN_ENABLED,
  GOOGLE_SIGN_IN_ENABLED,
  magicLinkLifetimeLabel,
  SIGN_IN_ERROR_MESSAGES,
} from "@/lib/auth/constants"
import { BRAND_NAME } from "@/lib/brand"
import { cn } from "@/lib/utils"

/**
 * The magic-link form shared by the auth modal and /login (decision 6.7): one
 * email field, Continue (disabled until the address looks valid), the
 * 18+ / Terms / Privacy consent checkbox, and the "check your email" state in
 * the same column. "Continue with Google" joins it when
 * NEXT_PUBLIC_AUTH_GOOGLE=1 (decision 13.48), behind the same consent; with
 * NEXT_PUBLIC_AUTH_EMAIL=0 (no email domain yet) Google is the only way in.
 *
 * The checkbox shows on every request, not once per device: the server
 * cannot tell a first sign-in from a returning one without revealing whether
 * an account exists, and a per-device memory would let a second person on
 * the same browser sign up without ticking it (decision 13.18).
 */

/** A light check; the server validates properly. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function isPlausibleEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim())
}

export function SignInForm({
  callbackUrl,
  title = `Welcome to ${BRAND_NAME}`,
  subtitle = "Sign in or create your account with a magic link.",
  onSentChange,
  onSent,
  className,
}: {
  /** Same-origin path to land on after following the link; defaults to this page. */
  callbackUrl?: string
  title?: ReactNode
  subtitle?: ReactNode
  /** Told when the form switches to (true) or from (false) "check your email". */
  onSentChange?: (sent: boolean) => void
  /** Told the (normalised) address each time a link is sent. */
  onSent?: (email: string) => void
  className?: string
}) {
  const ids = { email: useId(), consent: useId(), error: useId() }
  const [email, setEmail] = useState("")
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const valid = isPlausibleEmail(email)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!valid || pending) return
    if (!consent) {
      setError(SIGN_IN_ERROR_MESSAGES.consent_required)
      return
    }
    setError(null)
    startTransition(async () => {
      const result = await requestMagicLink({
        email,
        consent: true,
        callbackUrl:
          callbackUrl ?? `${window.location.pathname}${window.location.search}`,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setSentTo(result.email)
      onSent?.(result.email)
      onSentChange?.(true)
    })
  }

  const google = () => {
    if (pending) return
    if (!consent) {
      setError(SIGN_IN_ERROR_MESSAGES.consent_required)
      return
    }
    setError(null)
    startTransition(async () => {
      // Redirects to Google on success; a value comes back only on failure.
      const result = await signInWithGoogle({
        consent: true,
        callbackUrl:
          callbackUrl ?? `${window.location.pathname}${window.location.search}`,
      })
      if (!result.ok) setError(result.error)
    })
  }

  if (sentTo) {
    return (
      <div
        className={cn("flex w-full flex-col items-center gap-5", className)}
        role="status"
        aria-live="polite"
      >
        <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
          <Mail className="size-6 text-primary" />
        </span>
        <div className="flex flex-col items-center gap-2 text-center">
          <h2 className="text-q-headline-sm-semi-bold">Check your email</h2>
          <p className="text-q-body-sm-regular text-q-text-secondary">
            We sent a sign-in link to{" "}
            <span className="font-medium break-all text-foreground">
              {sentTo}
            </span>
            . Open it on this device to continue. It expires in{" "}
            {magicLinkLifetimeLabel()}.
          </p>
        </div>
        <p className="text-center text-q-caption-sm-regular text-q-text-secondary">
          No email? Check your spam folder, or try again in a minute.
        </p>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-q-body-sm-medium text-q-text-secondary hover:bg-white/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onClick={() => {
            setSentTo(null)
            setError(null)
            onSentChange?.(false)
          }}
        >
          <ArrowLeft className="size-4" /> Use a different email
        </button>
      </div>
    )
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className={cn("flex w-full flex-col gap-6", className)}
      aria-describedby={error ? ids.error : undefined}
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden
          className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground"
        >
          {BRAND_NAME.slice(0, 1).toUpperCase()}
        </span>
        <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.02em] md:text-3xl">
          {title}
        </h1>
        {subtitle ? (
          <p className="text-q-body-sm-regular text-q-text-secondary">
            {subtitle}
          </p>
        ) : null}
      </div>

      {EMAIL_SIGN_IN_ENABLED ? (
        <div className="flex flex-col gap-3">
          <label
            htmlFor={ids.email}
            className="text-q-caption-sm-regular text-q-text-secondary"
          >
            Email
          </label>
          <Input
            id={ids.email}
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder="name@example.com"
            value={email}
            invalid={error === SIGN_IN_ERROR_MESSAGES.invalid_email}
            onChange={(event) => {
              setEmail(event.target.value)
              if (error) setError(null)
            }}
            className="h-[52px] rounded-xl"
          />
          <button
            type="submit"
            disabled={!valid || pending}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] bg-white text-q-body-sm-semi-bold text-[#131517] transition-colors hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:bg-[rgb(41,43,44)] disabled:text-[rgb(115,116,117)]"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {pending ? "Sending link…" : "Continue"}
          </button>
        </div>
      ) : null}

      {GOOGLE_SIGN_IN_ENABLED ? (
        <button
          type="button"
          onClick={google}
          disabled={pending}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-white/15 bg-white/5 text-q-body-sm-semi-bold text-foreground transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="size-4">
            <path
              fill="#EA4335"
              d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12z"
            />
          </svg>
          Continue with Google
        </button>
      ) : null}

      <div className="flex items-start gap-3">
        <input
          id={ids.consent}
          type="checkbox"
          checked={consent}
          onChange={(event) => {
            setConsent(event.target.checked)
            if (error === SIGN_IN_ERROR_MESSAGES.consent_required)
              setError(null)
          }}
          className="mt-0.5 size-5 shrink-0 cursor-pointer rounded-md accent-primary"
        />
        <label
          htmlFor={ids.consent}
          className="cursor-pointer text-q-caption-sm-regular text-q-text-secondary"
        >
          I agree to the{" "}
          <Link
            href="/legal/terms"
            className="text-foreground underline"
            target="_blank"
          >
            Terms of Use
          </Link>
          , acknowledge the{" "}
          <Link
            href="/legal/privacy"
            className="text-foreground underline"
            target="_blank"
          >
            Privacy Policy
          </Link>
          , and confirm I am at least 18 years old.
        </label>
      </div>

      {error ? (
        <p
          id={ids.error}
          role="alert"
          className="rounded-xl border border-q-border-error bg-q-state-error-bg px-3 py-2 text-q-caption-sm-medium text-q-state-error-fg"
        >
          {error}
        </p>
      ) : null}
    </form>
  )
}
