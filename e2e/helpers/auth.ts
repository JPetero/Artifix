import { spawnSync } from "node:child_process"
import { randomBytes, randomInt } from "node:crypto"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import { ObjectId } from "mongodb"

import { totp } from "../../lib/auth/totp"
import { appEnv, E2E, isRemote } from "../stack/config"
import { ROOT } from "../stack/processes"
import { db } from "./db"

/**
 * Sign-in helpers. Locally a user signs in exactly as a person does: the
 * /login form, then the magic link the dev mail transport saved under
 * .data/dev-mail. Against a deployment (no readable inbox) a session is
 * written straight into the deployment's database when E2E_MONGODB_URI is
 * set; otherwise signed-in scenarios are skipped there.
 */

const DEV_MAIL = path.join(ROOT, ".data", "dev-mail")

export function uniqueEmail(tag: string): string {
  return `e2e-${tag}-${Date.now().toString(36)}${randomBytes(3).toString("hex")}@artifix.test`
}

/** A random client address per context, so the per-IP magic-link limit (20/h) never trips the suite. */
function randomIp(): string {
  return `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`
}

/** Stores a "reject non-essential" cookie choice, so the banner stays away. */
export async function declineCookies(context: BrowserContext): Promise<void> {
  const base = new URL(test.info().project.use.baseURL ?? E2E.appUrl)
  await context.addCookies([
    {
      name: "artifix_consent",
      value: `v1.a0.m0.${Math.floor(Date.now() / 1000)}`,
      url: base.origin,
      sameSite: "Lax",
    },
  ])
}

function mailFor(email: string, since: number): string | null {
  let files: string[]
  try {
    files = readdirSync(DEV_MAIL)
  } catch {
    return null
  }
  const suffix = `-${email.replace(/[^a-zA-Z0-9@._+-]/g, "_")}.txt`
  const match = files
    .filter((name) => name.endsWith(suffix))
    .map((name) => path.join(DEV_MAIL, name))
    .filter((file) => statSync(file).mtimeMs >= since - 2000)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
  if (!match) return null
  const link = /https?:\/\/\S+\/api\/auth\/callback\/resend\S*/.exec(
    readFileSync(match, "utf8")
  )?.[0]
  return link ?? null
}

/** The magic link the dev transport saved for `email` after `since`. */
export async function readMagicLink(
  email: string,
  since: number
): Promise<string> {
  const deadline = Date.now() + 20_000
  for (;;) {
    const link = mailFor(email, since)
    if (link) return link
    if (Date.now() > deadline)
      throw new Error(`No magic link arrived for ${email}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

/** Fills and sends the /login form (or the sign-in modal already open on `page`). */
export async function requestMagicLink(
  page: Page,
  email: string
): Promise<number> {
  const since = Date.now()
  await page.getByRole("textbox", { name: "Email" }).fill(email)
  await page.getByRole("checkbox", { name: /I agree to the Terms/ }).check()
  await page.getByRole("button", { name: "Continue" }).click()
  return since
}

/** Signs `email` in through /login and the magic link; lands on `callbackPath` (default /). */
export async function signIn(
  page: Page,
  email: string,
  callbackPath = "/"
): Promise<void> {
  if (isRemote()) return signInRemote(page, email)
  await declineCookies(page.context())
  await page.setExtraHTTPHeaders({ "x-forwarded-for": randomIp() })
  await page.goto(`/login?callbackUrl=${encodeURIComponent(callbackPath)}`)
  const since = await requestMagicLink(page, email)
  await expect(
    page.getByRole("heading", { name: "Check your email" })
  ).toBeVisible()
  await page.goto(await readMagicLink(email, since))
  await page.waitForURL((url) => url.pathname === callbackPath.split("?")[0])
}

/** Remote: a session row in the deployment's database (E2E_MONGODB_URI). */
async function signInRemote(page: Page, email: string): Promise<void> {
  if (!process.env.E2E_MONGODB_URI)
    test.skip(true, "Signed-in scenarios on a deployment need E2E_MONGODB_URI")
  const database = await db()
  const users = database.collection("users")
  const now = new Date()
  const existing = await users.findOne({ email })
  const userId =
    existing?._id ??
    (
      await users.insertOne({
        _id: new ObjectId(),
        email,
        emailVerified: now,
        role: "user",
        plan: "free",
        credits: { subscription: 0, topup: 0 },
        termsAcceptedAt: now,
        createdAt: now,
      })
    ).insertedId
  const sessionToken = randomBytes(32).toString("hex")
  await database.collection("sessions").insertOne({
    sessionToken,
    userId,
    expires: new Date(now.getTime() + 24 * 3600_000),
  })
  const base = new URL(test.info().project.use.baseURL!)
  await declineCookies(page.context())
  await page.context().addCookies([
    {
      name:
        base.protocol === "https:"
          ? "__Secure-authjs.session-token"
          : "authjs.session-token",
      value: sessionToken,
      url: base.origin,
      httpOnly: true,
      secure: base.protocol === "https:",
      sameSite: "Lax",
    },
  ])
}

// Two-factor accounts (decision 13.37) ---------------------------------------------

/** Signs a two-factor account in by link; it lands on /login/2fa or /login/2fa/setup. */
export async function signInPending(page: Page, email: string): Promise<void> {
  await declineCookies(page.context())
  await page.setExtraHTTPHeaders({ "x-forwarded-for": randomIp() })
  await page.goto("/login?callbackUrl=%2Fadmin")
  const since = await requestMagicLink(page, email)
  await expect(
    page.getByRole("heading", { name: "Check your email" })
  ).toBeVisible()
  await page.goto(await readMagicLink(email, since))
  await page.waitForURL(/\/login\/2fa/)
}

/** `pnpm admin:2fa-bootstrap <email>` against the E2E database; returns the code. */
export function bootstrapCode(email: string): string {
  const result = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--env-file-if-exists=.env.local",
      "scripts/admin-2fa-bootstrap.ts",
      email,
    ],
    { cwd: ROOT, env: { ...process.env, ...appEnv() }, encoding: "utf8" }
  )
  const code = /:\s([a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{4})\s*$/m.exec(
    result.stdout
  )?.[1]
  if (!code)
    throw new Error(`No bootstrap code:\n${result.stdout}\n${result.stderr}`)
  return code
}

export type Enrolled = { secret: string; recoveryCodes: string[] }

/**
 * A two-factor account's first sign-in: link → setup → the operator's
 * bootstrap code → the QR's manual key → a TOTP computed here → recovery
 * codes → the requested page.
 */
export async function signInAndEnroll(
  page: Page,
  email: string
): Promise<Enrolled> {
  await signInPending(page, email)
  await expect(page).toHaveURL(/\/login\/2fa\/setup/)
  await page
    .getByRole("textbox", { name: "Setup code" })
    .fill(bootstrapCode(email))
  await page.getByRole("button", { name: "Continue" }).click()
  const key = page.getByLabel("Manual key")
  await expect(key).toBeVisible()
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible()
  const secret = (await key.textContent())!.trim()
  await page
    .getByRole("textbox", { name: "Code from your app" })
    .fill(totp(secret, Date.now()))
  await page.getByRole("button", { name: "Turn on two-factor" }).click()
  const list = page.getByRole("list", { name: "Recovery codes" })
  await expect(list.getByRole("listitem")).toHaveCount(10)
  const recoveryCodes = (
    await list.getByRole("listitem").allTextContents()
  ).map((code) => code.trim())
  await page.getByRole("link", { name: "Continue" }).click()
  await page.waitForURL((url) => !url.pathname.startsWith("/login"))
  return { secret, recoveryCodes }
}
