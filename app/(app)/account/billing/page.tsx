import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import {
  BalanceCard,
  FOCUS,
  LedgerList,
  LinkPill,
  Panel,
  PlanSummary,
} from "@/components/billing/account-sections"
import { AffiliateCodeBar } from "@/components/affiliates/code-bar"
import { PortalButton } from "@/components/billing/checkout-button"
import { CheckoutNotice } from "@/components/billing/checkout-notice"
import { TopupPackGrid } from "@/components/billing/topup-packs"
import {
  getBillingAccount,
  getLedgerPage,
  getOffers,
} from "@/lib/billing/account"
import { getViewer } from "@/lib/site/server"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Billing" }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

const PAGE_LINK = cn(
  "inline-flex h-9 items-center rounded-[10px] bg-white/5 px-3 text-sm font-semibold hover:bg-white/10",
  FOCUS
)

/**
 * /account/billing (brief §8, §9): checkout notices, the plan with the
 * Paddle customer portal (cancellation, invoices, payment method; plan
 * changes go through the plan cards),
 * credit packs, and the paginated credit history in plain words.
 */
export default async function BillingPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Faccount%2Fbilling")
  const params = await searchParams
  const cursor = one(params.before) ?? null
  const checkout =
    one(params.plan) === "changed" ? "success" : one(params.checkout)
  const [account, history] = await Promise.all([
    getBillingAccount(viewer.id),
    getLedgerPage(viewer.id, cursor, 25),
  ])
  if (!account) redirect("/login?callbackUrl=%2Faccount%2Fbilling")
  const offers = getOffers()

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 py-6 md:py-10">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
          Billing
        </h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Your plan, credit packs and credit history.
        </p>
      </header>
      {checkout === "success" || checkout === "canceled" ? (
        <CheckoutNotice kind={checkout} />
      ) : null}
      {!offers.billingEnabled ? (
        <p
          role="status"
          className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-5 text-q-text-secondary"
        >
          Billing isn&apos;t configured yet, so plans and packs can&apos;t be
          bought on this site.
        </p>
      ) : null}
      <AffiliateCodeBar
        viewerId={viewer.id}
        billingEnabled={offers.billingEnabled}
        className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BalanceCard account={account} />
        <PlanSummary
          account={account}
          action={<LinkPill href="/pricing">Compare plans</LinkPill>}
        />
      </div>
      <Panel title="Manage billing">
        <p className="text-sm leading-5 text-q-text-secondary">
          Cancel your plan, update your payment method and download invoices in
          the Paddle customer portal. To change plans, pick one on Pricing.
        </p>
        <div className="max-w-[320px]">
          {offers.billingEnabled ? (
            <PortalButton>Open billing portal</PortalButton>
          ) : (
            <p className="text-sm text-muted-foreground">
              Available once billing is configured.
            </p>
          )}
        </div>
      </Panel>
      <Panel title="Credit packs">
        <p className="text-sm leading-5 text-q-text-secondary">
          One-time purchases. Pack credits never expire.
        </p>
        <TopupPackGrid
          plan={account.plan}
          offers={offers.billingEnabled ? offers.packs : null}
        />
      </Panel>
      <Panel title="Credit history" id="history">
        <LedgerList rows={history.rows} />
        {cursor || history.nextCursor ? (
          <nav
            aria-label="Credit history pages"
            className="flex flex-wrap gap-2"
          >
            {cursor ? (
              <Link href="/account/billing#history" className={PAGE_LINK}>
                Latest
              </Link>
            ) : null}
            {history.nextCursor ? (
              <Link
                href={`/account/billing?before=${encodeURIComponent(history.nextCursor)}#history`}
                className={PAGE_LINK}
              >
                Older
              </Link>
            ) : null}
          </nav>
        ) : null}
      </Panel>
    </div>
  )
}
