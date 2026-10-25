import "server-only"

import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

import { render } from "@react-email/render"
import { createElement } from "react"
import { Resend } from "resend"

import { CreditsAddedEmail } from "@/emails/credits-added"
import { MagicLinkEmail } from "@/emails/magic-link"
import { magicLinkLifetimeLabel } from "@/lib/auth/constants"
import { BRAND_NAME } from "@/lib/brand"
import { ConfigError, getEnv } from "@/lib/env"
import { supportEmail } from "@/lib/support"

/**
 * Transactional email. Production sends through the Resend SDK with
 * AUTH_RESEND_KEY from EMAIL_FROM. Development without a key uses the dev
 * transport: the link is printed once to the server console and the rendered
 * email is saved under `.data/dev-mail/` (gitignored). The production path
 * never logs a link (decision 8.4).
 */

export type MagicLinkMessage = {
  to: string
  /** The Auth.js callback URL. Secret: it signs the recipient in. */
  url: string
  /** The site host shown in the email, e.g. "artifixstudio.com". */
  host: string
  /** When the token expires (Auth.js's `expires`). */
  expires: Date
}

export type RenderedEmail = {
  subject: string
  html: string
  text: string
}

export type DeliveryResult =
  | { transport: "resend"; id: string | null }
  | { transport: "dev"; files: { html: string; text: string } }

/** Delivery failed. The message never contains the link or the API key. */
export class EmailDeliveryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "EmailDeliveryError"
  }
}

/** The subject, HTML and plain-text bodies of the magic-link email. */
export async function renderMagicLinkEmail(
  message: Pick<MagicLinkMessage, "url" | "host" | "expires">,
  now: Date = new Date()
): Promise<RenderedEmail> {
  const seconds = Math.max(
    60,
    Math.round((message.expires.getTime() - now.getTime()) / 1000)
  )
  const element = createElement(MagicLinkEmail, {
    brandName: BRAND_NAME,
    supportEmail: supportEmail(),
    url: message.url,
    host: message.host,
    expiresIn: magicLinkLifetimeLabel(seconds),
  })
  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ])
  return { subject: `Sign in to ${BRAND_NAME}`, html, text }
}

/** The dev transport's output folder. */
export function devMailDir(): string {
  return path.join(
    /* turbopackIgnore: true */ process.cwd(),
    ".data",
    "dev-mail"
  )
}

/** True when this process sends through the dev transport. */
export function usesDevMailTransport(): boolean {
  return !getEnv().AUTH_RESEND_KEY && process.env.NODE_ENV !== "production"
}

function fileStem(to: string, now: Date): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-")
  const safeTo = to.replace(/[^a-zA-Z0-9@._+-]/g, "_").slice(0, 120)
  return `${stamp}-${safeTo}`
}

async function deliverDev(
  message: MagicLinkMessage,
  email: RenderedEmail
): Promise<DeliveryResult> {
  const dir = devMailDir()
  await mkdir(dir, { recursive: true })
  const stem = fileStem(message.to, new Date())
  const files = {
    html: path.join(dir, `${stem}.html`),
    text: path.join(dir, `${stem}.txt`),
  }
  await Promise.all([
    writeFile(files.html, email.html, "utf8"),
    writeFile(
      files.text,
      `To: ${message.to}\nSubject: ${email.subject}\n\n${email.text}\n`,
      "utf8"
    ),
  ])
  console.info(
    `[dev-mail] Magic link for ${message.to}: ${message.url}\n[dev-mail] Saved to ${files.html}`
  )
  return { transport: "dev", files }
}

/**
 * Renders and sends the magic-link email. In production a missing
 * AUTH_RESEND_KEY is a ConfigError (boot validation already requires it).
 */
export async function sendMagicLink(
  message: MagicLinkMessage
): Promise<DeliveryResult> {
  const email = await renderMagicLinkEmail(message)
  const env = getEnv()
  if (!env.AUTH_RESEND_KEY) {
    if (process.env.NODE_ENV === "production")
      throw new ConfigError(
        "Missing AUTH_RESEND_KEY. Set it in the host's environment (see .env.example)."
      )
    return deliverDev(message, email)
  }

  const resend = new Resend(env.AUTH_RESEND_KEY)
  const { data, error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: message.to,
    subject: email.subject,
    html: email.html,
    text: email.text,
    // Mail clients must not thread or cache sign-in links together.
    headers: { "X-Entity-Ref-ID": crypto.randomUUID() },
  })
  if (error) {
    // Resend's error names say what is wrong (validation_error, ...); the
    // message can echo the payload, so only the name is kept.
    throw new EmailDeliveryError(
      `Resend refused the sign-in email (${error.name}).`
    )
  }
  return { transport: "resend", id: data?.id ?? null }
}

// Receipts (brief §8) ---------------------------------------------------------

export type CreditsAddedMessage = {
  to: string
  packName: string
  credits: number
  /** Total balance after the grant. */
  balance: number
  /** Absolute URL of /account. */
  accountUrl: string
}

/** The "Credits added" receipt: subject, HTML and plain text. */
export async function renderCreditsAddedEmail(
  message: Omit<CreditsAddedMessage, "to">
): Promise<RenderedEmail> {
  const element = createElement(CreditsAddedEmail, {
    brandName: BRAND_NAME,
    supportEmail: supportEmail(),
    ...message,
  })
  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ])
  const credits = new Intl.NumberFormat("en-US").format(message.credits)
  return { subject: `${credits} credits added to ${BRAND_NAME}`, html, text }
}

/**
 * Sends the top-up receipt after the credits are granted. Development
 * without AUTH_RESEND_KEY writes it to .data/dev-mail instead.
 */
export async function sendCreditsAddedEmail(
  message: CreditsAddedMessage
): Promise<DeliveryResult> {
  const email = await renderCreditsAddedEmail(message)
  const env = getEnv()
  if (!env.AUTH_RESEND_KEY) {
    if (process.env.NODE_ENV === "production")
      throw new ConfigError(
        "Missing AUTH_RESEND_KEY. Set it in the host's environment (see .env.example)."
      )
    const dir = devMailDir()
    await mkdir(dir, { recursive: true })
    const stem = `${fileStem(message.to, new Date())}-credits-added`
    const files = {
      html: path.join(dir, `${stem}.html`),
      text: path.join(dir, `${stem}.txt`),
    }
    await Promise.all([
      writeFile(files.html, email.html, "utf8"),
      writeFile(
        files.text,
        `To: ${message.to}
Subject: ${email.subject}

${email.text}
`,
        "utf8"
      ),
    ])
    console.info(`[dev-mail] Credits added receipt saved to ${files.html}`)
    return { transport: "dev", files }
  }
  const resend = new Resend(env.AUTH_RESEND_KEY)
  const { data, error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: message.to,
    subject: email.subject,
    html: email.html,
    text: email.text,
  })
  if (error)
    throw new EmailDeliveryError(
      `Resend refused the receipt email (${error.name}).`
    )
  return { transport: "resend", id: data?.id ?? null }
}
