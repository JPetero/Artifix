import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { registerHooks } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, beforeEach, test } from "node:test"

import * as pkg from "../scripts/owner-install.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"

// The owner package unlocked with Google Authenticator (decision 13.65): the
// real /api/owner-package/unlock route and the real installer over HTTP.
// Seams: the env, the users collection, the code check (tested against
// MongoDB in two-factor.test.mjs), the rate limiter and the security
// emails, so the route's own rules are what is tested here.

registerTsResolver()
const stub = (code) => `data:text/javascript,${encodeURIComponent(code)}`
const STUBS = {
  "@/lib/env": stub(
    "export function getEnv() { return { OWNER_PACKAGE_SECRET: globalThis.__ownerSecret } }"
  ),
  "@/lib/db/collections": stub(
    "export async function getCollections() { return { users: { findOne: async (q) => (globalThis.__users ?? []).find((u) => u.email === q.email) ?? null } } }"
  ),
  "@/lib/auth/two-factor": stub(
    "export async function verifyAuthenticatorCode(id, code) { globalThis.__checks.push([id, code]); return globalThis.__validCodes.has(id + ':' + code) }"
  ),
  "@/lib/auth/security-events": stub(
    "export async function securityEvent(event, account) { globalThis.__events.push([event, account.email]) }"
  ),
  "@/lib/rate-limit": stub(
    "export function clientIp(h) { return h.get('x-forwarded-for') ?? null }\n" +
      "export async function consumeRateLimit(rule, id) { const k = rule.scope + ':' + id; const n = (globalThis.__hits.get(k) ?? 0) + 1; globalThis.__hits.set(k, n); return { allowed: n <= rule.limit } }"
  ),
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const SECRET = "s".repeat(40)
const OWNER = { _id: "64f0000000000000000000aa", email: "peterojosh@gmail.com", role: "admin" }
const OTHER_ADMIN = { _id: "64f0000000000000000000bb", email: "admin2@example.com", role: "admin" }
const MEMBER = { _id: "64f0000000000000000000cc", email: "member@example.com", role: "user" }

let route
let key
let server
let url
let dir

before(async () => {
  key = await import("../lib/owner-package/key.ts")
  route = await import("../app/api/owner-package/unlock/route.ts")
  dir = await mkdtemp(join(tmpdir(), "artifix-owner-pkg-"))
  // A tiny HTTP front for the route handler, like the deployed site.
  server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const response = await route.POST(
      new Request(`http://site${req.url}`, {
        method: req.method,
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
        body: Buffer.concat(chunks),
      })
    )
    res.writeHead(response.status, { "content-type": "application/json" })
    res.end(Buffer.from(await response.arrayBuffer()))
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  url = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  await new Promise((resolve) => server?.close(resolve))
  if (dir) await rm(dir, { recursive: true, force: true })
})
beforeEach(() => {
  globalThis.__ownerSecret = SECRET
  globalThis.__users = [OWNER, OTHER_ADMIN, MEMBER]
  globalThis.__validCodes = new Set([`${OWNER._id}:123456`, `${OTHER_ADMIN._id}:654321`, `${MEMBER._id}:111111`])
  globalThis.__checks = []
  globalThis.__events = []
  globalThis.__hits = new Map()
})

async function buildPackage(owner = OWNER.email) {
  const packageId = "0123456789abcdef0123456789abcdef"
  const archive = pkg.packArchive({ owner, createdAt: "now", commit: "abc" }, [
    { path: "package.json", data: Buffer.from('{"name":"artifix"}') },
    { path: "lib/x.ts", data: Buffer.from("export const x = 1\n") },
  ])
  const sealed = pkg.sealWithKey(archive, pkg.derivePackageKey(SECRET, packageId, owner), { packageId, url })
  const file = join(dir, `p-${Math.random()}.pkg`)
  await writeFile(file, sealed)
  return { file, packageId, sealed }
}

test("the installer's key derivation matches the site's", () => {
  const id = "0123456789abcdef0123456789abcdef"
  assert.deepEqual(
    pkg.derivePackageKey(SECRET, id, " PeteroJosh@gmail.com "),
    key.packageKey(SECRET, id, "peterojosh@gmail.com")
  )
  assert.notDeepEqual(key.packageKey(SECRET, id, "a@b.c"), key.packageKey(SECRET, id, "d@e.f"))
})

test("authenticator package: header names the site, body is sealed, any change fails", async () => {
  const { sealed, packageId } = await buildPackage()
  const header = pkg.readHeader(sealed)
  assert.deepEqual([header.version, header.packageId, header.url], [2, packageId, url])
  assert.equal(sealed.includes(Buffer.from("export const x")), false)
  const right = pkg.derivePackageKey(SECRET, packageId, OWNER.email)
  assert.ok(pkg.openWithKey(sealed, right).length > 0)
  // Pointing the header at another site breaks the seal.
  const moved = Buffer.from(sealed)
  moved[pkg.MAGIC2.length + 18] ^= 1
  assert.throws(() => pkg.openWithKey(moved, right), /does not open/)
  assert.throws(() => pkg.openWithKey(sealed, pkg.derivePackageKey("x".repeat(40), packageId, OWNER.email)), /does not open/)
})

test("install with the owner's authenticator code: unlocked, lock written, owner emailed", async () => {
  const { file } = await buildPackage()
  const target = join(dir, "install-ok")
  const done = await pkg.installPackage({ pkg: file, dir: target, code: "123456", ownerEmail: "PeteroJosh@gmail.com", machineRaw: "pc-1" })
  assert.equal(await readFile(join(target, "lib/x.ts"), "utf8"), "export const x = 1\n")
  assert.equal(done.lock.ownerEmail, OWNER.email)
  assert.deepEqual(globalThis.__events, [["owner_package_unlocked", OWNER.email]])
  assert.deepEqual(globalThis.__checks, [[OWNER._id, "123456"]])
})

test("refusals: wrong code, other admin, non-admin, unknown email all read the same", async () => {
  const { file } = await buildPackage()
  const attempt = (ownerEmail, code) =>
    pkg.installPackage({ pkg: file, dir: join(dir, `x-${Math.random()}`), code, ownerEmail, machineRaw: "pc-1" })
  await assert.rejects(attempt(OWNER.email, "000000"), /^Error: Wrong email or code\.$/)
  assert.deepEqual(globalThis.__events.at(-1), ["owner_package_refused", OWNER.email])
  await assert.rejects(attempt(MEMBER.email, "111111"), /^Error: Wrong email or code\.$/)
  await assert.rejects(attempt("nobody@example.com", "123456"), /^Error: Wrong email or code\.$/)
  // Another admin with a valid code gets a key, but not this package's key.
  await assert.rejects(attempt(OTHER_ADMIN.email, "654321"), /does not open/)
  await assert.rejects(attempt(OWNER.email, ""), /6-digit code/)
})

test("attempts are capped per package, and the route is off without the secret", async () => {
  const { packageId } = await buildPackage()
  const post = (body) =>
    fetch(`${url}/api/owner-package/unlock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  for (let i = 0; i < 5; i++)
    assert.equal((await post({ packageId, email: OWNER.email, code: "000000" })).status, 401)
  const blocked = await post({ packageId, email: OWNER.email, code: "123456" })
  assert.equal(blocked.status, 429)
  assert.equal(globalThis.__checks.length, 5) // the 6th never reached the code check
  assert.equal((await post({ packageId: "nope", email: OWNER.email, code: "1" })).status, 400)
  globalThis.__ownerSecret = undefined
  assert.equal((await post({ packageId, email: OWNER.email, code: "123456" })).status, 404)
  const unreachable = await pkg
    .requestKey({ url: "http://127.0.0.1:9", packageId, email: OWNER.email, code: "123456" })
    .catch((e) => e.message)
  assert.match(unreachable, /Cannot reach/)
})

test("password packages still install with their password", async () => {
  const archive = pkg.packArchive({ owner: OWNER.email, createdAt: "now", commit: "abc" }, [
    { path: "a.txt", data: Buffer.from("a") },
  ])
  const file = join(dir, "pw.pkg")
  await writeFile(file, await pkg.encryptPackage(archive, "correct horse battery", 14))
  assert.equal(pkg.readHeader(await readFile(file)).version, 1)
  await pkg.installPackage({ pkg: file, dir: join(dir, "pw"), password: "correct horse battery", ownerEmail: OWNER.email, machineRaw: "pc" })
  assert.equal(await readFile(join(dir, "pw", "a.txt"), "utf8"), "a")
})
