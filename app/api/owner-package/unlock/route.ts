import { NextResponse } from "next/server"

import { verifyAuthenticatorCode } from "@/lib/auth/two-factor"
import { securityEvent } from "@/lib/auth/security-events"
import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"
import { PACKAGE_ID, packageKey } from "@/lib/owner-package/key"
import { clientIp, consumeRateLimit } from "@/lib/rate-limit"

/**
 * POST /api/owner-package/unlock (decision 13.65): the owner package
 * installer sends { packageId, email, code }; the key comes back only for
 * an admin account with an enrolled authenticator, a valid code (TOTP once,
 * or a recovery code) and the package's own owner email (it is part of the
 * key). No session: the authenticator code is the credential, so attempts
 * are capped per package (5 per 15 minutes) and per IP (20 per hour), and
 * every unlock or wrong code emails OWNER_RECOVERY_EMAIL. Every refusal
 * reads the same, so it never tells which part was wrong. 404 while
 * OWNER_PACKAGE_SECRET is unset.
 */

export const dynamic = "force-dynamic"

const PER_PACKAGE = {
  scope: "owner-package:unlock",
  limit: 5,
  windowMs: 15 * 60_000,
} as const
const PER_IP = {
  scope: "owner-package:unlock-ip",
  limit: 20,
  windowMs: 60 * 60_000,
} as const

const REFUSED = "Wrong email or code."
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/

function refuse(status: number, error: string) {
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } }
  )
}

export async function POST(request: Request) {
  const secret = getEnv().OWNER_PACKAGE_SECRET
  if (!secret) return refuse(404, "Not found.")
  const body = (await request.json().catch(() => null)) as {
    packageId?: unknown
    email?: unknown
    code?: unknown
  } | null
  const packageId = typeof body?.packageId === "string" ? body.packageId : ""
  const email =
    typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
  const code = typeof body?.code === "string" ? body.code.trim() : ""
  if (
    !PACKAGE_ID.test(packageId) ||
    !EMAIL.test(email) ||
    !code ||
    code.length > 40
  )
    return refuse(400, "Send the package id, your email and the code.")

  const now = new Date()
  const ip = clientIp(request.headers) ?? "unknown"
  const [byPackage, byIp] = await Promise.all([
    consumeRateLimit(PER_PACKAGE, packageId, { now }),
    consumeRateLimit(PER_IP, ip, { now }),
  ])
  if (!byPackage.allowed || !byIp.allowed)
    return refuse(429, "Too many attempts. Wait 15 minutes and try again.")

  const { users } = await getCollections()
  const user = await users.findOne(
    { email },
    { projection: { _id: 1, email: 1, role: 1 } }
  )
  if (!user || user.role !== "admin") return refuse(401, REFUSED)
  const account = { id: String(user._id), email: user.email }
  if (!(await verifyAuthenticatorCode(account.id, code, now))) {
    await securityEvent("owner_package_refused", account, [
      `Package: ${packageId.slice(0, 8)}…`,
    ])
    return refuse(401, REFUSED)
  }
  await securityEvent("owner_package_unlocked", account, [
    `Package: ${packageId.slice(0, 8)}…`,
    `From: ${ip}`,
  ])
  return NextResponse.json(
    { key: packageKey(secret, packageId, email).toString("base64") },
    { headers: { "Cache-Control": "no-store" } }
  )
}
