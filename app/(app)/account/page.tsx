import { supportEmail } from "@/lib/support"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import {
  BalanceCard,
  LedgerList,
  LinkPill,
  Panel,
  PlanSummary,
  formatDate,
} from "@/components/billing/account-sections"
import { isAffiliate } from "@/lib/affiliates/reads"
import { getBillingAccount, getLedgerPage } from "@/lib/billing/account"
import { getViewer } from "@/lib/site/server"

export const metadata: Metadata = { title: "Account" }

/**
 * /account (brief §9): the profile, the balance by bucket, the plan and its
 * renewal, and the latest credit activity, with links to Billing. Signed-in
 * only (proxy.ts redirects; this page checks the session itself).
 */
export default async function AccountPage() {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Faccount")
  const [account, recent, affiliate] = await Promise.all([
    getBillingAccount(viewer.id),
    getLedgerPage(viewer.id, null, 5),
    isAffiliate(viewer.id).catch(() => false),
  ])
  if (!account) redirect("/login?callbackUrl=%2Faccount")

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 py-6 md:py-10">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
          Account
        </h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Your profile, credits and plan.
        </p>
      </header>
      <Panel title="Profile">
        <dl className="grid grid-cols-1 gap-3 text-sm leading-5 sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-[13px] text-muted-foreground">Email</dt>
            <dd className="truncate">{account.email}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Member since</dt>
            <dd>{formatDate(account.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Role</dt>
            <dd>{account.isAdmin ? "Admin" : "Member"}</dd>
          </div>
        </dl>
      </Panel>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BalanceCard account={account} />
        <PlanSummary
          account={account}
          action={<LinkPill href="/account/billing">Billing</LinkPill>}
        />
      </div>
      {affiliate ? (
        <Panel
          title="Affiliate"
          action={<LinkPill href="/account/affiliate">Dashboard</LinkPill>}
        >
          <p className="text-sm leading-5 text-q-text-secondary">
            Your codes, referred customers, earnings and withdrawals.
          </p>
        </Panel>
      ) : null}
      <Panel
        title="Recent activity"
        action={
          <LinkPill href="/account/billing#history">Credit history</LinkPill>
        }
      >
        <LedgerList rows={recent.rows} />
      </Panel>
      <p className="text-q-caption-sm-regular text-q-text-secondary">
        Need help with your account?{" "}
        <a className="underline" href={`mailto:${supportEmail()}`}>
          {supportEmail()}
        </a>{" "}
        ·{" "}
        <a className="underline" href="/support">
          Help and support
        </a>
      </p>
    </div>
  )
}
