import { expect, test } from "@playwright/test"

import { signIn, signInAndEnroll, uniqueEmail } from "./helpers/auth"
import {
  credits,
  db,
  ledgerOf,
  setCredits,
  until,
  userByEmail,
} from "./helpers/db"
import {
  generateButton,
  packCheckoutEvent,
  promptAndGenerate,
  runFor,
  selectOption,
  sendStripeEvent,
} from "./helpers/studio"
import { E2E } from "./stack/config"

/**
 * Owner features end to end (decisions 13.28–13.36): an admin generates
 * free (after two-factor), an affiliate code's commission (and no
 * self-referral), the mature gate, ElevenLabs speech on /audio, one studio
 * run, and GPT Image 2.5's reserve settled on the reported usage.
 */

test("@mock an admin (two-factor verified) generates free; the list price is recorded", async ({
  page,
}) => {
  const email = E2E.adminEmails[2]!
  await signInAndEnroll(page, email)
  await page.goto("/image")
  await page
    .getByRole("textbox", { name: /^Prompt/ })
    .fill("An admin's test shot")
  await expect(generateButton(page)).toHaveAccessibleName(/Free \(admin\)/)
  await generateButton(page).click()
  const run = await runFor(email, "An admin's test shot")
  expect(run.status).toBe("completed")
  expect([run.cost, run.chargeWaived]).toEqual([0, "admin"])
  expect(run.listCost).toBeGreaterThan(0)
  expect(
    (await ledgerOf(email)).filter((e) => e.reason === "generation_debit")
  ).toEqual([])
})

test("@mock an affiliate code: the admin creates it, a buyer's discounted pack earns 10% of the net, never a self-referral", async ({
  page,
  browser,
  request,
}) => {
  const affiliate = uniqueEmail("affiliate")
  const buyer = uniqueEmail("buyer")
  const affiliatePage = await (await browser.newContext()).newPage()
  await signIn(affiliatePage, affiliate, "/account")
  await signIn(await (await browser.newContext()).newPage(), buyer, "/account")

  await signInAndEnroll(page, E2E.adminEmails[3]!)
  await page.goto("/admin/affiliates")
  const code = `E2E-${Date.now().toString(36).toUpperCase()}`
  await page.getByRole("textbox", { name: "Code" }).fill(code)
  await page
    .getByRole("textbox", { name: "Affiliate's account email" })
    .fill(affiliate)
  await page.getByRole("button", { name: "Create code" }).click()
  await expect(page.getByRole("region", { name: "Codes" })).toContainText(code)

  // The buyer's first pack, paid with the code (10% off a $10 pack).
  const buyerId = (await userByEmail(buyer))!._id.toHexString()
  const affiliateId = (await userByEmail(affiliate))!._id.toHexString()
  const paid = await sendStripeEvent(
    request,
    packCheckoutEvent({
      userId: buyerId,
      credits: 1000,
      amountCents: 900,
      discountCents: 100,
      affiliateCode: code,
    })
  )
  expect(paid.status()).toBe(200)
  expect(await credits(buyer)).toBe(E2E.signupBonus + 1000)
  const database = await db()
  await expect
    .poll(() =>
      database
        .collection("affiliate_referrals")
        .findOne({ customerUserId: buyerId })
    )
    .toMatchObject({ affiliateUserId: affiliateId })
  const earnings = await database
    .collection("affiliate_earnings")
    .find({ affiliateUserId: affiliateId })
    .toArray()
  expect(earnings.map((e) => [e.amountCents, e.status])).toEqual([
    [90, "pending"],
  ])
  await affiliatePage.goto("/account/affiliate")
  await expect(affiliatePage.getByText("$0.90").first()).toBeVisible()

  // The affiliate's own code earns nothing.
  await sendStripeEvent(
    request,
    packCheckoutEvent({
      userId: affiliateId,
      credits: 1000,
      amountCents: 900,
      discountCents: 100,
      affiliateCode: code,
    })
  )
  expect(
    await database
      .collection("affiliate_referrals")
      .countDocuments({ customerUserId: affiliateId })
  ).toBe(0)
  expect(
    await database
      .collection("affiliate_earnings")
      .countDocuments({ affiliateUserId: affiliateId })
  ).toBe(1)
})

test("@mock the mature gate: hidden until an admin grants it, then the switch shows Relaxed moderation", async ({
  page,
  browser,
}) => {
  const email = uniqueEmail("mature")
  const userPage = await (await browser.newContext()).newPage()
  await signIn(userPage, email, "/image?model=marketing-studio-image")
  await userPage.getByRole("button", { name: /^Settings/ }).click()
  const settings = userPage.getByRole("dialog", { name: /settings$/ })
  await expect(settings).toBeVisible()
  await expect(
    settings.getByRole("switch", { name: "Mature content" })
  ).toHaveCount(0)
  await expect(
    settings.getByRole("combobox", { name: "Moderation" })
  ).toHaveCount(0)

  await signInAndEnroll(page, E2E.adminEmails[4]!)
  const userId = (await userByEmail(email))!._id.toHexString()
  await page.goto(`/admin/users/${userId}`)
  await page.getByRole("button", { name: "Grant" }).click()
  await page.getByRole("button", { name: "Confirm" }).click()
  await expect(
    page.getByRole("region", { name: "Mature content" })
  ).toContainText("Granted")

  await userPage.reload()
  await userPage.getByRole("button", { name: /^Settings/ }).click()
  const matureSwitch = settings.getByRole("switch", { name: "Mature content" })
  await matureSwitch.click()
  await expect(matureSwitch).toBeChecked()
  await expect(
    settings.getByRole("combobox", { name: "Moderation" })
  ).toBeVisible()
  await settings.getByRole("combobox", { name: "Moderation" }).click()
  await expect(userPage.getByRole("option", { name: "Relaxed" })).toBeVisible()
})

test("@mock ElevenLabs speech on /audio through the provider mock", async ({
  page,
}) => {
  const email = uniqueEmail("audio")
  await signIn(page, email, "/audio")
  await setCredits(email, 500)
  await page.reload()
  const text = "Hello from the end to end test."
  // Speech needs a voice (a lookup list from the provider).
  const voice = page.getByRole("combobox", { name: /^Voice/ })
  if (!(await voice.isVisible()))
    await page.getByRole("button", { name: /^Settings/ }).click()
  await selectOption(page, "Voice", /Aria/)
  await page.keyboard.press("Escape")
  await promptAndGenerate(page, text)
  const run = await runFor(email, text)
  expect(run.status).toBe("completed")
  expect(run.modelId).toBe("elevenlabs-tts")
  expect(run.outputs[0]?.kind).toBe("audio")
  await expect(page.locator("audio").first()).toBeAttached()
})

test("@mock one studio run: Photo Roll quick drafts", async ({ page }) => {
  const email = uniqueEmail("studio")
  await signIn(page, email, "/studios/photo-roll")
  await setCredits(email, 500)
  await page.reload()
  await page.getByRole("radio", { name: /^Quick drafts/ }).check()
  await page
    .getByRole("textbox", { name: "Subject" })
    .fill("A young chef with a red bandana")
  await page
    .getByRole("textbox", { name: "Scenes 1" })
    .fill("tasting soup in a busy kitchen")
  await page.getByRole("button", { name: "Develop roll" }).click()
  await expect
    .poll(
      async () => {
        const user = await userByEmail(email)
        return (await db()).collection("generations").countDocuments({
          userId: user!._id.toHexString(),
          status: "completed",
        })
      },
      { timeout: 60_000 }
    )
    .toBeGreaterThanOrEqual(1)
  await expect(
    page.getByRole("region", { name: "Your results" }).getByRole("img").first()
  ).toBeVisible()
})

test("@mock GPT Image 2.5: “up to N” is reserved, the unused part comes back once the usage arrives", async ({
  page,
}) => {
  const email = uniqueEmail("gpt25")
  await signIn(page, email, "/image?model=gpt-image-2.5")
  await setCredits(email, 500)
  await page.reload()
  await selectOption(page, "Quality", /^High$/)
  await page
    .getByRole("textbox", { name: /^Prompt/ })
    .fill("A neon sign that says OPEN LATE")
  await expect(generateButton(page)).toHaveAccessibleName(/up to \d+/)
  const shown = Number(
    /up to (\d+)/.exec((await generateButton(page).textContent())!)![1]
  )
  await generateButton(page).click()
  // The settle follows the completion in its own transaction.
  const run = await until(
    () => runFor(email, "A neon sign that says OPEN LATE"),
    (doc) => Boolean((doc as unknown as { settledAt?: Date }).settledAt),
    { what: "the settled run" }
  )
  expect(run.status).toBe("completed")
  const doc = run as unknown as {
    reservedCredits: number
    actualCredits: number
    settledAt: Date
    cost: number
  }
  expect(doc.reservedCredits).toBe(shown)
  expect(doc.settledAt).toBeTruthy()
  expect(doc.actualCredits).toBeLessThan(shown)
  expect(doc.cost).toBe(doc.actualCredits)
  const settle = (await ledgerOf(email)).filter(
    (e) => e.reason === "generation_settle"
  )
  expect(settle.reduce((sum, e) => sum + e.delta, 0)).toBe(
    shown - doc.actualCredits
  )
  expect(await credits(email)).toBe(500 - doc.actualCredits)
  await page.goto("/account/billing")
  await expect(page.getByText(/Unused credits returned/)).toBeVisible()
})
