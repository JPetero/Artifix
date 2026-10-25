import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

import { expect, test, type Page } from "@playwright/test"

import {
  bootstrapCode,
  signIn,
  signInAndEnroll,
  signInPending,
  uniqueEmail,
} from "./helpers/auth"
import { callAction } from "./helpers/studio"
import { totp } from "../lib/auth/totp"
import { E2E } from "./stack/config"
import { ROOT } from "./stack/processes"

/**
 * Sign-in for the three kinds of account (decision 13.37): a member (link
 * only), an admin and a support account (link + authenticator code, first
 * enrollment with an operator's bootstrap code), the pending state that is
 * signed out everywhere, recovery codes, and the SMS lost-authenticator path
 * with its 24-hour delay and one-link cancel.
 */

function latestFile(dir: string, suffix: string, since = 0): string {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return ""
  }
  const files = names
    .filter((name) => name.endsWith(suffix))
    .map((name) => path.join(dir, name))
    .filter((file) => statSync(file).mtimeMs >= since)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  return files[0] ? readFileSync(files[0], "utf8") : ""
}

async function expectPendingEverywhere(page: Page): Promise<void> {
  // Pages lead back to the code; APIs and server actions see no one.
  for (const target of ["/admin", "/image", "/account"]) {
    await page.goto(target)
    await expect(page).toHaveURL(/\/login\/2fa/)
  }
  const status = await page.request.get(
    "/api/generations/status?ids=00000000-0000-4000-8000-000000000000"
  )
  expect(status.status()).toBe(401)
  const upload = await page.request.post("/api/upload", {
    data: { contentType: "image/png", bytes: 10 },
  })
  expect(upload.status()).toBe(401)
  const submit = await callAction(page.request, "submitGeneration", [
    { model: "z-image-turbo", prompt: { text: "x" }, media: {}, settings: {} },
  ])
  expect(submit).toContain("Sign in")
}

test("@mock a member signs in with the link alone", async ({ page }) => {
  const email = uniqueEmail("member")
  await signIn(page, email, "/image")
  await expect(page).toHaveURL(/\/image/)
  await expect(
    page.getByRole("link", { name: /credits\. Open account/ })
  ).toBeVisible()
})

test("@mock admin: pending until enrolled with the bootstrap code; later sessions need a code; a recovery code works once", async ({
  page,
  browser,
}) => {
  const email = E2E.adminEmails[0]!
  await signInPending(page, email)
  await expect(page).toHaveURL(/\/login\/2fa\/setup/)
  await expectPendingEverywhere(page)

  // Enrollment: no QR without the operator's code; a wrong code is refused.
  await page.goto("/login/2fa/setup")
  await expect(page.getByLabel("Manual key")).toHaveCount(0)
  await page
    .getByRole("textbox", { name: "Setup code" })
    .fill("aaaa-bbbb-cccc-dddd")
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page.getByText("That setup code isn't valid")).toBeVisible()
  await page
    .getByRole("textbox", { name: "Setup code" })
    .fill(bootstrapCode(email))
  await page.getByRole("button", { name: "Continue" }).click()
  const key = page.getByLabel("Manual key")
  await expect(key).toBeVisible()
  const secret = (await key.textContent())!.trim()
  await page
    .getByRole("textbox", { name: "Code from your app" })
    .fill(totp(secret, Date.now()))
  await page.getByRole("button", { name: "Turn on two-factor" }).click()
  const list = page.getByRole("list", { name: "Recovery codes" })
  await expect(list.getByRole("listitem")).toHaveCount(10)
  const recovery = (await list.getByRole("listitem").allTextContents()).map(
    (c) => c.trim()
  )
  await page.getByRole("link", { name: "Continue" }).click()
  await page.waitForURL((url) => !url.pathname.startsWith("/login"))
  await page.goto("/admin")
  await expect(
    page.getByRole("heading", { name: "Admin", level: 1 })
  ).toBeVisible()

  // A second sign-in waits for a code; a recovery code opens it.
  const second = await (await browser.newContext()).newPage()
  await signInPending(second, email)
  await expect(second).toHaveURL(/\/login\/2fa(\?|$)/)
  await expectPendingEverywhere(second)
  await second.goto("/login/2fa?next=%2Fadmin")
  await second
    .getByRole("textbox", { name: "Authentication code" })
    .fill(recovery[0]!)
  await second.getByRole("button", { name: "Verify" }).click()
  await expect(
    second.getByRole("heading", { name: "Admin", level: 1 })
  ).toBeVisible()

  // The same recovery code is spent.
  const third = await (await browser.newContext()).newPage()
  await signInPending(third, email)
  await third
    .getByRole("textbox", { name: "Authentication code" })
    .fill(recovery[0]!)
  await third.getByRole("button", { name: "Verify" }).click()
  await expect(third.getByText("That code didn't work.")).toBeVisible()
  // The owner got a copy of the events.
  const mail = path.join(ROOT, ".data", "dev-mail")
  expect(
    latestFile(mail, `${E2E.ownerEmail}-security-recovery_code_used.txt`)
  ).toContain(email)
})

test("@mock support: two-factor too, then only users, generations, moderation and security", async ({
  page,
}) => {
  await signInAndEnroll(page, E2E.supportEmail)
  await page.goto("/admin")
  await expect(page).toHaveURL(/\/admin\/users/)
  const nav = page.getByRole("navigation", { name: "Admin sections" })
  await expect(nav.getByRole("link")).toHaveText([
    "Users",
    "Generations",
    "Moderation",
    "Security",
  ])
  for (const forbidden of [
    "/admin/revenue",
    "/admin/payouts",
    "/admin/models",
    "/admin/affiliates",
    "/admin/presets",
  ]) {
    const response = await page.goto(forbidden)
    expect(response?.status(), forbidden).toBe(404)
  }
})

test("@mock lost authenticator: link + SMS code schedule a reset 24 h out; the notice's link cancels it", async ({
  page,
  browser,
}) => {
  const email = E2E.adminEmails[1]!
  await signInAndEnroll(page, email)
  const other = await (await browser.newContext()).newPage()
  await signInPending(other, email)
  await other.getByRole("link", { name: "Lost your authenticator?" }).click()
  await other.getByRole("radio", { name: "+15•••••1111" }).check()
  const sentAt = Date.now() - 1000
  await other.getByRole("button", { name: "Send code" }).click()
  const smsDir = path.join(ROOT, ".data", "dev-sms")
  await expect
    .poll(
      () =>
        /code is: (\d{6})/.exec(
          latestFile(smsDir, "-1111-code.txt", sentAt)
        )?.[1] ?? null
    )
    .not.toBeNull()
  const code = /code is: (\d{6})/.exec(
    latestFile(smsDir, "-1111-code.txt", sentAt)
  )![1]!
  await other.getByRole("textbox", { name: "SMS code" }).fill(code)
  await other.getByRole("button", { name: "Schedule the reset" }).click()
  await expect(other.getByText("The reset is scheduled")).toBeVisible()
  // SMS signs no one in.
  await other.goto("/admin")
  await expect(other).toHaveURL(/\/login\/2fa/)
  // Both numbers and the owner were told; the link cancels it.
  const mail = path.join(ROOT, ".data", "dev-mail")
  const notice = latestFile(mail, `${E2E.ownerEmail}-2fa-reset-pending.txt`)
  expect(latestFile(smsDir, "-2222-notice.txt")).toContain("+15•••••2222")
  const link = /(http:\/\/\S+\/login\/2fa\/recovery\/cancel\?token=\S+)/.exec(
    notice
  )![1]!
  const visitor = await (await browser.newContext()).newPage()
  await visitor.goto(link)
  await visitor.getByRole("button", { name: "Cancel the reset" }).click()
  await expect(visitor.getByText("The reset was canceled")).toBeVisible()
})
