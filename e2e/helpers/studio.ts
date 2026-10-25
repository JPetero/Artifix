import { createHmac } from "node:crypto"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

import { expect, type APIRequestContext, type Page } from "@playwright/test"

import { E2E } from "../stack/config"
import { ROOT } from "../stack/processes"
import { generationsOf, until, type GenerationDoc } from "./db"

/** Generator, Paddle-event and server-action helpers for the E2E suite. */

export const TERMINAL = ["completed", "failed", "nsfw", "canceled"]

export function generateButton(page: Page) {
  return page.getByRole("button", { name: /^Generate/ })
}

/** Types the prompt and presses Generate once it is enabled. */
export async function promptAndGenerate(
  page: Page,
  prompt: string
): Promise<void> {
  await page.getByRole("textbox", { name: /^Prompt/ }).fill(prompt)
  const button = generateButton(page)
  await expect(button).toBeEnabled()
  await button.click()
}

/** The run with this prompt, once it exists and (by default) is terminal. */
export async function runFor(
  email: string,
  prompt: string,
  { terminal = true, timeoutMs = 60_000 } = {}
): Promise<GenerationDoc> {
  const runs = await until(
    () => generationsOf(email),
    (list) =>
      list.some(
        (run) =>
          run.prompt === prompt && (!terminal || TERMINAL.includes(run.status))
      ),
    { timeoutMs, what: `the run "${prompt}"` }
  )
  return runs.find((run) => run.prompt === prompt)!
}

/** Picks a model in the picker dialog by its label. */
export async function chooseModel(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: /^Change model/ }).click()
  const dialog = page.getByRole("dialog", { name: "Choose a model" })
  await dialog
    .getByRole("button", { name: new RegExp(`^${escapeRegExp(label)}\\b`) })
    .first()
    .click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole("button", { name: `Change model (${label})` })
  ).toBeVisible()
}

/** Chooses `option` in a Base UI select (combobox) by its accessible name. */
export async function selectOption(
  page: Page,
  combobox: string,
  option: string | RegExp
): Promise<void> {
  await page
    .getByRole("combobox", { name: new RegExp(`^${escapeRegExp(combobox)}`) })
    .click()
  await page.getByRole("option", { name: option }).click()
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// Paddle ----------------------------------------------------------------------

/**
 * Posts a Paddle event signed exactly as Paddle signs it
 * (`Paddle-Signature: ts=…;h1=HMAC-SHA256(secret, "ts:payload")`) with the
 * stack's notification secret. Locally only: a deployment's secret is not
 * ours to hold.
 */
export async function sendPaddleEvent(
  request: APIRequestContext,
  event: Record<string, unknown>
) {
  const payload = JSON.stringify(event)
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = createHmac("sha256", E2E.paddleWebhookSecret)
    .update(`${timestamp}:${payload}`)
    .digest("hex")
  return request.post("/api/webhooks/paddle", {
    data: payload,
    headers: {
      "Content-Type": "application/json",
      "Paddle-Signature": `ts=${timestamp};h1=${signature}`,
    },
  })
}

/**
 * A completed small-pack transaction (`transaction.completed`) carrying our
 * custom_data, as Paddle delivers it after checkout. The webhook grants the
 * buyer's plan rate for the pack price, whatever custom_data says.
 */
export function packTransactionEvent(input: {
  userId: string
  amountCents?: number
  discountCents?: number
  affiliateCode?: string
  transactionId?: string
}): Record<string, unknown> {
  const random = () => Math.random().toString(36).slice(2)
  const transactionId = input.transactionId ?? `txn_e2e${random()}`
  const total = input.amountCents ?? 1000
  const discount = input.discountCents ?? 0
  return {
    event_id: `evt_e2e${random()}`,
    event_type: "transaction.completed",
    occurred_at: new Date().toISOString(),
    notification_id: `ntf_e2e${random()}`,
    data: {
      id: transactionId,
      status: "completed",
      origin: "web",
      customer_id: null,
      subscription_id: null,
      currency_code: "USD",
      billing_period: null,
      items: [{ price: { id: E2E.paddlePackSmall }, quantity: 1 }],
      details: {
        totals: {
          subtotal: String(total + discount),
          discount: String(discount),
          tax: "0",
          total: String(total),
          grand_total: String(total),
          currency_code: "USD",
        },
      },
      billed_at: new Date().toISOString(),
      custom_data: {
        kind: "topup",
        userId: input.userId,
        pack: "small",
        ...(input.affiliateCode ? { affiliateCode: input.affiliateCode } : {}),
      },
    },
  }
}

// Server actions ----------------------------------------------------------------

type ActionRef = { id: string; route: string }

let actions: Map<string, ActionRef> | null = null

/** Server action ids from the dev build's manifests (local stack only). */
function actionIndex(): Map<string, ActionRef> {
  if (actions) return actions
  actions = new Map()
  const base = path.join(ROOT, E2E.distDir, "dev", "server", "app")
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name)
      return statSync(full).isDirectory()
        ? walk(full)
        : name === "server-reference-manifest.json"
          ? [full]
          : []
    })
  for (const file of walk(base)) {
    const manifest = JSON.parse(readFileSync(file, "utf8")) as {
      node: Record<
        string,
        { exportedName?: string; workers: Record<string, unknown> }
      >
    }
    for (const [id, entry] of Object.entries(manifest.node ?? {})) {
      const worker = Object.keys(entry.workers)[0]
      if (!entry.exportedName || !worker || actions.has(entry.exportedName))
        continue
      // "app/(app)/assets/page" → "/assets"; dynamic segments are skipped.
      const route = `/${worker
        .replace(/^app\//, "")
        .replace(/\/page$/, "")
        .split("/")
        .filter((part) => !/^\(.*\)$/.test(part))
        .join("/")}`
      if (route.includes("[")) continue
      actions.set(entry.exportedName, { id, route })
    }
  }
  return actions
}

/**
 * Calls a server action the way the browser does (Next-Action header, the
 * arguments as JSON text) with the context's session cookie, and returns
 * the action's answer as text (the RSC payload holding `{"ok":…}`).
 */
export async function callAction(
  request: APIRequestContext,
  name: string,
  args: unknown[]
): Promise<string> {
  const ref = actionIndex().get(name)
  if (!ref) throw new Error(`No server action "${name}" in the dev manifests`)
  const response = await request.post(ref.route, {
    data: JSON.stringify(args),
    headers: {
      "Next-Action": ref.id,
      "Content-Type": "text/plain;charset=UTF-8",
      Accept: "text/x-component",
      Origin: E2E.appUrl,
    },
  })
  return response.text()
}
