/**
 * A small, optional blocklist of well-known disposable (throwaway) email
 * domains, refused at magic-link request time (brief §5 abuse controls). It is
 * deliberately short: it stops the most common free-credit farming without a
 * dependency or a network lookup. Subdomains of a listed domain are refused
 * too. Extend or empty the list here; nothing else reads it.
 */
export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "20minutemail.com",
  "33mail.com",
  "dispostable.com",
  "discard.email",
  "dropmail.me",
  "emailondeck.com",
  "fakeinbox.com",
  "fakemail.net",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "harakirimail.com",
  "inboxbear.com",
  "incognitomail.org",
  "jetable.org",
  "mail-temp.com",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailnesia.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mytemp.email",
  "sharklasers.com",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempail.com",
  "tempmail.com",
  "tempmail.net",
  "tempmailo.com",
  "tempr.email",
  "throwawaymail.com",
  "trashmail.com",
  "trashmail.de",
  "trashmail.net",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
])

/** True when the address's domain (or a parent domain) is on the blocklist. */
export function isDisposableEmail(email: string): boolean {
  const at = email.lastIndexOf("@")
  if (at < 0) return false
  const labels = email
    .slice(at + 1)
    .toLowerCase()
    .replace(/\.+$/, "")
    .split(".")
  for (let start = 0; start < labels.length - 1; start++) {
    if (DISPOSABLE_EMAIL_DOMAINS.has(labels.slice(start).join("."))) return true
  }
  return false
}
