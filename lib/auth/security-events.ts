import "server-only"

import { sendNoticeEmail } from "@/lib/email/notice"
import { getEnv } from "@/lib/env"

/**
 * Lockout and recovery events of two-factor accounts (decision 13.37): one
 * audit line each (ids only, never codes or numbers), and a copy to
 * OWNER_RECOVERY_EMAIL so the owner always sees, and can undo, what
 * happens to admin and support access. Delivery failures never block the
 * flow that raised the event.
 */

export type SecurityEvent =
  | "bootstrap_issued"
  | "enrolled"
  | "recovery_code_used"
  | "recovery_codes_regenerated"
  | "session_revoked"
  | "reset_requested"
  | "reset_pending"
  | "reset_completed"
  | "reset_canceled"
  | "reset_by_operator"
  | "owner_package_unlocked"
  | "owner_package_refused"

const SUBJECTS: Record<SecurityEvent, string> = {
  bootstrap_issued: "A two-factor setup code was created",
  enrolled: "An authenticator was added",
  recovery_code_used: "A recovery code was used to sign in",
  recovery_codes_regenerated: "Recovery codes were replaced",
  session_revoked: "A sign-in was blocked after repeated wrong codes",
  reset_requested: "A two-factor reset by SMS was requested",
  reset_pending: "A two-factor reset is scheduled",
  reset_completed: "A two-factor reset took effect",
  reset_canceled: "A scheduled two-factor reset was canceled",
  reset_by_operator: "Two-factor was reset by an operator",
  owner_package_unlocked:
    "Your Artifix owner package was unlocked for an install",
  owner_package_refused:
    "A wrong code was entered to unlock your Artifix owner package",
}

export async function securityEvent(
  event: SecurityEvent,
  account: { id: string; email?: string | null },
  details: string[] = []
): Promise<void> {
  console.info(`[auth][audit] ${event}`, { userId: account.id })
  const owner = getEnv().OWNER_RECOVERY_EMAIL
  if (!owner) return
  await sendNoticeEmail({
    to: owner,
    subject: `[Artifix security] ${SUBJECTS[event]}`,
    tag: `security-${event}`,
    text: [
      `${SUBJECTS[event]}.`,
      `Account: ${account.email ?? account.id}`,
      `When: ${new Date().toISOString()}`,
      ...details,
      "",
      "If this wasn't expected, run `pnpm admin:reset-2fa <email>` or remove the account from ADMIN_EMAILS / SUPPORT_EMAILS.",
    ].join("\n"),
  }).catch((error: unknown) => {
    console.error("[auth] security notice failed", {
      event,
      name: error instanceof Error ? error.name : typeof error,
    })
  })
}
