"use client"

import { SUPPORT_EMAIL } from "@/lib/brand"
import { SupportContact } from "@/components/support-contact"

/** The error boundary under the root layout: a plain message and a retry. */
export default function ErrorPage({
  reset,
}: {
  error: Error
  reset: () => void
}) {
  return (
    <main className="mx-auto flex min-h-[60svh] max-w-[560px] flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-[28px] leading-9 font-semibold">
        Something went wrong
      </h1>
      <p className="text-q-body-sm-regular text-q-text-secondary">
        Try again in a moment. If it keeps happening, contact us:{" "}
        <SupportContact email={SUPPORT_EMAIL} />.
      </p>
      <button
        type="button"
        onClick={reset}
        className="inline-flex h-10 items-center rounded-[10px] border border-white/10 px-4 hover:bg-white/5"
      >
        Try again
      </button>
    </main>
  )
}
