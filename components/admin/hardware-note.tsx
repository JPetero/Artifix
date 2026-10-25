export type HardwareInfo = {
  summary: string
  tier: "cpu" | "low" | "standard" | "high"
  notice: string | null
}

const TIER_LABEL: Record<HardwareInfo["tier"], string> = {
  cpu: "processor only",
  low: "small GPU",
  standard: "GPU",
  high: "large GPU",
}

/** This PC and, when it matters, a plain speed note (decision 13.45). */
export function HardwareNote({ hardware }: { hardware?: HardwareInfo }) {
  if (!hardware) return null
  return (
    <>
      <li>
        This PC: {hardware.summary} ({TIER_LABEL[hardware.tier]})
      </li>
      {hardware.notice ? (
        <li className="text-amber-300">{hardware.notice}</li>
      ) : null}
    </>
  )
}
