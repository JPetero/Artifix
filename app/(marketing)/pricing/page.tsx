import type { Metadata } from "next"
import Link from "next/link"

import { AffiliateCodeBar } from "@/components/affiliates/code-bar"
import { PlanComparison } from "@/components/billing/comparison"
import { PricingFaq, type FaqItem } from "@/components/billing/faq"
import { WhyArtifix } from "@/components/billing/why-artifix"
import { PlanCards } from "@/components/billing/plan-cards"
import { TopupSection } from "@/components/billing/topup-packs"
import { Atmosphere, Aurora } from "@/components/site/atmosphere"
import {
  getBillingAccount,
  getCostExamples,
  getOffers,
  type BillingAccount,
} from "@/lib/billing/account"
import { BRAND_NAME } from "@/lib/brand"
import { getEnv } from "@/lib/env"
import { settleWithin, getViewer } from "@/lib/site/server"
import { cn } from "@/lib/utils"

export const metadata: Metadata = {
  title: "Pricing",
  description: `${BRAND_NAME} plans and credit packs: every model on every plan, credits that renew monthly, and packs that never expire.`,
}

const LIVE = new Set(["active", "trialing", "past_due", "unpaid"])

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)"

function faq(): FaqItem[] {
  return [
    {
      question: "What is a credit?",
      answer: (
        <>
          Credits pay for generations. Each model and setting has its own price,
          shown on the Generate button before you start, so you always know what
          a run costs. Longer, higher-resolution videos cost more than images.
        </>
      ),
    },
    {
      question: "What happens if a generation fails or is blocked?",
      answer: (
        <>
          You get the credits back automatically. Runs that fail, are blocked by
          the content filter or are canceled while queued are refunded in full,
          and the refund shows in your credit history.
        </>
      ),
    },
    {
      question: "Do my credits expire?",
      answer: (
        <>
          Plan credits renew with each billing period: on every paid invoice
          your plan balance is set to the plan&apos;s allowance, and unused plan
          credits do not roll over. Credits from packs never expire. We spend
          plan credits first, so pack credits last as long as possible.
        </>
      ),
    },
    {
      question: "How does annual billing work?",
      answer: (
        <>
          Annual plans cost 20% less than twelve monthly payments, and the whole
          year&apos;s credits arrive up front when the invoice is paid.
        </>
      ),
    },
    {
      question: "Can I cancel or change my plan?",
      answer: (
        <>
          Yes, any time, from{" "}
          <Link
            href="/account/billing"
            className="text-primary underline-offset-4 hover:underline"
          >
            Billing
          </Link>
          . When you cancel, your plan and its credits stay until the end of the
          period you paid for, then your account moves to Free. Pack credits
          stay with you.
        </>
      ),
    },
    {
      question: "Are there unlimited plans?",
      answer: (
        <>
          No. Every generation runs on paid compute, so every plan comes with a
          fixed number of credits. If you run out, buy a credit pack or move to
          a bigger plan.
        </>
      ),
    },
    {
      question: "How do I pay, and where are my receipts?",
      answer: (
        <>
          Payments go through Paddle, our reseller and merchant of record.
          Paddle emails a receipt for every payment, we email you when pack
          credits are added, and your invoices are in{" "}
          <Link
            href="/account/billing"
            className="text-primary underline-offset-4 hover:underline"
          >
            Billing
          </Link>
          .
        </>
      ),
    },
  ]
}

/**
 * /pricing (brief §9, ui-inventory §4.7, decision 13.14): the plan cards with
 * the Monthly / Annual switch, the comparison, the credit packs and the FAQ.
 * Signed out, every CTA opens sign-up and then continues to checkout.
 */
export default async function PricingPage() {
  const viewer = await getViewer()
  const [account, examples] = await Promise.all([
    viewer
      ? settleWithin<BillingAccount | null>(
          getBillingAccount(viewer.id),
          3000,
          null,
          "billing account read"
        )
      : Promise.resolve(null),
    settleWithin(getCostExamples(), 3000, [], "cost examples read"),
  ])
  const offers = getOffers()
  const signupBonus = getEnv().SIGNUP_BONUS_CREDITS
  const plan = account?.plan ?? "free"
  const subscribed = Boolean(account?.status && LIVE.has(account.status))

  return (
    <>
      <section
        aria-labelledby="pricing-title"
        className="relative overflow-hidden"
      >
        <Aurora className="h-[520px] opacity-60" />
        <Atmosphere className="h-[420px]" />
        <div className="relative mx-auto flex w-full max-w-[1440px] flex-col items-center gap-4 px-4 pt-12 pb-8 text-center md:pt-16">
          <h1
            id="pricing-title"
            className="max-w-[900px] font-heading text-[34px] leading-[38px] font-bold tracking-[-0.04em] uppercase md:text-[56px] md:leading-[58px]"
          >
            Plans and credits
          </h1>
          <p className="max-w-[620px] text-base leading-6 text-q-text-secondary md:text-lg md:leading-7">
            Every model on every plan. Pay for what you generate: failed and
            blocked runs are always refunded.
          </p>
          <AffiliateCodeBar
            viewerId={viewer?.id ?? null}
            billingEnabled={offers.billingEnabled}
            className="flex justify-center"
          />
        </div>
      </section>
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-16 px-4 pb-20 md:gap-20">
        <PlanCards
          viewer={{
            signedIn: viewer !== null,
            plan,
            interval: account?.interval ?? null,
            subscribed,
          }}
          examples={examples}
          offers={offers.billingEnabled ? offers.plans : null}
          signupBonus={signupBonus}
        />
        <PlanComparison signupBonus={signupBonus} />
        <TopupSection
          plan={plan}
          offers={offers.billingEnabled ? offers.packs : null}
        />
        <WhyArtifix />
        <PricingFaq items={faq()} />
        <section className="flex flex-col items-center gap-4 text-center">
          <p className="font-heading text-[22px] leading-7 font-bold uppercase md:text-[28px] md:leading-8">
            Ready to create?
          </p>
          <Link
            href="/video"
            className={cn(
              "inline-flex h-11 items-center justify-center rounded-[10px] bg-white px-5 text-sm leading-5 font-semibold text-[#131517] hover:bg-white/90",
              FOCUS
            )}
          >
            Start generating
          </Link>
          <p className="max-w-[560px] text-[13px] leading-5 text-muted-foreground">
            Prices in US dollars. Credit prices for each model are shown before
            you generate and can change when our providers change theirs.
          </p>
        </section>
      </div>
    </>
  )
}
