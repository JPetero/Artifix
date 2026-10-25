import "server-only"

import { createHash, randomInt } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

import { getEnv, isProduction } from "@/lib/env"

/**
 * SMS for admin lockout recovery (decision 13.37). One small interface:
 * a one-time code (start, check) and a plain notice. Adapters:
 *
 * - Twilio: Verify for codes (`POST https://verify.twilio.com/v2/Services/
 *   {ServiceSid}/Verifications` with To and Channel=sms, then
 *   `.../VerificationCheck` with To and Code: status "approved"), and the
 *   Messages API for notices (`POST https://api.twilio.com/2010-04-01/
 *   Accounts/{AccountSid}/Messages.json` with To, MessagingServiceSid,
 *   Body), HTTP basic auth with the account SID and auth token.
 * - A development mock that writes to .data/dev-sms (never in production).
 *
 * Numbers are never logged: `maskPhone` keeps the country code and the
 * last four digits.
 */

export interface SmsProvider {
  readonly id: "twilio" | "mock"
  startVerification(to: string): Promise<void>
  checkVerification(to: string, code: string): Promise<boolean>
  /** False when the provider cannot send notices (no Messaging service). */
  sendNotice(to: string, body: string): Promise<boolean>
}

export class SmsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SmsError"
  }
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "")
  return `${digits.slice(0, 3)}•••••${digits.slice(-4)}`
}

/** The configured recovery numbers (ADMIN_RECOVERY_PHONES). */
export function recoveryPhones(): string[] {
  return getEnv().ADMIN_RECOVERY_PHONES ?? []
}

function twilio(): SmsProvider | null {
  const env = getEnv()
  if (
    !env.TWILIO_ACCOUNT_SID ||
    !env.TWILIO_AUTH_TOKEN ||
    !env.TWILIO_VERIFY_SERVICE_SID
  )
    return null
  const auth = `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`
  const post = async (url: string, form: Record<string, string>) => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: auth,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(10_000),
      redirect: "manual",
    })
    const body = (await response.json().catch(() => ({}))) as {
      status?: string
      code?: number
    }
    return { status: response.status, body }
  }
  const verify = `https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}`
  return {
    id: "twilio",
    async startVerification(to) {
      const { status, body } = await post(`${verify}/Verifications`, {
        To: to,
        Channel: "sms",
      })
      if (status >= 300)
        throw new SmsError(
          `Twilio Verify refused the send (${status}, ${body.code ?? "no code"})`
        )
    },
    async checkVerification(to, code) {
      const { status, body } = await post(`${verify}/VerificationCheck`, {
        To: to,
        Code: code,
      })
      // 404: expired, already approved, or out of attempts (Twilio deletes it).
      if (status === 404) return false
      if (status >= 300)
        throw new SmsError(
          `Twilio Verify check failed (${status}, ${body.code ?? "no code"})`
        )
      return body.status === "approved"
    },
    async sendNotice(to, text) {
      if (!env.TWILIO_MESSAGING_SERVICE_SID) return false
      const { status, body } = await post(
        `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
        {
          To: to,
          MessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID,
          Body: text,
        }
      )
      if (status >= 300)
        throw new SmsError(
          `Twilio refused the notice (${status}, ${body.code ?? "no code"})`
        )
      return true
    },
  }
}

export function devSmsDir(): string {
  return path.join(
    /* turbopackIgnore: true */ process.cwd(),
    ".data",
    "dev-sms"
  )
}

const hashPhone = (phone: string) =>
  createHash("sha256").update(phone).digest("hex").slice(0, 16)

/** Development: codes and notices go to .data/dev-sms, numbers masked. */
export const mockSms: SmsProvider = {
  id: "mock",
  async startVerification(to) {
    const dir = devSmsDir()
    await mkdir(dir, { recursive: true })
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
    const state = await readState()
    state[hashPhone(to)] = {
      code,
      expiresAt: Date.now() + 10 * 60_000,
      attempts: 0,
    }
    await writeFile(path.join(dir, "state.json"), JSON.stringify(state))
    await writeFile(
      path.join(
        dir,
        `${new Date().toISOString().replace(/[:.]/g, "-")}-${to.slice(-4)}-code.txt`
      ),
      `To: ${maskPhone(to)}\nYour Artifix verification code is: ${code}\n`
    )
    console.info(`[dev-sms] code for ${maskPhone(to)} saved to .data/dev-sms`)
  },
  async checkVerification(to, code) {
    const state = await readState()
    const entry = state[hashPhone(to)]
    if (!entry || entry.expiresAt < Date.now() || entry.attempts >= 5)
      return false
    entry.attempts += 1
    const ok = entry.code === code.trim()
    if (ok) delete state[hashPhone(to)]
    await writeFile(path.join(devSmsDir(), "state.json"), JSON.stringify(state))
    return ok
  },
  async sendNotice(to, body) {
    const dir = devSmsDir()
    await mkdir(dir, { recursive: true })
    await writeFile(
      path.join(
        dir,
        `${new Date().toISOString().replace(/[:.]/g, "-")}-${to.slice(-4)}-notice.txt`
      ),
      `To: ${maskPhone(to)}\n${body}\n`
    )
    return true
  },
}

async function readState(): Promise<
  Record<string, { code: string; expiresAt: number; attempts: number }>
> {
  try {
    return JSON.parse(
      await readFile(path.join(devSmsDir(), "state.json"), "utf8")
    )
  } catch {
    return {}
  }
}

/** Twilio when configured; the mock outside production; else null (the option is hidden). */
export function getSmsProvider(): SmsProvider | null {
  const real = twilio()
  if (real) return real
  return isProduction() ? null : mockSms
}

/** SMS recovery is offered only with numbers and a provider. */
export function isSmsRecoveryAvailable(): boolean {
  return recoveryPhones().length > 0 && getSmsProvider() !== null
}
