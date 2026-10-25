import Link from "next/link"

import { supportEmail } from "@/lib/support"

/** The 404 page (also every route that answers "not found"). */
export default function NotFound() {
  const email = supportEmail()
  return (
    <main className="mx-auto flex min-h-[60svh] max-w-[560px] flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-[28px] leading-9 font-semibold">Page not found</h1>
      <p className="text-q-body-sm-regular text-q-text-secondary">
        This page doesn&apos;t exist, or it isn&apos;t yours to see.
      </p>
      <Link href="/" className="underline underline-offset-4">
        Back to Explore
      </Link>
      <p className="text-q-caption-sm-regular text-q-text-secondary">
        Need help? Contact{" "}
        <a className="underline" href={`mailto:${email}`}>
          {email}
        </a>
        .
      </p>
    </main>
  )
}
