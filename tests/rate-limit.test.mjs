import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";

// Fixed-window limits on the rate_limits TTL collection (lib/rate-limit.ts),
// plus the disposable-domain list and client IP parsing.
const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier;
    try { return nextResolve(target, context); }
    catch (error) {
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error;
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context);
      if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context);
      throw error;
    }
  },
});

const SLOW = { timeout: 10 * 60 * 1000 };
let server;
let skip = false;
let limits;
let collections;

before(async () => {
  try {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    server = await MongoMemoryServer.create();
  } catch (error) {
    skip = `MongoDB binary unavailable (${error instanceof Error ? error.message : String(error)})`;
    console.warn(`rate-limit tests skipped: ${skip}`);
    return;
  }
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "artifix-test-rate";
  process.env.AUTH_SECRET = "rate-limit-test-secret-0123456789abcdef";
  (await import("../lib/env.ts")).resetEnvCache();
  limits = await import("../lib/rate-limit.ts");
  const { getDb } = await import("../lib/db/mongo.ts");
  const { ensureIndexes } = await import("../lib/db/indexes.ts");
  await ensureIndexes(await getDb());
  collections = await (await import("../lib/db/collections.ts")).getCollections();
}, SLOW);

after(async () => {
  if (!skip) await (await import("../lib/db/mongo.ts")).closeMongoClient();
  await server?.stop();
});

function needsMongo(t) {
  if (skip) { t.skip(skip); return false; }
  return true;
}

const RULE = { scope: "test:email", limit: 3, windowMs: 60 * 60 * 1000 };

test("counts within a window, refuses past the limit, and resets in the next window", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const now = new Date("2030-01-01T10:20:00Z");
  const results = [];
  for (let n = 0; n < 4; n++) results.push(await limits.consumeRateLimit(RULE, "a@example.com", { now }));
  assert.deepEqual(results.map((r) => r.allowed), [true, true, true, false]);
  assert.deepEqual(results.map((r) => r.remaining), [2, 1, 0, 0]);
  assert.equal(results[0].resetAt.toISOString(), "2030-01-01T11:00:00.000Z");
  // Another identifier has its own budget.
  assert.equal((await limits.consumeRateLimit(RULE, "b@example.com", { now })).allowed, true);
  // The next window starts again, even though the old document has not expired yet.
  const next = await limits.consumeRateLimit(RULE, "a@example.com", { now: new Date("2030-01-01T11:00:01Z") });
  assert.equal(next.allowed, true);
  assert.equal(next.count, 1);
});

test("keys carry the window start and a hash, never the raw identifier; TTL is the window end", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const now = new Date("2030-02-02T08:05:00Z");
  const { key, windowStart, resetAt } = limits.rateLimitWindow(RULE, "Secret.Person@example.com", now);
  assert.equal(windowStart, Date.parse("2030-02-02T08:00:00Z"));
  assert.ok(key.startsWith("test:email:"));
  assert.ok(key.endsWith(`:${windowStart}`));
  assert.ok(!key.toLowerCase().includes("secret") && !key.includes("@"));
  await limits.consumeRateLimit(RULE, "Secret.Person@example.com", { now });
  const doc = await collections.rateLimits.findOne({ key });
  assert.equal(doc.count, 1);
  assert.equal(doc.expiresAt.toISOString(), resetAt.toISOString());
  // The hash is keyed with AUTH_SECRET (HMAC), and stable.
  assert.equal(limits.hashIdentifier("x"), limits.hashIdentifier("x"));
  assert.match(limits.hashIdentifier("x"), /^[0-9a-f]{32}$/);
});

test("parallel requests are counted atomically", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const now = new Date("2030-03-03T12:00:00Z");
  const results = await Promise.all(Array.from({ length: 15 }, () => limits.consumeRateLimit(RULE, "burst@example.com", { now })));
  assert.equal(results.filter((r) => r.allowed).length, 3);
  assert.deepEqual(results.map((r) => r.count).sort((a, b) => a - b), Array.from({ length: 15 }, (_, n) => n + 1));
});

test("magic-link limits are 5 per address and 20 per IP per hour", () => {
  if (skip) return;
  assert.equal(limits.MAGIC_LINK_RATE_LIMITS.email.limit, 5);
  assert.equal(limits.MAGIC_LINK_RATE_LIMITS.ip.limit, 20);
  assert.equal(limits.MAGIC_LINK_RATE_LIMITS.email.windowMs, 3_600_000);
});

test("clientIp reads the first forwarded hop, then x-real-ip", () => {
  if (skip) return;
  assert.equal(limits.clientIp(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.2" })), "203.0.113.9");
  assert.equal(limits.clientIp(new Headers({ "x-real-ip": "2001:DB8::1" })), "2001:db8::1");
  assert.equal(limits.clientIp(new Headers()), null);
  assert.equal(limits.clientIp(new Headers({ "x-forwarded-for": "<script>" })), null);
});

test("the disposable-domain list matches domains and their subdomains only", async () => {
  const { isDisposableEmail, DISPOSABLE_EMAIL_DOMAINS } = await import("../lib/auth/disposable-domains.ts");
  assert.ok(DISPOSABLE_EMAIL_DOMAINS.size >= 30);
  assert.equal(isDisposableEmail("x@mailinator.com"), true);
  assert.equal(isDisposableEmail("x@MAILINATOR.COM"), true);
  assert.equal(isDisposableEmail("x@eu.mailinator.com"), true);
  assert.equal(isDisposableEmail("x@notmailinator.com"), false);
  assert.equal(isDisposableEmail("x@gmail.com"), false);
  assert.equal(isDisposableEmail("no-at-sign"), false);
});
