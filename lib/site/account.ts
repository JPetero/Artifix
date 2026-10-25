/**
 * What the header knows about the viewer (decisions 6.8, brief §5): the
 * minimal identity from the session plus the credit total read on the
 * server for this request. Never stored in the session; `credits` is null
 * when the balance could not be read (the pill is then left out).
 */
export type HeaderAccount = {
  email: string
  role: "user" | "admin" | "support"
  credits: number | null
}

const GROUPED = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 })

/**
 * The credit pill's number: grouped below 10,000 ("9,950"), then compact
 * with one decimal below 100K ("12.3K") and none above ("250K", "1.2M").
 */
export function formatCredits(total: number): string {
  if (!Number.isFinite(total)) return "0"
  const value = Math.max(0, Math.floor(total))
  if (value < 10_000) return GROUPED.format(value)
  const [unit, size] =
    value >= 1_000_000_000
      ? ["B", 1_000_000_000]
      : value >= 1_000_000
        ? ["M", 1_000_000]
        : ["K", 1_000]
  const scaled = value / size
  const digits = scaled < 100 ? 1 : 0
  const floored = Math.floor(scaled * 10 ** digits) / 10 ** digits
  return `${floored.toFixed(digits).replace(/\.0$/, "")}${unit}`
}

/** "1,234 credits" / "1 credit", for labels and screen readers. */
export function creditsLabel(total: number): string {
  const value = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0))
  return `${GROUPED.format(value)} ${value === 1 ? "credit" : "credits"}`
}

/** The avatar letter: the first letter or digit of the address, upper-case. */
export function accountInitial(email: string): string {
  const letter = Array.from(email).find(
    (char) => char.toLowerCase() !== char.toUpperCase() || /[0-9]/.test(char)
  )
  return letter ? letter.toUpperCase() : "?"
}
