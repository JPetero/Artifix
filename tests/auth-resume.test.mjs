import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"

// The signed-out → signed-in resume (components/auth/pending-resume.ts): one
// shared store, a nonce carried by the magic link, the address it went to,
// and a short lifetime. Browser storage is a Map here.
const store = new Map()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
})

const {
  RESUME_MAX_AGE_MS,
  RESUME_PARAM,
  clearPendingResume,
  discardPendingResume,
  newResumeNonce,
  readPendingResume,
  savePendingResume,
  stampPendingResume,
  takePendingResume,
  withResumeParam,
} = await import("../components/auth/pending-resume.ts")

const NOW = 1_900_000_000_000

function save(overrides = {}) {
  const nonce = newResumeNonce()
  savePendingResume({
    kind: "generate",
    state: { dock: { prompt: "A's prompt" } },
    path: "/",
    createdAt: NOW,
    nonce,
    ...overrides,
  })
  return nonce
}

beforeEach(() => store.clear())

test("the link that was sent resumes once, for the address it went to", () => {
  const nonce = save()
  stampPendingResume(nonce, "A@Example.com")
  assert.equal(withResumeParam("/?tab=edit", nonce), `/?tab=edit&${RESUME_PARAM}=${nonce}`)
  const pending = takePendingResume({ nonce, email: "a@example.com", pathname: "/", now: NOW + 60_000 })
  assert.equal(pending?.kind, "generate")
  assert.deepEqual(pending?.state, { dock: { prompt: "A's prompt" } })
  // One shared store: a reload of the original tab, or any other tab, finds nothing.
  assert.equal(readPendingResume(), null)
  assert.equal(takePendingResume({ nonce, email: "a@example.com", pathname: "/", now: NOW + 61_000 }), null)
})

test("a sign-in without the link's nonce never resumes", () => {
  const nonce = save()
  stampPendingResume(nonce, "a@example.com")
  assert.equal(takePendingResume({ nonce: null, email: "a@example.com", pathname: "/", now: NOW }), null)
  assert.equal(takePendingResume({ nonce: newResumeNonce(), email: "a@example.com", pathname: "/", now: NOW }), null)
  assert.ok(readPendingResume(), "another attempt's entry is left for its own link")
})

test("another account, an unsent link, another page or a stale entry never resumes", () => {
  let nonce = save()
  stampPendingResume(nonce, "a@example.com")
  assert.equal(takePendingResume({ nonce, email: "b@example.com", pathname: "/", now: NOW }), null)
  assert.equal(readPendingResume(), null, "consumed, not left for a retry")

  nonce = save()
  assert.equal(takePendingResume({ nonce, email: "a@example.com", pathname: "/", now: NOW }), null, "no link was sent")

  nonce = save({ path: "/video" })
  stampPendingResume(nonce, "a@example.com")
  assert.equal(takePendingResume({ nonce, email: "a@example.com", pathname: "/", now: NOW }), null)

  nonce = save()
  stampPendingResume(nonce, "a@example.com")
  assert.equal(takePendingResume({ nonce, email: "a@example.com", pathname: "/", now: NOW + RESUME_MAX_AGE_MS + 1 }), null)
  assert.equal(readPendingResume(), null)
  assert.ok(RESUME_MAX_AGE_MS <= 60 * 60 * 1000)
})

test("closing the modal without a link, or signing out, drops the entry", () => {
  const nonce = save()
  discardPendingResume(newResumeNonce())
  assert.ok(readPendingResume(), "only the modal's own entry is discarded")
  discardPendingResume(nonce)
  assert.equal(readPendingResume(), null)
  save()
  clearPendingResume()
  assert.equal(readPendingResume(), null)
})

test("corrupt or nonce-less entries are ignored", () => {
  store.set("artifix:auth-resume", "{not json")
  assert.equal(readPendingResume(), null)
  store.set("artifix:auth-resume", JSON.stringify({ kind: "generate", path: "/", createdAt: NOW }))
  assert.equal(readPendingResume(), null)
})
