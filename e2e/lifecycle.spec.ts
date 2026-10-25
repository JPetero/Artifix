import { expect, test } from "@playwright/test"

import { signIn, uniqueEmail } from "./helpers/auth"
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
  sendStripeEvent,
} from "./helpers/studio"
import { E2E } from "./stack/config"

/**
 * Brief §12 scenarios 2–5: not enough credits → the upgrade modal, a pack
 * bought by a signed Stripe event → Generate works; nsfw, failed and a
 * cancel on a queued run each leave a tile and refund exactly once (with a
 * duplicate webhook); a run without a webhook finished by the reconciler;
 * two tabs with credits for one run.
 */

async function plusPlan(email: string): Promise<void> {
  // Plus runs several at once, so caps never decide these scenarios.
  await (
    await db()
  )
    .collection("users")
    .updateOne({ email }, { $set: { plan: "plus" } })
}

const refundsFor = async (email: string, generationId: string) =>
  (await ledgerOf(email)).filter(
    (entry) =>
      entry.refId.startsWith(generationId) &&
      (entry.reason === "generation_refund" ||
        entry.reason === "generation_debit")
  )

test("@mock not enough credits opens the upgrade modal; a pack bought by a signed Stripe event makes Generate work", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("topup")
  await signIn(page, email, "/image")
  await setCredits(email, 0)
  await page.reload()
  const prompt = "A paper crane on a desk"
  await promptAndGenerate(page, prompt)
  const modal = page.getByRole("dialog", { name: "Get more credits" })
  await expect(modal).toBeVisible()
  await expect(modal).toContainText("Your balance: 0 credits")
  expect((await userByEmail(email))?.credits?.topup).toBe(0)

  // The pack, as Stripe delivers it after checkout; a redelivery is a no-op.
  const user = await userByEmail(email)
  const event = packCheckoutEvent({
    userId: user!._id.toHexString(),
    credits: 1000,
  })
  const first = await sendStripeEvent(request, event)
  expect(first.status()).toBe(200)
  expect(await credits(email)).toBe(1000)
  const again = await sendStripeEvent(request, event)
  expect(await again.json()).toMatchObject({ duplicate: true })
  expect(await credits(email)).toBe(1000)
  const unsigned = await request.post("/api/webhooks/stripe", {
    data: JSON.stringify(event),
    headers: { "Stripe-Signature": "t=1,v1=00" },
  })
  expect(unsigned.status()).toBe(400)

  await modal.getByRole("button", { name: "Close" }).click()
  await generateButton(page).click()
  await expect(page.getByRole("img", { name: prompt })).toBeVisible()
  const run = await runFor(email, prompt)
  expect(run.status).toBe("completed")
  expect(await credits(email)).toBe(1000 - run.cost!)
})

test("@mock nsfw, failed and a canceled queued run each leave a tile and refund exactly once", async ({
  page,
}) => {
  const email = uniqueEmail("refunds")
  await signIn(page, email, "/image")
  await setCredits(email, 500)
  await plusPlan(email)
  await page.reload()

  const blocked = "[mock:nsfw] [mock:dup-webhook] a beach at night"
  await promptAndGenerate(page, blocked)
  const nsfw = await runFor(email, blocked)
  expect(nsfw.status).toBe("nsfw")
  await expect(
    page.getByText("Blocked by content filter. Credits refunded.")
  ).toBeVisible()

  const broken = "[mock:fail] [mock:dup-webhook] a mountain road"
  await promptAndGenerate(page, broken)
  const failed = await runFor(email, broken)
  expect(failed.status).toBe("failed")
  await expect(page.getByText(/Credits refunded\./).nth(1)).toBeVisible()

  const slow = "[mock:slow] a slow sunrise"
  await promptAndGenerate(page, slow)
  await until(
    async () => (await runFor(email, slow, { terminal: false })).status,
    (status) => status === "queued",
    { what: "the slow run to be queued" }
  )
  await page.getByRole("button", { name: "Cancel" }).click()
  const canceled = await runFor(email, slow)
  expect(canceled.status).toBe("canceled")
  await expect(page.getByText(/^Canceled/).first()).toBeVisible()

  // Each run: one debit, one refund, even though two webhooks arrived.
  for (const run of [nsfw, failed, canceled]) {
    const entries = await refundsFor(email, run._id)
    expect(entries.map((e) => e.reason).sort(), run.prompt).toEqual([
      "generation_debit",
      "generation_refund",
    ])
  }
  expect(await credits(email)).toBe(500)
  // The duplicate deliveries were recorded once each.
  const events = await (
    await db()
  )
    .collection("hf_webhook_events")
    .countDocuments({
      requestId: {
        $in: [nsfw, failed].map(
          (r) => (r as unknown as { hfRequestId: string }).hfRequestId
        ),
      },
    })
  expect(events).toBe(2)
})

test("@mock no webhook: the reconciler (the cron route) completes the run", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("reconcile")
  await signIn(page, email, "/image")
  await setCredits(email, 100)
  await page.reload()
  const prompt = "[mock:no-webhook] a quiet lake"
  await promptAndGenerate(page, prompt)
  const run = await until(
    () => runFor(email, prompt, { terminal: false }),
    (doc) => Boolean((doc as unknown as { hfRequestId?: string }).hfRequestId),
    { what: "the accepted run" }
  )
  expect(run.status).not.toBe("completed")
  // As if minutes passed with no news: the cron's stale step picks it up.
  await (
    await db()
  )
    .collection("generations")
    .updateOne(
      { _id: run._id as never },
      { $set: { updatedAt: new Date(Date.now() - 10 * 60_000) } }
    )
  const unauthorized = await request.get("/api/cron/reconcile")
  expect(unauthorized.status()).toBe(401)
  const tick = await request.get("/api/cron/reconcile", {
    headers: { Authorization: `Bearer ${E2E.cronSecret}` },
  })
  expect(tick.status()).toBe(200)
  const done = await runFor(email, prompt)
  expect(done.status).toBe("completed")
  await expect(page.getByRole("img", { name: prompt })).toBeVisible()
})

test("@mock two tabs submit at once with credits for one run: exactly one succeeds", async ({
  page,
  context,
}) => {
  const email = uniqueEmail("tabs")
  await signIn(page, email, "/image")
  await plusPlan(email)
  const second = await context.newPage()
  await second.goto("/image")
  await page.reload()
  for (const [tab, prompt] of [
    [page, "Tab one: a red kite"],
    [second, "Tab two: a blue kite"],
  ] as const)
    await tab.getByRole("textbox", { name: /^Prompt/ }).fill(prompt)
  const priceNow = async () =>
    Number((await generateButton(page).textContent())!.replace(/\D/g, ""))
  await expect.poll(priceNow).toBeGreaterThan(0)
  const cost = await priceNow()
  await setCredits(email, cost)
  await Promise.all([
    generateButton(page).click(),
    generateButton(second).click(),
  ])
  const runs = await until(
    async () =>
      await (
        await db()
      )
        .collection("generations")
        .find({ userId: (await userByEmail(email))!._id.toHexString() })
        .toArray(),
    (list) => list.length >= 1,
    { what: "one run" }
  )
  // Give the loser time to be refused, then count again.
  await expect
    .poll(async () => {
      const visible = await Promise.all(
        [page, second].map((tab) =>
          tab.getByRole("dialog", { name: "Get more credits" }).isVisible()
        )
      )
      return visible.filter(Boolean).length
    })
    .toBe(1)
  const all = await (
    await db()
  )
    .collection("generations")
    .countDocuments({ userId: (await userByEmail(email))!._id.toHexString() })
  expect(all).toBe(1)
  expect(runs.length).toBe(1)
  expect(await credits(email)).toBe(0)
})
