import type { Metadata } from "next"
import Link from "next/link"

import { BRAND_NAME } from "@/lib/brand"
import { supportEmail } from "@/lib/support"
import { SupportContact } from "@/components/support-contact"

export const metadata: Metadata = {
  title: "Help and support",
  description: `How to reach ${BRAND_NAME} support and what to include.`,
}

/** /support (decision 13.37): the one place that says how to get help. */
export default function SupportPage() {
  const email = supportEmail()
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-8 px-4 py-10 md:py-16">
      <header className="flex flex-col gap-3">
        <h1 className="font-heading text-[32px] leading-10 font-bold tracking-[-0.03em] uppercase md:text-[44px] md:leading-[52px]">
          Help and support
        </h1>
        <p className="text-q-body-md-regular text-q-text-secondary">
          Something not working, a charge you don&apos;t recognise, or a
          question about your account? Message us and a person will answer.
        </p>
      </header>
      <section aria-labelledby="contact" className="flex flex-col gap-3">
        <h2 id="contact" className="text-xl font-semibold">
          Contact
        </h2>
        <p>
          Reach us through{" "}
          <SupportContact
            email={email}
            className="text-primary underline-offset-4"
          />
          . We answer within two business days, usually sooner.
        </p>
      </section>
      <section aria-labelledby="include" className="flex flex-col gap-3">
        <h2 id="include" className="text-xl font-semibold">
          What to include
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-q-text-secondary">
          <li>The email address of your {BRAND_NAME} account.</li>
          <li>
            For a generation: its link (Share → copy) or its id, the model and
            roughly when you ran it.
          </li>
          <li>
            For billing: the date and amount, and the last 4 digits of the card
            if you have them. Never send a full card number or a password.
          </li>
          <li>
            What you expected, and what happened instead. A screenshot helps.
          </li>
        </ul>
      </section>
      <section aria-labelledby="self" className="flex flex-col gap-3">
        <h2 id="self" className="text-xl font-semibold">
          Before you write
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-q-text-secondary">
          <li>
            Failed and blocked generations give their credits back on their own;
            your credit history on{" "}
            <Link className="underline" href="/account/billing">
              Billing
            </Link>{" "}
            shows each refund.
          </li>
          <li>
            No sign-in email? Check spam, then request a new link from{" "}
            <Link className="underline" href="/login">
              Sign in
            </Link>
            .
          </li>
          <li>
            Plans, packs and refunds: see{" "}
            <Link className="underline" href="/pricing">
              Pricing
            </Link>{" "}
            and the{" "}
            <Link className="underline" href="/legal/terms">
              Terms
            </Link>
            .
          </li>
        </ul>
      </section>
    </div>
  )
}
