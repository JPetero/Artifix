import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"

/**
 * TOTP (RFC 6238 over RFC 4226 HOTP) for admin sign-in (decision 13.37):
 * HMAC-SHA-1, 6 digits, 30-second steps, the parameters Google
 * Authenticator and every common authenticator app use. Pure, no I/O.
 */

export const TOTP_DIGITS = 6
export const TOTP_STEP_SECONDS = 30
/** Accepted clock drift, in steps either side of now. */
export const TOTP_DRIFT_STEPS = 1

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ""
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "")
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const char of clean) {
    const index = BASE32.indexOf(char)
    if (index < 0) throw new Error("not base32")
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** A new 160-bit secret (RFC 4226 recommends at least 128), base32. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

/** RFC 4226 HOTP: dynamic truncation of HMAC-SHA-1(secret, counter). */
export function hotp(
  secret: Uint8Array,
  counter: number,
  digits: number = TOTP_DIGITS
): string {
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const mac = createHmac("sha1", secret).update(message).digest()
  const offset = mac[mac.length - 1]! & 0x0f
  const binary =
    ((mac[offset]! & 0x7f) << 24) |
    (mac[offset + 1]! << 16) |
    (mac[offset + 2]! << 8) |
    mac[offset + 3]!
  return String(binary % 10 ** digits).padStart(digits, "0")
}

/** The step for a Unix time in milliseconds. */
export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS)
}

/** The code for `nowMs` (base32 secret). */
export function totp(
  secretBase32: string,
  nowMs: number,
  digits: number = TOTP_DIGITS
): string {
  return hotp(base32Decode(secretBase32), totpStep(nowMs), digits)
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * The step a 6-digit `code` matches within ±TOTP_DRIFT_STEPS of now, or
 * null. Callers reject a step at or below the last one accepted (replay).
 */
export function matchTotp(
  secretBase32: string,
  code: string,
  nowMs: number
): number | null {
  const clean = code.replace(/\s/g, "")
  if (!/^\d{6}$/.test(clean)) return null
  const secret = base32Decode(secretBase32)
  const now = totpStep(nowMs)
  let found: number | null = null
  // Every candidate is computed, so timing does not reveal which matched.
  for (
    let step = now - TOTP_DRIFT_STEPS;
    step <= now + TOTP_DRIFT_STEPS;
    step++
  )
    if (same(hotp(secret, step), clean) && found === null) found = step
  return found
}

/** otpauth:// URI for authenticator apps (Key Uri Format). */
export function otpauthUri(
  secretBase32: string,
  account: string,
  issuer = "Artifix"
): string {
  const label = encodeURIComponent(`${issuer}:${account}`)
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

/** Ten one-time recovery codes, "xxxxx-xxxxx" in base32 (50 bits each). */
export function generateRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const code = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase()
    return `${code.slice(0, 5)}-${code.slice(5)}`
  })
}

/** One-time codes (recovery, bootstrap) are stored as SHA-256 hashes only. */
export function hashCode(code: string): string {
  return createHash("sha256")
    .update(code.trim().toLowerCase().replace(/\s/g, ""))
    .digest("hex")
}
