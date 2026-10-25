// Shared harness for the signed-in generation tests: a real MongoDB replica
// set (mongodb-memory-server; transactions need one), the session user and
// the price seam swapped for test stubs, the local media store in a temp
// folder, and a scripted fake Higgsfield + CDN behind a stubbed fetch. No
// network: every request the code makes is answered here.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../", import.meta.url);
const href = (path) => new URL(path, root).href;

const CURRENT_USER_STUB = `data:text/javascript,${encodeURIComponent(`
import { UserError } from ${JSON.stringify(href("lib/studio/action-result.ts"))};
export { SIGN_IN_REQUIRED } from ${JSON.stringify(href("lib/auth/messages.ts"))};
export async function getCurrentUserId() { return globalThis.__testUserId ?? null; }
export async function requireUserId(message) {
  const id = globalThis.__testUserId;
  if (!id) throw new UserError(message);
  return id;
}
`)}`;
// The price seam: tests set globalThis.__testPrice (credits, or a function
// of the input) to charge credits. Tests that exercise the real pricing
// (model_pricing rules, lib/billing/price.ts) call startHarness with
// { realPricing: true }.
const PRICING_STUB = `data:text/javascript,${encodeURIComponent(`
export async function priceForSubmission(input) {
  const price = globalThis.__testPrice;
  const credits = typeof price === "function" ? price(input) : (price ?? 0);
  return typeof credits === "number" ? { credits, usd: credits / 150 } : credits;
}
`)}`;

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@/lib/auth/current-user") return { url: CURRENT_USER_STUB, shortCircuit: true };
      if (specifier === "@/lib/generations/pricing" && !globalThis.__realPricing) return { url: PRICING_STUB, shortCircuit: true };
      const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier;
      try { return nextResolve(target, context); }
      catch (error) {
        if (error.code === "ERR_MODULE_NOT_FOUND" && target.startsWith("next/")) return nextResolve(`${target}.js`, context);
        if (!target.startsWith(".") && !target.startsWith("file:")) throw error;
        if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context);
        if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context);
        throw error;
      }
    },
  });
}

export const SLOW = { timeout: 10 * 60 * 1000 };
export const API = "https://api.higgsfield.test";
export const APP = "http://localhost:3105";
export const CDN = "https://cdn.test";
/** A valid 1×1 PNG, so image-size can read it. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
export const MP4 = Buffer.from("00000018667479706d703432000000006d703432", "hex");

/**
 * Starts the replica set and imports the app modules. Returns null (and
 * warns) when the MongoDB binary is unavailable, so the caller can skip.
 */
export async function startHarness(dbName, env = {}, options = {}) {
  if (options.realPricing) globalThis.__realPricing = true;
  hook();
  let replSet;
  try {
    const { MongoMemoryReplSet } = await import("mongodb-memory-server");
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  } catch (error) {
    const reason = `MongoDB binary unavailable (${error instanceof Error ? error.message : String(error)})`;
    console.warn(`${dbName} tests skipped: ${reason}`);
    return { skip: reason };
  }
  // The local media store lives under the working directory (.data/media).
  const cwd = process.cwd();
  const media = await mkdtemp(join(tmpdir(), "artifix-gen-"));
  process.chdir(media);
  Object.assign(process.env, {
    MONGODB_URI: replSet.getUri(),
    MONGODB_DB: dbName,
    HF_CREDENTIALS: "keyid123:hfSecretValue456",
    HF_API_BASE_URL: API,
    APP_URL: APP,
    AUTH_SECRET: "auth-secret-0123456789abcdefghijklmnop",
    ...env,
  });
  for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_BASE_URL"]) delete process.env[key];
  const envModule = await import("../lib/env.ts");
  envModule.resetEnvCache();
  const { getDb, closeMongoClient } = await import("../lib/db/mongo.ts");
  const { ensureIndexes } = await import("../lib/db/indexes.ts");
  await ensureIndexes(await getDb());
  const collections = await (await import("../lib/db/collections.ts")).getCollections();
  const { ObjectId } = await import("mongodb");
  return {
    skip: false,
    collections,
    ObjectId,
    media,
    resetEnv: envModule.resetEnvCache,
    async stop() {
      await closeMongoClient();
      await replSet.stop();
      process.chdir(cwd);
      await rm(media, { recursive: true, force: true });
      delete globalThis.__testUserId;
      delete globalThis.__testPrice;
      delete globalThis.__realPricing;
    },
  };
}

export function as(userId) {
  globalThis.__testUserId = userId;
}

export function price(value) {
  globalThis.__testPrice = value;
}

/** A complete account. Starter by default: its caps are DEFAULT_CONCURRENCY (image 4, video 2). */
export async function newUser(collections, ObjectId, id, credits = { subscription: 0, topup: 0 }, extra = {}) {
  await collections.users.insertOne({
    _id: new ObjectId(id), email: `${id}@example.com`, emailVerified: null,
    role: "user", credits, plan: "starter", createdAt: new Date(), ...extra,
  });
  return id;
}

export async function balance(collections, ObjectId, id) {
  return (await collections.users.findOne({ _id: new ObjectId(id) })).credits;
}

/**
 * A scripted fake of the Higgsfield API plus a CDN, behind a stubbed fetch.
 *
 * - submits record path, Idempotency-Key, body and hf_webhook; the same key
 *   replays the same request id. `plan` queues per-attempt answers:
 *   { status } (error), "network", or { status, create: true } (the job is
 *   created but the answer is lost, as [mock:lost-response]).
 * - `jobs` maps request id → { status, media, error }; tests move them along.
 * - cancel answers `cancelStatus` (202 cancels a queued job); DELETE is recorded
 *   and answers `deleteStatus`.
 * - `POST /estimate/{path}` is recorded in `estimates` and answers
 *   `{ usd: estimateUsd }` ("0" by default), or `estimateStatus` when set.
 * - `statusDown` / `cancelDown` make those calls fail at the network level;
 *   `statusCalls` / `cancelCalls` record each call's options when a test
 *   wraps the client with `recordingClient`.
 * - CDN paths serve PNG/MP4 bytes; `cdnFail` holds paths that answer 500;
 *   `cdnHook(url, init)` may answer (or stall) a CDN request itself.
 */
export function fakeHiggsfield(t) {
  t.mock.method(console, "info", () => {});
  const state = {
    submits: [], statuses: [], cancels: [], deletes: [], uploads: [],
    plan: [], jobs: new Map(), byKey: new Map(), cancelStatus: 202, deleteStatus: 200, cdnFail: new Set(), cdnHits: [], seq: 0,
    estimates: [], estimateUsd: "0", estimateStatus: null,
    statusDown: false, cancelDown: false, cdnHook: null,
  };
  const job = (id) => state.jobs.get(id);
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.origin === CDN) {
      state.cdnHits.push(url.pathname);
      const hooked = state.cdnHook ? await state.cdnHook(url, init) : undefined;
      if (hooked) return hooked;
      if (state.cdnFail.has(url.pathname)) return new Response("down", { status: 500 });
      const bytes = url.pathname.endsWith(".mp4") ? MP4 : PNG;
      return new Response(bytes, { headers: { "Content-Type": url.pathname.endsWith(".mp4") ? "video/mp4" : "image/png", "Content-Length": String(bytes.length) } });
    }
    if (url.origin === APP && url.pathname.startsWith("/media/")) {
      // The development media store, through its own route.
      const { GET } = await import("../app/media/[...key]/route.ts");
      return GET(new Request(url), { params: Promise.resolve({ key: url.pathname.slice("/media/".length).split("/") }) });
    }
    if (url.origin === "https://hf-uploads.test") {
      state.uploads.push({ method: init.method, headers: init.headers });
      return new Response(null, { status: 200 });
    }
    assert.equal(url.origin, API, `unexpected request to ${url.origin}`);
    assert.equal(init.headers?.Authorization, "Key keyid123:hfSecretValue456");
    const path = url.pathname;
    const method = init.method ?? "GET";
    let match;
    if (method === "GET" && (match = path.match(/^\/requests\/([^/]+)\/status$/))) {
      state.statuses.push(match[1]);
      if (state.statusDown) throw new TypeError("fetch failed");
      const current = job(match[1]);
      if (!current) return Response.json({ detail: "Not found" }, { status: 404 });
      return Response.json({ status: current.status, request_id: match[1], ...(current.error ? { error: current.error } : {}), ...(current.media ?? {}) });
    }
    if (method === "POST" && (match = path.match(/^\/requests\/([^/]+)\/cancel$/))) {
      state.cancels.push(match[1]);
      if (state.cancelDown) throw new TypeError("fetch failed");
      if (state.cancelStatus === 202 && job(match[1])) job(match[1]).status = "canceled";
      return new Response(state.cancelStatus === 202 ? null : JSON.stringify({ detail: "Request already started" }), { status: state.cancelStatus });
    }
    if (method === "DELETE" && (match = path.match(/^\/requests\/([^/]+)$/))) {
      state.deletes.push(match[1]);
      if (state.deleteStatus !== 200) return Response.json({ detail: "busy" }, { status: state.deleteStatus });
      return Response.json({ request_id: match[1], status: "deleted" });
    }
    if (method === "POST" && path.startsWith("/estimate/")) {
      state.estimates.push({ path: path.slice("/estimate/".length), body: init.body });
      if (state.estimateStatus) return Response.json({ detail: "estimate failed" }, { status: state.estimateStatus });
      return Response.json({ usd: state.estimateUsd });
    }
    if (method === "POST" && path === "/files/generate-upload-url") {
      const { content_type } = JSON.parse(init.body);
      const n = ++state.seq;
      return Response.json({ upload_url: `https://hf-uploads.test/put/${n}?sig=x`, public_url: `https://hf-uploads.test/public/${n}`, content_type, upload_headers: { "Content-Type": content_type, "x-amz-tagging": "retention=temporary" } });
    }
    if (method === "POST") {
      const key = init.headers["Idempotency-Key"];
      const record = { path, key, body: init.body, webhook: url.searchParams.get("hf_webhook"), expiresAfter: init.headers["Hf-Expires-After"] };
      state.submits.push(record);
      const planned = state.plan.shift();
      if (planned === "network") throw new TypeError("fetch failed");
      const create = () => {
        let id = state.byKey.get(key);
        if (!id) {
          id = `req-${++state.seq}`;
          state.byKey.set(key, id);
          state.jobs.set(id, { status: "queued" });
        }
        return id;
      };
      if (planned?.create) create();
      if (planned?.status) return Response.json(planned.body ?? { detail: "planned failure" }, { status: planned.status, headers: planned.headers ?? {} });
      const id = create();
      return Response.json({ status: "queued", request_id: id, status_url: `${API}/requests/${id}/status`, cancel_url: `${API}/requests/${id}/cancel` });
    }
    throw new Error(`unhandled ${method} ${path}`);
  });
  return state;
}

/** A Higgsfield client on the global (stubbed) fetch whose backoff sleeps are instant. */
export async function instantClient() {
  const { createHiggsfieldClient } = await import("../lib/higgsfield/client.ts");
  return createHiggsfieldClient({ authorization: "Key keyid123:hfSecretValue456", baseUrl: API, sleep: async () => {} });
}

/** instantClient, recording the options of every status and cancel call. */
export async function recordingClient(calls = { status: [], cancel: [] }) {
  const client = await instantClient();
  return {
    calls,
    client: {
      ...client,
      status: (ref, options) => { calls.status.push(options); return client.status(ref, options); },
      cancel: (ref, options) => { calls.cancel.push(options); return client.cancel(ref, options); },
    },
  };
}

/** Waits until `check()` is truthy (polling every 10 ms), or fails after `ms`. */
export async function eventually(check, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > until) throw new Error("condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export function videoPlane(prompt = "A lighthouse at dusk", media = {}) {
  return { model: "seedance-2.5", prompt: { text: prompt }, media, settings: { duration: 5, resolution: "720p", aspectRatio: "16:9", generateAudio: true } };
}

export function imagePlane(prompt = "A red fox in snow", media = {}) {
  return { model: "z-image-turbo", prompt: { text: prompt }, media, settings: { aspectRatio: "1:1", resolution: "1k" } };
}

export function unwrapOk(result) {
  assert.equal(result.ok, true, result.error);
  return result.data;
}
