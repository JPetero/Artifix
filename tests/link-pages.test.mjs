import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.64: the pure link page rules (slugs, https-only buttons, the
// domain a button shows, field lengths, at most 8 buttons).

registerTsResolver()
const v = await import("../lib/link-pages/validate.ts")
const { linkPageSchema } = await import("../lib/db/schemas.ts")

function page(overrides = {}) {
  return {
    slug: "maya",
    displayName: "Maya",
    bio: "Hi, I'm Maya.",
    avatarUrl: null,
    buttons: [{ label: "Chat me", url: "https://www.fanvue.com/maya" }],
    adult: true,
    aiCharacter: true,
    ...overrides,
  }
}

test("slugs: 3–30 characters of a-z, 0-9 and inner hyphens", () => {
  for (const slug of ["abc", "maya", "maya-rose", "m4ya", "a".repeat(30), "a-b-c"])
    assert.equal(v.slugError(slug), null, slug)
  for (const slug of ["ab", "a".repeat(31), "Maya", "maya_rose", "maya rose", "-maya", "maya-", "mäya", "maya.rose", "maya/x", ""])
    assert.notEqual(v.slugError(slug), null, slug)
  assert.equal(v.normalizeSlug("  Maya-Rose "), "maya-rose")
  assert.deepEqual(v.validateSlugInput(" MAYA "), { ok: true, slug: "maya" })
  assert.equal(v.validateSlugInput(42).ok, false)
})

test("reserved words are refused", () => {
  for (const slug of ["admin", "api", "login", "account", "pricing", "legal", "assets", "link-pages", "support", "artifix"]) {
    assert.ok(v.RESERVED_SLUGS.has(slug), slug)
    assert.match(v.slugError(slug), /reserved/, slug)
  }
  // "l" is reserved too; it is already shorter than the minimum.
  assert.notEqual(v.slugError("l"), null)
})

test("button URLs: https only, no javascript:, data:, http: or credentials", () => {
  assert.deepEqual(v.checkButtonUrl("https://www.fanvue.com/maya"), { ok: true, url: "https://www.fanvue.com/maya" })
  assert.deepEqual(v.checkButtonUrl("  HTTPS://Fanvue.com/maya  "), { ok: true, url: "https://fanvue.com/maya" })
  for (const url of [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://fanvue.com/maya",
    "ftp://fanvue.com",
    "//fanvue.com/maya",
    "fanvue.com/maya",
    "https://user:pass@fanvue.com/maya",
    "https://fanvue.com@evil.example/maya",
    "https://localhost/x",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://fanvue.com/ma ya",
    "https://fanvue.com/ma\tya",
    "https://fanvue.com/ma\nya",
    "",
    "https://",
  ])
    assert.equal(v.checkButtonUrl(url).ok, false, JSON.stringify(url))
})

test("over-long URLs are refused (> 500 characters)", () => {
  const base = "https://fanvue.com/"
  const fits = base + "a".repeat(v.BUTTON_URL_MAX - base.length)
  assert.equal(fits.length, 500)
  assert.equal(v.checkButtonUrl(fits).ok, true)
  assert.equal(v.checkButtonUrl(`${fits}a`).ok, false)
  // The normalized form counts too: percent-encoding can grow a URL past the cap.
  const grows = base + "é".repeat(200)
  assert.ok(grows.length <= 500)
  assert.equal(v.checkButtonUrl(grows).ok, false)
})

test("each button shows its destination's domain", () => {
  assert.equal(v.displayDomain("https://www.fanvue.com/maya"), "fanvue.com")
  assert.equal(v.displayDomain("https://fanvue.com"), "fanvue.com")
  assert.equal(v.displayDomain("https://chat.example.co.uk/a?b=c#d"), "chat.example.co.uk")
  assert.equal(v.displayDomain("https://WWW.Example.COM/x"), "example.com")
  // Look-alike international names stay in their xn-- form.
  assert.equal(v.displayDomain("https://fаnvue.com/maya"), "xn--fnvue-4ve.com")
  assert.equal(v.displayDomain("javascript:alert(1)"), null)
  assert.equal(v.displayDomain("http://fanvue.com"), null)
})

test("a whole page validates and normalizes", () => {
  const result = v.validateLinkPage(page({ slug: " Maya ", displayName: "  Maya   Rose ", bio: "Line one\r\n\r\n\r\n\r\nLine   two  " }))
  assert.equal(result.ok, true, result.error)
  assert.equal(result.value.slug, "maya")
  assert.equal(result.value.displayName, "Maya Rose")
  assert.equal(result.value.bio, "Line one\n\nLine two")
  assert.deepEqual(result.value.buttons, [{ label: "Chat me", url: "https://www.fanvue.com/maya" }])
  assert.equal(result.value.adult, true)
  assert.equal(result.value.aiCharacter, true)
})

test("length limits: name 40, bio 300, label 40", () => {
  assert.equal(v.validateLinkPage(page({ displayName: "x".repeat(40) })).ok, true)
  assert.equal(v.validateLinkPage(page({ displayName: "x".repeat(41) })).field, "displayName")
  assert.equal(v.validateLinkPage(page({ displayName: "   " })).field, "displayName")
  assert.equal(v.validateLinkPage(page({ bio: "x".repeat(300) })).ok, true)
  assert.equal(v.validateLinkPage(page({ bio: "x".repeat(301) })).field, "bio")
  assert.equal(v.validateLinkPage(page({ bio: 5 })).field, "bio")
  assert.equal(v.validateLinkPage(page({ buttons: [{ label: "x".repeat(40), url: "https://a.com" }] })).ok, true)
  assert.equal(v.validateLinkPage(page({ buttons: [{ label: "x".repeat(41), url: "https://a.com" }] })).field, "buttons.0.label")
  assert.equal(v.validateLinkPage(page({ buttons: [{ label: " ", url: "https://a.com" }] })).field, "buttons.0.label")
})

test("at most 8 buttons, each with an https URL", () => {
  const button = { label: "Link", url: "https://example.com" }
  assert.equal(v.validateLinkPage(page({ buttons: Array(8).fill(button) })).ok, true)
  const nine = v.validateLinkPage(page({ buttons: Array(9).fill(button) }))
  assert.equal(nine.ok, false)
  assert.equal(nine.field, "buttons")
  const bad = v.validateLinkPage(page({ buttons: [button, { label: "Bad", url: "javascript:alert(1)" }] }))
  assert.equal(bad.field, "buttons.1.url")
  assert.equal(v.validateLinkPage(page({ buttons: "nope" })).ok, false)
  assert.equal(v.validateLinkPage(page({ buttons: [null] })).ok, false)
})

test("the toggles must be booleans; reserved and malformed slugs fail the whole page", () => {
  assert.equal(v.validateLinkPage(page({ adult: "yes" })).ok, false)
  assert.equal(v.validateLinkPage(page({ aiCharacter: undefined })).ok, false)
  assert.equal(v.validateLinkPage(page({ slug: "admin" })).field, "slug")
  assert.equal(v.validateLinkPage(null).ok, false)
  assert.equal(v.validateLinkPage(page({ avatarUrl: 3 })).field, "avatarUrl")
})

test("the stored document schema enforces the same rules", () => {
  const now = new Date()
  const doc = {
    _id: crypto.randomUUID(), userId: "u1", slug: "maya", displayName: "Maya", bio: "", buttons: [{ label: "Chat me", url: "https://fanvue.com/maya" }],
    adult: true, aiCharacter: true, createdAt: now, updatedAt: now,
  }
  assert.equal(linkPageSchema.safeParse(doc).success, true)
  assert.equal(linkPageSchema.safeParse({ ...doc, slug: "admin" }).success, false)
  assert.equal(linkPageSchema.safeParse({ ...doc, buttons: [{ label: "x", url: "http://fanvue.com" }] }).success, false)
  assert.equal(linkPageSchema.safeParse({ ...doc, buttons: Array(9).fill(doc.buttons[0]) }).success, false)
  assert.equal(linkPageSchema.safeParse({ ...doc, avatarUrl: "javascript:alert(1)" }).success, false)
})

test("the public path", () => {
  assert.equal(v.linkPagePath("maya"), "/l/maya")
})
