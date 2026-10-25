import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import { test } from "node:test"

// The header's account model (decision 6.8): the credit pill's number, the
// avatar letter, and the server reads that degrade instead of failing the
// page when MongoDB is down or slow.
const root = new URL("../", import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    // Server components get Next's react-server build of next/navigation (as Next aliases it).
    if (specifier === "next/navigation")
      return nextResolve("next/dist/client/components/navigation.react-server.js", context)
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier
    try {
      return nextResolve(target, context)
    } catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && target.startsWith("next/")) return nextResolve(`${target}.js`, context)
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context)
      if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context)
      throw error
    }
  },
})

const account = await import("../lib/site/account.ts")

test("credit pill numbers: grouped, then compact, never negative", () => {
  const cases = [
    [0, "0"],
    [7, "7"],
    [950, "950"],
    [9_950, "9,950"],
    [10_000, "10K"],
    [12_345, "12.3K"],
    [99_999, "99.9K"],
    [100_000, "100K"],
    [250_400, "250K"],
    [1_000_000, "1M"],
    [1_234_567, "1.2M"],
    [3_400_000_000, "3.4B"],
    [1.7, "1"],
    [-5, "0"],
    [Number.NaN, "0"],
    [Number.POSITIVE_INFINITY, "0"],
  ]
  for (const [input, expected] of cases) assert.equal(account.formatCredits(input), expected, String(input))
})

test("credit labels and avatar initials", () => {
  assert.equal(account.creditsLabel(1), "1 credit")
  assert.equal(account.creditsLabel(0), "0 credits")
  assert.equal(account.creditsLabel(1234), "1,234 credits")
  assert.equal(account.accountInitial("ana@example.com"), "A")
  assert.equal(account.accountInitial("+tag@example.com"), "T")
  assert.equal(account.accountInitial("9lives@example.com"), "9")
  assert.equal(account.accountInitial("élodie@example.com"), "É")
  assert.equal(account.accountInitial("@@"), "?")
})

test("server reads fall back on errors and timeouts; Next control flow passes through", async () => {
  const errors = []
  const original = { warn: console.warn, error: console.error }
  console.warn = (msg) => errors.push(msg)
  console.error = (msg) => errors.push(msg)
  try {
    const { settleWithin, mediaKindOf } = await import("../lib/site/server.ts")
    assert.equal(await settleWithin(Promise.resolve(42), 50, 0, "ok"), 42)
    assert.equal(await settleWithin(Promise.reject(new TypeError("boom")), 50, null, "balance read"), null)
    const started = Date.now()
    const slow = new Promise((resolve) => setTimeout(() => resolve("late"), 500))
    assert.equal(await settleWithin(slow, 30, "fallback", "viewer read"), "fallback")
    assert.ok(Date.now() - started < 400)
    assert.ok(errors.some((m) => /balance read failed: TypeError/.test(m)))
    assert.ok(errors.some((m) => /viewer read timed out/.test(m)))
    for (const m of errors) assert.doesNotMatch(m, /boom/, "only the error name is logged")
    // Next's control-flow errors (prerender bail-out, redirect) still reach Next.
    const bailout = Object.assign(new Error("Dynamic server usage"), { digest: "DYNAMIC_SERVER_USAGE" })
    await assert.rejects(settleWithin(Promise.reject(bailout), 50, null, "viewer read"), (error) => error === bailout)
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" })
    await assert.rejects(settleWithin(Promise.reject(redirect), 50, null, "viewer read"), (error) => error === redirect)
    assert.equal(mediaKindOf("https://cdn.example.com/a/b.mp4"), "video")
    assert.equal(mediaKindOf("http://localhost:3000/media/u/1/x.webm?sig=1"), "video")
    assert.equal(mediaKindOf("https://cdn.example.com/a/b.png"), "image")
  } finally {
    console.warn = original.warn
    console.error = original.error
  }
})
