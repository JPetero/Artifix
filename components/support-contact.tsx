import { SUPPORT_DISCORD } from "@/lib/brand"
import { cn } from "@/lib/utils"

/**
 * How to reach support (decision 13.46): our Discord when
 * NEXT_PUBLIC_SUPPORT_DISCORD is set, with email as the fallback. Works in
 * server and client components (the email comes in as a prop).
 */
export function SupportContact({
  email,
  className,
}: {
  email: string
  className?: string
}) {
  const link = cn("underline", className)
  const mail = (
    <a className={link} href={`mailto:${email}`}>
      {email}
    </a>
  )
  if (!SUPPORT_DISCORD) return mail
  return (
    <>
      <a
        className={link}
        href={SUPPORT_DISCORD}
        target="_blank"
        rel="noopener noreferrer"
      >
        our Discord
      </a>{" "}
      or {mail}
    </>
  )
}
