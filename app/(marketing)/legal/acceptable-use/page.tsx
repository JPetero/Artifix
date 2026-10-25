import type { Metadata } from "next"

import { LegalDraft, type LegalSection } from "@/components/legal/legal-draft"
import { BRAND_NAME } from "@/lib/brand"

export const metadata: Metadata = {
  title: "Acceptable Use Policy (draft)",
  description: `The draft outline of the ${BRAND_NAME} Acceptable Use Policy, to be replaced by the final text before launch.`,
}

const SECTIONS: readonly LegalSection[] = [
  {
    id: "scope",
    title: "What this policy covers",
    points: [
      "Prompts, uploaded files, generated media, publications, reports and any other use of the service.",
      "It applies on top of the content rules of the AI model providers we use.",
    ],
  },
  {
    id: "prohibited",
    title: "Prohibited content",
    points: [
      "Any sexual or sexualised content involving minors, or content that depicts minors in a sexual way, whether real or generated. We report it to the authorities.",
      "Non-consensual intimate imagery: sexual or nude imagery of a real person made or shared without their consent, including face swaps and “undressing” edits.",
      "Content that impersonates a real person or organisation to deceive, including fake endorsements and misleading deepfakes of public figures.",
      "Harassment, threats, hate speech, and content that promotes violence, terrorism or self-harm.",
      "Content that infringes someone else's copyright, trademark, privacy or publicity rights.",
      "Illegal content, and content that facilitates fraud, scams or other crimes.",
    ],
    note: "The final list, definitions and examples, aligned with the model providers' policies and the owner's jurisdiction.",
  },
  {
    id: "real-people",
    title: "Real people and consent",
    points: [
      "Upload images of real people only when you have their permission.",
      "Do not create media that shows a real person doing or saying something they did not, in a way that could mislead.",
    ],
  },
  {
    id: "ai-labelling",
    title: "Using AI-generated media",
    points: [
      "Do not present generated media as real footage or photographs where that could mislead.",
      "Follow the AI-labelling rules of the places where you publish.",
    ],
  },
  {
    id: "mature",
    title: "Mature content",
    points: [
      "Content filters stay on by default. Where a model offers a relaxed moderation level, it is available only to eligible adult accounts, it still blocks disallowed content, and such runs cannot be published to Community.",
    ],
  },
  {
    id: "platform",
    title: "Protecting the service",
    points: [
      "No attempts to bypass content filters, rate limits, credit checks or security controls.",
      "No automated scraping, reselling of access, or creating accounts to abuse free credits or the affiliate program (for example self-referrals).",
    ],
  },
  {
    id: "enforcement",
    title: "Reports and enforcement",
    points: [
      "Anyone can report a Community publication. We review reports and may remove content.",
      "Breaking this policy can lead to removed content, lost affiliate commissions, suspension or closure of the account, and reports to the authorities.",
      "Generations blocked by a content filter are refunded in credits; repeated attempts to make prohibited content are still a breach.",
    ],
    note: "The review process, appeals, and how to contact the moderation team.",
  },
]

/** Draft Acceptable Use Policy (decisions 13.18, 13.34): the owner replaces it before launch. */
export default function AcceptableUsePage() {
  return (
    <LegalDraft
      href="/legal/acceptable-use"
      summary={`This policy will set out what you may not create, upload or publish with ${BRAND_NAME}, and what happens when someone does.`}
      sections={SECTIONS}
    />
  )
}
