import type { Metadata } from "next"
import Link from "next/link"

import { LegalDraft, type LegalSection } from "@/components/legal/legal-draft"
import { BRAND_NAME, PRODUCT_NAME } from "@/lib/brand"

export const metadata: Metadata = {
  title: "Terms of Use (draft)",
  description: `The draft outline of the ${BRAND_NAME} Terms of Use, to be replaced by the final text before launch.`,
}

const SECTIONS: readonly LegalSection[] = [
  {
    id: "agreement",
    title: "Who we are and this agreement",
    points: [
      `Who operates ${PRODUCT_NAME}, how to contact us, and that using the service means accepting these terms.`,
      "How we announce changes to the terms, and when changes take effect.",
    ],
    note: "Company name, registered address, governing law and the notice period for changes.",
  },
  {
    id: "eligibility",
    title: "Eligibility: 18 and over",
    points: [
      `${BRAND_NAME} is for adults only. You must be at least 18 years old (or the age of majority where you live, if higher) to create an account; you confirm this when you first sign in.`,
      "One person per account; business use on behalf of an organisation.",
      "We may close accounts that break the age rule or these terms.",
    ],
  },
  {
    id: "accounts",
    title: "Your account",
    points: [
      "Sign-in by email link; keeping access to your inbox secure.",
      "What happens when you delete your account, and what we keep for legal or billing reasons.",
    ],
  },
  {
    id: "credits",
    title: "Credits, plans and payments",
    points: [
      "Generations cost credits. A plan adds credits each billing period; top-up packs add credits that do not reset.",
      "Prices are shown before you generate; you are never charged more than the price shown.",
      "Payments are processed by our payment provider. Plans renew until cancelled; cancellation takes effect at the end of the period.",
      "Credits have no cash value and cannot be transferred or exchanged for money.",
    ],
    note: "Renewal, cancellation and expiry rules per plan; taxes; consumer withdrawal rights where they apply.",
  },
  {
    id: "refunds",
    title: "Refunds for failed or blocked generations",
    points: [
      "If a generation fails, times out or is blocked by a content filter, the credits it cost are returned to your balance automatically.",
      "Credits spent on generations that completed are not refunded because you dislike the result.",
      "How to ask for a refund of a payment, and the cases where one is given.",
    ],
    note: "Payment refund policy and timelines, and how statutory consumer rights apply.",
  },
  {
    id: "ai-content",
    title: "AI-generated content",
    points: [
      "Outputs are made by third-party AI models and can be inaccurate, unexpected or similar to other people's outputs.",
      "Who owns what you create, and the licence you give us to store, process and show it (for example when you publish to Community).",
      "You are responsible for your prompts, the files you upload and how you use the outputs, including any rights in uploaded material.",
      "Labelling AI-generated media where the law or a platform requires it.",
    ],
    note: "Ownership and licence wording, and the terms of the AI model providers that must be passed on.",
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    points: [
      <>
        Everything you make or upload must follow the{" "}
        <Link href="/legal/acceptable-use" className="underline">
          Acceptable Use Policy
        </Link>
        . It prohibits, among other things, any sexual content involving minors,
        non-consensual intimate imagery and deceptive impersonation of real
        people.
      </>,
      "Breaking it can lead to removed content, suspended accounts and reports to the authorities.",
    ],
  },
  {
    id: "community",
    title: "Publishing to Community",
    points: [
      "Publishing is optional and per generation; published work, its prompt and settings are visible to everyone.",
      "Anyone can report a publication; we may remove published content at our discretion.",
    ],
  },
  {
    id: "affiliates",
    title: "Affiliate program and payouts",
    points: [
      "Members can share a referral code. Referred customers get a discount; the affiliate earns a commission on their payments for a limited period.",
      "Commissions are held for a period before they can be withdrawn, and a minimum balance applies to withdrawals.",
      "Payouts go to a payout method in your name. We may withhold or reverse commissions for refunds, chargebacks, fraud or self-referrals.",
      "You are responsible for taxes on your earnings.",
    ],
    note: "Commission rate and window, hold period, minimum withdrawal, payout methods and fees, tax forms, and the right to change or end the program.",
  },
  {
    id: "liability",
    title: "Disclaimers and liability",
    points: [
      "The service is provided as is; availability of models can change.",
      "Limits of our liability, and your responsibility for claims arising from your content.",
    ],
    note: "Disclaimer, limitation of liability and indemnity wording for the owner's jurisdiction.",
  },
  {
    id: "termination",
    title: "Suspension and termination",
    points: [
      "When we may suspend or close an account, and what happens to remaining credits and content.",
    ],
  },
  {
    id: "law",
    title: "Governing law and disputes",
    points: ["Which law applies and where disputes are resolved."],
    note: "Governing law, venue and any dispute-resolution process.",
  },
]

/** Draft Terms of Use (decisions 13.18, 13.34): the owner replaces it before launch. */
export default function TermsPage() {
  return (
    <LegalDraft
      href="/legal/terms"
      summary={`These terms will set the rules for using ${BRAND_NAME}: who can use it, how credits and payments work, what happens when a generation fails, who owns what you create, and the affiliate program.`}
      sections={SECTIONS}
    />
  )
}
