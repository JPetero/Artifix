import "server-only"

import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

import { Resend } from "resend"

import { BRAND_NAME } from "@/lib/brand"
import { ConfigError, getEnv } from "@/lib/env"
import { supportEmail } from "@/lib/support"

/**
 * Plain-text security notices (decision 13.37: two-factor lockout and
 * recovery events). The same transport as the other emails: Resend, or in
 * development without AUTH_RESEND_KEY the files under .data/dev-mail. No
 * React Email template, so scripts and tests can load it.
 */

export type NoticeMessage = {
  to: string
  subject: string
  text: string
  tag: string
}

export async function sendNoticeEmail(
  message: NoticeMessage
): Promise<{ transport: "dev" | "resend" }> {
  const env = getEnv()
  const text = `${message.text}

${BRAND_NAME} · Help: ${supportEmail()}
`
  const html = `<pre style="font-family:system-ui,sans-serif;white-space:pre-wrap">${text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")}</pre>`
  if (!env.AUTH_RESEND_KEY) {
    if (process.env.NODE_ENV === "production")
      throw new ConfigError(
        "Missing AUTH_RESEND_KEY. Set it in the host's environment (see .env.example)."
      )
    const dir = path.join(
      /* turbopackIgnore: true */ process.cwd(),
      ".data",
      "dev-mail"
    )
    await mkdir(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const safeTo = message.to.replace(/[^a-zA-Z0-9@._+-]/g, "_").slice(0, 120)
    const stem = path.join(dir, `${stamp}-${safeTo}-${message.tag}`)
    await Promise.all([
      writeFile(`${stem}.html`, html, "utf8"),
      writeFile(
        `${stem}.txt`,
        `To: ${message.to}
Subject: ${message.subject}

${text}`,
        "utf8"
      ),
    ])
    return { transport: "dev" }
  }
  const resend = new Resend(env.AUTH_RESEND_KEY)
  const { error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: message.to,
    subject: message.subject,
    html,
    text,
  })
  if (error) throw new Error(`Resend refused the notice email (${error.name}).`)
  return { transport: "resend" }
}
