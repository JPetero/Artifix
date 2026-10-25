import assert from "node:assert/strict"
import { test } from "node:test"

// Cookie consent (brief §9, decision 6.13): the `artifix_consent` cookie
// format, parsing, the Set-Cookie string and the hasConsent gate.
const consent = await import("../lib/site/consent.ts")

test("serialize and parse round-trip every choice", () => {
  for (const analytics of [true, false])
    for (const marketing of [true, false]) {
      const choice = { analytics, marketing, decidedAt: 1_767_225_600 }
      const value = consent.serializeConsent(choice)
      assert.match(value, /^v1\.a[01]\.m[01]\.\d+$/)
      assert.deepEqual(consent.parseConsent(value), choice)
    }
  assert.equal(consent.serializeConsent({ analytics: true, marketing: false, decidedAt: 12.9 }), "v1.a1.m0.12")
})

test("missing, malformed and other-version values count as no choice", () => {
  for (const value of [undefined, null, "", "yes", "v1.a1.m0", "v1.a2.m0.1", "v2.a1.m1.100", "v1.a1.m0.x", "%E0%A4%A", "v1.a1.m0.1;x"])
    assert.equal(consent.parseConsent(value), null, String(value))
  assert.deepEqual(consent.parseConsent(encodeURIComponent("v1.a0.m1.5")), { analytics: false, marketing: true, decidedAt: 5 })
})

test("the cookie is read from a Cookie header among others", () => {
  const header = "a=1; artifix_consent=v1.a1.m1.10; authjs.session-token=xyz"
  assert.equal(consent.readConsentCookie(header), "v1.a1.m1.10")
  assert.equal(consent.readConsentCookie("artifix_consent_old=v1.a1.m1.10"), null)
  assert.equal(consent.readConsentCookie(""), null)
  assert.equal(consent.readConsentCookie(undefined), null)
})

test("the stored cookie is first-party, 12 months, SameSite=Lax, Secure on https", () => {
  const choice = consent.makeConsentChoice({ analytics: false, marketing: false }, 1_000_000)
  assert.deepEqual(choice, { analytics: false, marketing: false, decidedAt: 1000 })
  const plain = consent.consentCookieString(choice)
  assert.equal(plain, "artifix_consent=v1.a0.m0.1000; Path=/; Max-Age=31536000; SameSite=Lax")
  assert.ok(consent.consentCookieString(choice, { secure: true }).endsWith("; Secure"))
  assert.equal(consent.CONSENT_MAX_AGE, 365 * 24 * 60 * 60)
  assert.doesNotMatch(plain, /Domain=/)
})

test("hasConsent: necessary always, optional only when chosen", () => {
  assert.equal(consent.hasConsent("necessary", ""), true)
  assert.equal(consent.hasConsent("analytics", ""), false)
  assert.equal(consent.hasConsent("marketing", ""), false)
  const accepted = `artifix_consent=${consent.serializeConsent({ ...consent.ACCEPT_ALL, decidedAt: 1 })}`
  assert.equal(consent.hasConsent("analytics", accepted), true)
  assert.equal(consent.hasConsent("marketing", accepted), true)
  const rejected = `artifix_consent=${consent.serializeConsent({ ...consent.REJECT_NON_ESSENTIAL, decidedAt: 1 })}`
  assert.equal(consent.hasConsent("analytics", rejected), false)
  assert.equal(consent.hasConsent("necessary", rejected), true)
  const analyticsOnly = "artifix_consent=v1.a1.m0.1"
  assert.equal(consent.hasConsent("analytics", analyticsOnly), true)
  assert.equal(consent.hasConsent("marketing", analyticsOnly), false)
  // Outside a browser the default source is empty: nothing optional is allowed.
  assert.equal(consent.hasConsent("analytics"), false)
})

test("the preferences dialog lists Necessary (locked) and the two optional categories", () => {
  assert.deepEqual(
    consent.CONSENT_CATEGORY_INFO.map((c) => [c.id, c.locked === true]),
    [
      ["necessary", true],
      ["analytics", false],
      ["marketing", false],
    ]
  )
})
