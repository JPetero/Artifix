import type { Metadata } from "next"

import { LegalDraft, type LegalSection } from "@/components/legal/legal-draft"
import { BRAND_NAME } from "@/lib/brand"

export const metadata: Metadata = {
  title: "Privacy Policy (draft)",
  description: `The draft outline of the ${BRAND_NAME} Privacy Policy, to be replaced by the final text before launch.`,
}

const SECTIONS: readonly LegalSection[] = [
  {
    id: "controller",
    title: "Who is responsible for your data",
    points: [
      "The company that operates the service and how to reach it about privacy.",
    ],
    note: "Controller name and address, and a data protection contact if one is required.",
  },
  {
    id: "collect",
    title: "What we collect",
    points: [
      "Account data: your email address, sign-in records and your confirmation that you are 18 or over.",
      "What you make: prompts, uploaded files, generated images, videos and audio, projects and publications.",
      "Billing data: plan, credit history and payment records. Card details are handled by our payment provider, not stored by us.",
      "Affiliate data: referral codes, referrals, earnings and the payout details you provide.",
      "Technical data: security logs, rate-limit records and cookies that keep you signed in.",
    ],
  },
  {
    id: "use",
    title: "How we use it",
    points: [
      "To run the service: sign-in, generating media, storing your library, billing and support.",
      "To keep it safe: rate limits, abuse prevention, content moderation and handling reports.",
      "To send service emails, such as sign-in links and receipts.",
    ],
    note: "The legal basis for each purpose, where the law requires one.",
  },
  {
    id: "providers",
    title: "Who we share it with",
    points: [
      "AI model providers receive your prompts and the files you attach, to generate your media.",
      "Hosting, database, storage, email and payment providers process data on our behalf.",
      "Content you publish to Community is visible to everyone.",
      "Authorities, when the law requires it or to report illegal content.",
    ],
    note: "The list of processors and where they are based, and international transfer safeguards.",
  },
  {
    id: "cookies",
    title: "Cookies",
    points: [
      "Essential cookies keep you signed in and remember your choices; they are always on.",
      "Non-essential cookies (such as analytics) load only after you accept them in the cookie banner, and you can change your choice at any time.",
    ],
  },
  {
    id: "retention",
    title: "How long we keep it",
    points: [
      "Your library stays until you delete it or close your account.",
      "Billing and ledger records are kept as long as tax and accounting rules require.",
    ],
    note: "Retention periods per data category.",
  },
  {
    id: "rights",
    title: "Your rights",
    points: [
      "Access, correction, deletion, export and objection, and how to use them.",
      "The right to complain to a data protection authority.",
    ],
  },
  {
    id: "minors",
    title: "Children",
    points: [
      `${BRAND_NAME} is for adults only. We do not knowingly collect data from anyone under 18 and close such accounts when we learn of them.`,
    ],
  },
  {
    id: "changes",
    title: "Changes to this policy",
    points: ["How we tell you about changes."],
  },
]

/** Draft Privacy Policy (decisions 13.18, 13.34): the owner replaces it before launch. */
export default function PrivacyPage() {
  return (
    <LegalDraft
      href="/legal/privacy"
      summary={`This policy will explain what ${BRAND_NAME} collects, why, who it is shared with, how long it is kept, and the choices and rights you have.`}
      sections={SECTIONS}
    />
  )
}
