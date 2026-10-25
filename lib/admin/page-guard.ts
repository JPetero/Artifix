import "server-only"

import { notFound } from "next/navigation"

import type { CurrentUser } from "@/lib/auth/current-user"

import { getAdmin } from "./guard"

/**
 * For admin pages and the admin layout: the admin, or notFound() (404).
 * Signed-out visitors never get here (proxy.ts redirects them to /login),
 * but the check does not rely on that.
 */
export async function requireAdminPage(): Promise<CurrentUser> {
  const admin = await getAdmin()
  if (!admin) notFound()
  return admin
}
