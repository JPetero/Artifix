import "server-only"

import { SUPPORT_EMAIL } from "@/lib/brand"
import { getEnv } from "@/lib/env"

/**
 * The support mailbox: SUPPORT_EMAIL when set, else support@artifixstudio.com
 * (lib/brand.ts). Server-only; client components get it as a prop or use the
 * brand default (decision 13.37).
 */
export function supportEmail(): string {
  return getEnv().SUPPORT_EMAIL ?? SUPPORT_EMAIL
}
