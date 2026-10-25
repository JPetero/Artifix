import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

// The whole magic-link flow against a real replica set (mongodb-memory-server),
// through the Auth.js route handlers, with no network: the dev mail transport
// captures the link, the test follows it, then checks the user, the session,
// the sign-up bonus and what the session endpoint exposes.
const root = new URL("../", import.meta.url);
const withoutReactServer = (context) => ({ ...context, conditions: context.conditions.filter((c) => c !== "react-server") });
// The sign-in server action reads the request through next/headers: a stub
// serves globalThis.__testHeaders and collects cookies, as Next would.
const HEADERS_STUB = `data:text/javascript,${encodeURIComponent(`
export async function headers() { return new Headers(globalThis.__testHeaders ?? {}); }
export async function cookies() {
  const jar = (globalThis.__testCookies ??= new Map());
  return { get: (name) => jar.get(name), getAll: () => [...jar.values()], has: (name) => jar.has(name), set: (name, value) => { jar.set(name, { name, value }); }, delete: (name) => { jar.delete(name); } };
}
`)}`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/headers") return { url: HEADERS_STUB, shortCircuit: true };
    // React Email renders with the full react-dom/server (as Next's server
    // runtime does); the react-server build of react-dom/server only throws.
    if (specifier === "react-dom/server" || context.parentURL?.includes("/node_modules/react-dom/") || context.parentURL?.includes("/react-dom@"))
      context = withoutReactServer(context);
    // Next's server runtime maps next/navigation to its react-server build.
    if (specifier === "next/navigation") return nextResolve("next/dist/client/components/navigation.react-server.js", context);
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier;
    try { return nextResolve(target, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && target.startsWith("next/")) return nextResolve(`${target}.js`, context);
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error;
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context);
      if (error.code === "ERR_MODULE_NOT_FOUND") {
        try { return nextResolve(`${target}.ts`, context); }
        catch { return nextResolve(`${target}.tsx`, context); }
      }
      throw error;
    }
  },
  load(url, context, nextLoad) {
    // Node strips types but not JSX: compile the React Email template.
    if (url.endsWith(".tsx")) {
      const source = readFileSync(fileURLToPath(url), "utf8");
      const output = ts.transpileModule(source, {
        fileName: fileURLToPath(url),
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: "module", source: output.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const SLOW = { timeout: 10 * 60 * 1000 };
const ORIGIN = "http://localhost:3000";
const BONUS = 25;

let replSet;
let skip = false;
let handlers;
let collections;
let NextRequest;
let mailDir;
const originalCwd = process.cwd();

before(async () => {
  try {
    const { MongoMemoryReplSet } = await import("mongodb-memory-server");
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  } catch (error) {
    skip = `MongoDB binary unavailable (${error instanceof Error ? error.message : String(error)})`;
    console.warn(`auth-flow tests skipped: ${skip}`);
    return;
  }
  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB = "artifix-test-auth";
  process.env.AUTH_SECRET = "test-auth-secret-0123456789abcdefghijklmnop";
  process.env.SIGNUP_BONUS_CREDITS = String(BONUS);
  delete process.env.AUTH_RESEND_KEY;
  delete process.env.AUTH_URL;
  // The dev transport writes under <cwd>/.data/dev-mail: use a temp cwd.
  const temp = mkdtempSync(path.join(tmpdir(), "artifix-auth-"));
  process.chdir(temp);
  mailDir = path.join(temp, ".data", "dev-mail");

  const env = await import("../lib/env.ts");
  env.resetEnvCache();
  ({ NextRequest } = await import("next/server.js"));
  ({ handlers } = await import("../auth.ts"));
  const { getDb } = await import("../lib/db/mongo.ts");
  const { ensureIndexes } = await import("../lib/db/indexes.ts");
  await ensureIndexes(await getDb());
  collections = await (await import("../lib/db/collections.ts")).getCollections();
}, SLOW);

after(async () => {
  process.chdir(originalCwd);
  if (mailDir) rmSync(path.dirname(path.dirname(mailDir)), { recursive: true, force: true });
  if (!skip) await (await import("../lib/db/mongo.ts")).closeMongoClient();
  await replSet?.stop();
});

function needsMongo(t) {
  if (skip) { t.skip(skip); return false; }
  return true;
}

/** A tiny cookie jar: name → value, from Set-Cookie headers. */
function jar() {
  const cookies = new Map();
  return {
    absorb(response) {
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(";");
        const index = pair.indexOf("=");
        const name = pair.slice(0, index).trim();
        const value = pair.slice(index + 1).trim();
        if (value === "" || /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(line)) cookies.delete(name);
        else cookies.set(name, value);
      }
    },
    header() { return [...cookies].map(([k, v]) => `${k}=${v}`).join("; "); },
    get(name) { return cookies.get(name); },
  };
}

async function get(url, cookies) {
  const response = await handlers.GET(new NextRequest(new URL(url, ORIGIN), { headers: { cookie: cookies.header() } }));
  cookies.absorb(response);
  return response;
}

/** POSTs the sign-in form like the browser (CSRF token + cookie) and captures the dev-mail link. */
async function requestLink(email, fields = { consent: "1" }, ip = "203.0.113.7") {
  const cookies = jar();
  const { csrfToken } = await (await get("/api/auth/csrf", cookies)).json();
  const logged = [];
  const info = console.info;
  console.info = (message) => logged.push(String(message));
  try {
    const response = await handlers.POST(new NextRequest(new URL("/api/auth/signin/resend", ORIGIN), {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: cookies.header(),
        "x-forwarded-for": ip,
      },
      body: new URLSearchParams({ email, csrfToken, callbackUrl: `${ORIGIN}/`, ...fields }),
    }));
    cookies.absorb(response);
    const link = logged.join("\n").match(/Magic link for [^:]+: (\S+)/)?.[1] ?? null;
    return { response, location: response.headers.get("location"), link, cookies, logged };
  } finally {
    console.info = info;
  }
}

test("a magic link signs a new user in, with the extension fields, bonus and a database session", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const { location, link, logged } = await requestLink("Test@Example.com");
  assert.match(location ?? "", /\/verify-request\?provider=resend|\/login\/check-email/, "verify-request redirect");
  assert.ok(link, "dev transport logged the link once");
  assert.equal(logged.filter((line) => line.includes("Magic link for")).length, 1);
  assert.ok(link.startsWith(`${ORIGIN}/api/auth/callback/resend?`));
  assert.equal(new URL(link).searchParams.get("email"), "test@example.com");

  // The rendered email was saved (HTML + text) with the button, link and expiry.
  const files = readdirSync(mailDir);
  const html = readFileSync(path.join(mailDir, files.find((f) => f.endsWith(".html"))), "utf8");
  const text = readFileSync(path.join(mailDir, files.find((f) => f.endsWith(".txt"))), "utf8");
  assert.match(html, /Sign in to Artifix/);
  assert.match(html, /#1DACD6/i);
  assert.match(html, /expires in 24 hours/);
  assert.ok(html.includes(link.replaceAll("&", "&amp;")), "fallback link in the HTML");
  assert.match(text, /Sign in to Artifix/);
  assert.ok(text.includes(link), "plain-text version carries the link");
  assert.match(text, /didn.t request this email/);

  // No user yet: the account is created when the link is followed.
  assert.equal(await collections.users.countDocuments({}), 0);

  const browser = jar();
  const callback = await get(link, browser);
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get("location"), `${ORIGIN}/`);
  const sessionToken = browser.get("authjs.session-token");
  assert.ok(sessionToken, "session cookie set");

  const user = await collections.users.findOne({ email: "test@example.com" });
  assert.ok(user);
  assert.equal(user.role, "user");
  assert.equal(user.plan, "free");
  assert.deepEqual(user.credits, { subscription: 0, topup: BONUS });
  assert.ok(user.createdAt instanceof Date);
  assert.ok(user.termsAcceptedAt instanceof Date);
  assert.ok(user.emailVerified instanceof Date);
  assert.equal(user.paddleCustomerId, undefined, "Paddle customers come from the first checkout");

  const db = (await import("../lib/db/mongo.ts")).getDb;
  const sessions = (await db()).collection("sessions");
  assert.equal(await sessions.countDocuments({ userId: user._id }), 1);

  const ledger = await collections.creditLedger.find({ userId: user._id.toHexString() }).toArray();
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].reason, "signup_bonus");
  assert.equal(ledger[0].refType, "user");
  assert.equal(ledger[0].refId, user._id.toHexString());
  assert.equal(ledger[0].bucket, "topup");
  assert.equal(ledger[0].delta, BONUS);
  assert.equal(ledger[0].balanceAfter, BONUS);

  // The session endpoint exposes only id and role: no email, name, image or credits.
  const session = await (await get("/api/auth/session", browser)).json();
  assert.deepEqual(Object.keys(session).sort(), ["expires", "user"]);
  assert.deepEqual(session.user, { id: user._id.toHexString(), role: "user" });

  // The link is single-use.
  const reuse = await get(link, jar());
  assert.match(reuse.headers.get("location") ?? "", /\/login\/error\?error=Verification/);

  // Signing in again reuses the account and grants no second bonus.
  const again = await requestLink("test@example.com");
  await get(again.link, jar());
  assert.equal(await collections.users.countDocuments({ email: "test@example.com" }), 1);
  assert.equal(await collections.creditLedger.countDocuments({ reason: "signup_bonus" }), 1);
  assert.deepEqual((await collections.users.findOne({ _id: user._id })).credits, { subscription: 0, topup: BONUS });

  // Sign-out deletes the database session.
  const { csrfToken } = await (await get("/api/auth/csrf", browser)).json();
  const signOut = await handlers.POST(new NextRequest(new URL("/api/auth/signout", ORIGIN), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: browser.header() },
    body: new URLSearchParams({ csrfToken, callbackUrl: `${ORIGIN}/` }),
  }));
  browser.absorb(signOut);
  assert.equal(await sessions.countDocuments({ sessionToken }), 0);
  const after = await (await get("/api/auth/session", browser)).json();
  assert.equal(after, null);
});

test("direct requests without consent, from disposable domains or over the limits send nothing and reveal nothing", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const verify = /\/verify-request\?provider=resend|\/login\/check-email/;
  const noConsent = await requestLink("new-person@example.com", {});
  assert.equal(noConsent.link, null);
  assert.match(noConsent.location ?? "", verify, "same answer as a sent link");

  const disposable = await requestLink("someone@mailinator.com");
  assert.equal(disposable.link, null);
  assert.match(disposable.location ?? "", verify);

  // 5 per address per hour; the 6th is dropped.
  for (let n = 0; n < 5; n++) {
    const ok = await requestLink("limited@example.com", { consent: "1" }, `198.51.100.${n}`);
    assert.ok(ok.link, `request ${n + 1} is sent`);
  }
  const blocked = await requestLink("limited@example.com", { consent: "1" }, "198.51.100.99");
  assert.equal(blocked.link, null);
  assert.match(blocked.location ?? "", verify);

  // Rate-limit keys never hold the raw address.
  const keys = (await collections.rateLimits.find({}).toArray()).map((doc) => doc.key);
  assert.ok(keys.length > 0);
  assert.ok(keys.every((key) => !key.includes("@") && !key.includes("limited")));
});

test("the policy names each refusal, so the sign-in action can explain it", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const { enforceMagicLinkPolicy, MagicLinkRefusal } = await import("../lib/auth/magic-link.ts");
  const headers = new Headers({ "x-forwarded-for": "192.0.2.50, 10.0.0.1" });
  const code = async (input) => {
    try { await enforceMagicLinkPolicy(input); return "ok"; }
    catch (error) { assert.ok(error instanceof MagicLinkRefusal); return error.code; }
  };
  assert.equal(await code({ email: "a@yopmail.com", headers, consent: "1" }), "disposable_email");
  assert.equal(await code({ email: "a@sub.mailinator.com", headers, consent: "1" }), "disposable_email");
  assert.equal(await code({ email: "a@example.org", headers, consent: undefined }), "consent_required");
  assert.equal(await code({ email: "a@example.org", headers, consent: "no" }), "consent_required");
  // 20 per IP per hour, across addresses.
  const now = new Date("2030-05-05T10:15:00Z");
  for (let n = 0; n < 20; n++) assert.equal(await code({ email: `ip${n}@example.org`, headers, consent: "on", now }), "ok");
  assert.equal(await code({ email: "ip-last@example.org", headers, consent: "on", now }), "rate_limited");
  // The next hour starts a fresh window.
  assert.equal(await code({ email: "ip-last@example.org", headers, consent: "on", now: new Date("2030-05-05T11:00:00Z") }), "ok");
});

test("the session callback strips everything but id and role", async () => {
  const { authConfig } = await import("../auth.ts");
  if (skip) return;
  const config = authConfig();
  const session = { expires: "2030-01-01T00:00:00.000Z", user: { id: "x", email: "a@b.co", name: "A" }, sessionToken: "t", userId: "x" };
  const member = { id: "64b0000000000000000000aa", email: "a@b.co", emailVerified: null, name: "A", image: null, role: "user", credits: { subscription: 9, topup: 9 } };
  const result = await config.callbacks.session({ session, user: member });
  assert.deepEqual(result, { expires: "2030-01-01T00:00:00.000Z", user: { id: "64b0000000000000000000aa", role: "user" } });
  // An admin's session without a verified authenticator code has no user at all (decision 13.37).
  const admin = await config.callbacks.session({ session, user: { ...member, role: "admin" } });
  assert.deepEqual(admin, { expires: "2030-01-01T00:00:00.000Z", twoFactor: "pending", user: undefined });
  assert.ok("user" in admin, "user is present and undefined, so next-auth's server auth() cannot re-add it");
});

const VERIFY_LOCATION = `${ORIGIN}/api/auth/verify-request?provider=resend&type=email`;

test("a refused direct request answers like a sent link but stores no verification token", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const { getDb } = await import("../lib/db/mongo.ts");
  const db = await getDb();
  const verificationTokens = db.collection("verification_tokens");
  const before = await verificationTokens.countDocuments({});
  const sent = await requestLink("token-check@example.com", { consent: "1" }, "198.51.100.200");
  assert.ok(sent.link);
  assert.equal(sent.location, VERIFY_LOCATION);
  assert.equal(await verificationTokens.countDocuments({}), before + 1);

  for (const refused of [
    await requestLink("token-check-2@example.com", {}, "198.51.100.201"),
    await requestLink("someone@mailinator.com", { consent: "1" }, "198.51.100.202"),
  ]) {
    assert.equal(refused.link, null);
    assert.equal(refused.location, VERIFY_LOCATION, "the same redirect as a sent link");
  }
  assert.equal(await verificationTokens.countDocuments({}), before + 1, "refusals write nothing");

  // Expired tokens and sessions are removed by TTL indexes.
  const ttl = async (name) => (await db.collection(name).indexes()).find((index) => index.name === "expires_ttl");
  assert.equal((await ttl("verification_tokens"))?.expireAfterSeconds, 0);
  assert.equal((await ttl("sessions"))?.expireAfterSeconds, 0);
});

test("an IP over its limit cannot use up another address's quota; the mailbox ignores tags and Gmail dots", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const { enforceMagicLinkPolicy, MagicLinkRefusal } = await import("../lib/auth/magic-link.ts");
  const code = async (email, ip, now) => {
    try {
      await enforceMagicLinkPolicy({ email, headers: new Headers({ "x-forwarded-for": ip }), consent: "1", now });
      return "ok";
    } catch (error) {
      assert.ok(error instanceof MagicLinkRefusal);
      return error.code;
    }
  };
  const now = new Date("2031-02-02T10:10:00Z");
  for (let n = 0; n < 20; n++) assert.equal(await code(`filler${n}@example.org`, "203.0.113.66", now), "ok");
  for (let n = 0; n < 5; n++) assert.equal(await code("victim@example.org", "203.0.113.66", now), "rate_limited");
  assert.equal(await code("victim@example.org", "198.51.100.66", now), "ok", "the victim's own quota is untouched");

  const later = new Date("2031-02-02T12:10:00Z");
  const variants = ["v.ictim@gmail.com", "victim+1@gmail.com", "VICTIM@googlemail.com", "vic.tim+x@gmail.com", "victim@gmail.com"];
  for (const [n, email] of variants.entries()) assert.equal(await code(email.toLowerCase(), `192.0.2.${n + 1}`, later), "ok", email);
  assert.equal(await code("v.i.c.t.i.m+again@gmail.com", "192.0.2.99", later), "rate_limited");
  const { canonicalMailbox } = await import("../lib/rate-limit.ts");
  assert.equal(canonicalMailbox("V.ictim+promo@GoogleMail.com"), "victim@gmail.com");
  assert.equal(canonicalMailbox("first.last+tag@example.com"), "first.last@example.com");
});

test("an account whose first set-up failed is completed at its next sign-in", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  // The adapter inserted the user, but createUser's extension never ran.
  const { insertedId } = await collections.users.insertOne({ email: "half@example.com", emailVerified: null });
  const { link } = await requestLink("half@example.com");
  await get(link, jar());
  const user = await collections.users.findOne({ _id: insertedId });
  assert.equal(user.role, "user");
  assert.deepEqual(user.credits, { subscription: 0, topup: BONUS });
  const bonuses = () => collections.creditLedger.countDocuments({ reason: "signup_bonus", refId: insertedId.toHexString() });
  assert.equal(await bonuses(), 1);
  // A complete account is left alone at later sign-ins: no second bonus.
  await get((await requestLink("half@example.com")).link, jar());
  assert.equal(await bonuses(), 1);
});

test("the sign-in action counts each request once and names every refusal", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const { requestMagicLink } = await import("../lib/auth/actions.ts");
  const { hashIdentifier, canonicalMailbox } = await import("../lib/rate-limit.ts");
  const logged = [];
  t.mock.method(console, "info", (message) => logged.push(String(message)));
  globalThis.__testHeaders = { host: "localhost:3000", "x-forwarded-for": "198.51.100.150" };
  t.after(() => {
    delete globalThis.__testHeaders;
    delete globalThis.__testCookies;
  });

  const email = "Action.User@Example.com";
  const ok = await requestMagicLink({ email, consent: true, callbackUrl: "/?resume=abc" });
  assert.deepEqual(ok, { ok: true, email: "action.user@example.com" });
  const link = logged.join("\n").match(/Magic link for [^:]+: (\S+)/)?.[1];
  assert.ok(link, "the dev transport got the link");
  const callback = new URL(new URL(link).searchParams.get("callbackUrl"));
  assert.equal(`${callback.pathname}${callback.search}`, "/?resume=abc");
  const prefix = `magic-link:email:${hashIdentifier(canonicalMailbox("action.user@example.com"))}:`;
  const counted = await collections.rateLimits.find({ key: { $regex: `^${prefix}` } }).toArray();
  assert.equal(counted.reduce((sum, doc) => sum + doc.count, 0), 1, "one increment per request");

  const code = async (input) => {
    const result = await requestMagicLink(input);
    return result.ok ? "ok" : result.code;
  };
  assert.equal(await code({ email: "not-an-email", consent: true }), "invalid_email");
  assert.equal(await code({ email: "x@example.com", consent: false }), "consent_required");
  assert.equal(await code({ email: "x@mailinator.com", consent: true }), "disposable_email");
  for (let n = 0; n < 4; n++) assert.equal(await code({ email, consent: true }), "ok");
  assert.equal(await code({ email, consent: true }), "rate_limited");

  // A failing mail provider is "unavailable", never a thrown error.
  const env = await import("../lib/env.ts");
  process.env.AUTH_RESEND_KEY = "re_test_key";
  env.resetEnvCache();
  // The provider answers after a network delay, as a real one does.
  t.mock.method(globalThis, "fetch", async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return Response.json({ message: "down", name: "internal_server_error" }, { status: 500 });
  });
  t.mock.method(console, "error", () => {});
  try {
    assert.equal(await code({ email: "provider-down@example.com", consent: true }), "unavailable");
  } finally {
    delete process.env.AUTH_RESEND_KEY;
    env.resetEnvCache();
  }
});
