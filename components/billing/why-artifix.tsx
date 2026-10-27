import Link from "next/link"
import {
  BadgePercent,
  Globe2,
  Infinity as InfinityIcon,
  Layers,
  Link2,
  RotateCcw,
} from "lucide-react"

/**
 * Why creators choose Artifix (decision 13.72): what the site does that a
 * creator gets around the models. Every line is true today; no price
 * comparison with other studios (Artifix is not cheaper for every model).
 */

const REASONS = [
  {
    icon: Layers,
    title: "Every top model, one account",
    text: "Image, video and audio models from the leading labs, with one login and one credit balance.",
  },
  {
    icon: RotateCcw,
    title: "Pay only for results",
    text: "Failed or blocked runs refund their credits automatically.",
  },
  {
    icon: InfinityIcon,
    title: "Packs never expire",
    text: "Credit packs are one-time purchases. Use them this week or next year.",
  },
  {
    icon: Globe2,
    title: "Fair prices in your country",
    text: "Local prices in many countries, including the Philippines, India and Brazil. Same credits everywhere.",
  },
  {
    icon: Link2,
    title: "Built for creators",
    text: "Link-in-bio pages with an 18+ gate and a visible AI label, made from your own generations.",
    href: "/link-pages",
  },
  {
    icon: BadgePercent,
    title: "Earn with us",
    text: "Share your code: friends save 10% and you earn 10% of what they pay for 12 months.",
    href: "/account/affiliate",
  },
] as const

export function WhyArtifix() {
  return (
    <section aria-labelledby="why-title" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2
          id="why-title"
          className="font-heading text-[22px] leading-7 font-bold tracking-[-0.02em] uppercase md:text-[28px] md:leading-8"
        >
          Why creators choose Artifix
        </h2>
        <p className="text-sm leading-5 text-muted-foreground">
          More than models: the things around them that save you money and time.
        </p>
      </div>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {REASONS.map((reason) => {
          const Icon = reason.icon
          const body = (
            <>
              <Icon aria-hidden className="size-5 text-primary" />
              <h3 className="text-[15px] leading-5 font-semibold">
                {reason.title}
              </h3>
              <p className="text-[13px] leading-5 text-q-text-secondary">
                {reason.text}
              </p>
            </>
          )
          return (
            <li key={reason.title}>
              {"href" in reason ? (
                <Link
                  href={reason.href}
                  className="flex h-full flex-col gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 transition-colors hover:bg-white/[0.06]"
                >
                  {body}
                </Link>
              ) : (
                <div className="flex h-full flex-col gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                  {body}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
