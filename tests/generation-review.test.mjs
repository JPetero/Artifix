import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import {
  APP, CDN, SLOW, as, balance, eventually, fakeHiggsfield, imagePlane, instantClient, newUser, price, recordingClient, startHarness, unwrapOk,
} from "./generation-harness.mjs";

// Regressions for the Phase 3 review (decision 13.26), on a real replica set
// with a fake Higgsfield: unclear submits are never refunded on a later
// refusal (A), the 15-minute rule never discards Higgsfield's work (B),
// copies are bounded and settle first (C), the copy and purge queues back
// off and skip deleted runs (D), plus the minor findings.
const ALICE = "64b000000000000000000021";
const WEBHOOK_SECRET = "hf-webhook-secret-0123456789abcdefghij";

let h;
let lib;

before(async () => {
  h = await startHarness("artifix-test-review", { HF_WEBHOOK_SECRET: WEBHOOK_SECRET, HF_WEBHOOK_BASE_URL: "https://hooks.test" });
  if (h.skip) return;
  lib = {
    submit: await import("../lib/generations/submit.ts"),
    finalize: await import("../lib/generations/finalize.ts"),
    outputs: await import("../lib/generations/outputs.ts"),
    reconcile: await import("../lib/generations/reconcile.ts"),
    transitions: await import("../lib/generations/transitions.ts"),
    webhook: await import("../lib/generations/webhook.ts"),
    hfWebhook: await import("../lib/higgsfield/webhook.ts"),
    statusRoute: await import("../app/api/generations/status/route.ts"),
    actions: await import("../generation/actions.ts"),
    library: await import("../lib/studio/actions.ts"),
    config: await import("../lib/generations/config.ts"),
  };
}, SLOW);

after(async () => {
  if (h && !h.skip) await h.stop();
});

beforeEach(async () => {
  if (!h || h.skip) return;
  const { collections, ObjectId } = h;
  await Promise.all([collections.users.deleteMany({}), collections.generations.deleteMany({}), collections.creditLedger.deleteMany({}), collections.hfWebhookEvents.deleteMany({}), collections.rateLimits.deleteMany({})]);
  await newUser(collections, ObjectId, ALICE, { subscription: 0, topup: 100 });
  price(0);
  as(ALICE);
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

const doc = (id) => h.collections.generations.findOne({ _id: id });
const topup = async () => (await balance(h.collections, h.ObjectId, ALICE)).topup;
const minutes = (n, from = Date.now()) => new Date(from + n * 60_000);
const alerts = (spy, line) => spy.mock.calls.filter((call) => call.arguments[0] === line).map((call) => call.arguments[1]);

async function submit(plane = imagePlane()) {
  return lib.submit.submitForUser(ALICE, plane, undefined, { client: await instantClient() });
}

async function backdate(id, ms) {
  await h.collections.generations.updateOne({ _id: id }, { $set: { createdAt: new Date(Date.now() - ms) } });
}

/** A completed run with its copy pending, written directly (no per-user cap). */
async function insertCopyPending(overrides = {}) {
  const id = crypto.randomUUID();
  const now = new Date();
  const source = `${CDN}/q/${id}.png`;
  const fields = {
    _id: id, userId: ALICE, surface: "image", modelId: "z-image-turbo", modelPath: "z-image/turbo", prompt: "queue", settings: {}, media: [],
    status: "completed", hfRequestId: `req-${id}`, hfStatus: "completed", hfCompletedAt: now, cost: 0, isPublic: false,
    outputs: [{ kind: "image", url: source, sourceUrl: source }], copyPending: true, createdAt: now, updatedAt: now, finishedAt: now,
    ...overrides,
  };
  // An override of undefined drops the field (the driver would store null).
  await h.collections.generations.insertOne(Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)));
  return { id, path: `/q/${id}.png` };
}

function webhookRequest(gid, body) {
  return new Request(`https://hooks.test/api/webhooks/higgsfield?gid=${gid}&t=${lib.hfWebhook.webhookToken(gid, WEBHOOK_SECRET)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "webhook-id": `msg_${gid}` },
    body: JSON.stringify(body),
  });
}

/** A fetch init's abort, as a rejection (for CDN requests that never answer). */
function stall(init) {
  return new Promise((_, reject) => {
    const fail = () => reject(init.signal.reason ?? new DOMException("aborted", "AbortError"));
    if (init.signal.aborted) fail();
    else init.signal.addEventListener("abort", fail, { once: true });
  });
}

// ------------------------------------------------------------------ A

test("A: attempt 1 is accepted but its answer is lost, attempt 2 gets a 429: the run stays pending and charged, and the resubmit after Retry-After replays it", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(3);
  hf.plan.push({ status: 500, create: true }, { status: 429, headers: { "Retry-After": "120" }, body: { detail: { code: "account_queue_full", retryable: true } } });
  const before = Date.now();
  const submitted = await submit();
  assert.deepEqual([submitted.status, submitted.requestId], ["pending_submit", ""], "never a refund: attempt 1 may exist");
  let stored = await doc(submitted.generationId);
  assert.equal(stored.status, "pending_submit");
  assert.equal(await topup(), 97);
  const notBefore = stored.submission.nextAttemptAt.getTime();
  assert.ok(notBefore >= before + 119_000 && notBefore <= Date.now() + 121_000, "Retry-After persisted");

  const summary = await lib.reconcile.reconcile({ client: await instantClient(), now: () => minutes(3) });
  assert.equal(summary.resubmitted, 1);
  stored = await doc(submitted.generationId);
  assert.equal(stored.status, "queued");
  assert.equal(stored.hfRequestId, hf.byKey.get(submitted.generationId), "the request attempt 1 created");
  assert.equal(hf.jobs.size, 1);
  assert.equal(stored.submission.nextAttemptAt, undefined);
});

test("A: a resubmit's 429 keeps the run pending until its Retry-After (nextAttemptAt), honoured on a later tick", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(2);
  hf.plan.push("network", "network", "network", "network");
  const submitted = await submit();
  const client = await instantClient();
  hf.plan.push({ status: 429, headers: { "Retry-After": "600" } });
  const three = minutes(3);
  assert.equal((await lib.reconcile.reconcile({ client, now: () => three })).refunded, 0);
  let stored = await doc(submitted.generationId);
  assert.equal(stored.status, "pending_submit", "a 429 after an unclear submit is unclear");
  assert.equal(stored.submission.nextAttemptAt.getTime(), three.getTime() + 600_000);
  assert.equal(hf.submits.length, 5);
  // Due by its last attempt, not by its Retry-After: left alone.
  await lib.reconcile.reconcile({ client, now: () => minutes(6) });
  assert.equal(hf.submits.length, 5);
  await lib.reconcile.reconcile({ client, now: () => minutes(14) });
  assert.equal(hf.submits.length, 6);
  stored = await doc(submitted.generationId);
  assert.equal(stored.status, "queued");
  assert.equal(await topup(), 98);
});

test("A: a late accept for a run we already closed is canceled while still queued and alerted; a late webhook is alerted", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const errors = t.mock.method(console, "error", () => {});
  price(2);
  hf.plan.push("network", "network", "network", "network");
  const submitted = await submit();
  const stored = await doc(submitted.generationId);
  const client = await instantClient();
  // The run is closed (and refunded) while the resubmit is on the wire.
  const racing = {
    ...client,
    submit: async (...args) => {
      await lib.transitions.failGeneration(stored, "failed", "The generation took too long and was stopped.");
      return client.submit(...args);
    },
  };
  await lib.submit.resubmitGeneration(stored, { client: racing, deadlineMs: 15_000, now: new Date() });
  const requestId = hf.byKey.get(submitted.generationId);
  assert.deepEqual(hf.cancels, [requestId]);
  assert.equal(hf.jobs.get(requestId).status, "canceled", "free while it was queued");
  const [alert] = alerts(errors, "[generation][alert] accepted after the run was closed");
  assert.deepEqual(alert, { generationId: submitted.generationId, requestId, cancel: "canceled" });
  const closed = await doc(submitted.generationId);
  assert.deepEqual([closed.status, closed.hfRequestId], ["failed", requestId]);
  assert.equal(await topup(), 100, "refunded once");

  // A webhook for a run closed before its receipt arrived.
  hf.plan.push("network", "network", "network", "network");
  const other = await submit();
  await lib.transitions.failGeneration(await doc(other.generationId), "failed", "The generation took too long and was stopped.");
  const response = await lib.webhook.handleHiggsfieldWebhook(webhookRequest(other.generationId, { request_id: "req-late", status: "completed", error: null, payload: {} }), { defer: () => {} });
  assert.equal(response.status, 200);
  assert.deepEqual(alerts(errors, "[webhook][alert] delivery for a run we already closed"), [{ generationId: other.generationId, requestId: "req-late", status: "completed" }]);
});

// ------------------------------------------------------------------ B

test("B: a last look that gets no answer is skipped; three failed looks over 2 minutes make the run lost", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const errors = t.mock.method(console, "error", () => {});
  price(5);
  const run = await submit();
  hf.jobs.get(run.requestId).status = "in_progress";
  await backdate(run.generationId, 16 * 60_000);
  hf.statusDown = true;
  const client = await instantClient();
  const t0 = Date.now() + 60_000;
  for (const [count, offset] of [[1, 0], [2, 61_000]]) {
    const summary = await lib.reconcile.reconcile({ client, now: () => new Date(t0 + offset) });
    assert.equal(summary.timedOut, 0, `look ${count} skipped`);
    const stored = await doc(run.generationId);
    assert.equal(stored.status, "queued", "never failed blind");
    assert.equal(stored.lookFailures.count, count);
  }
  assert.equal(await topup(), 95);
  const summary = await lib.reconcile.reconcile({ client, now: () => new Date(t0 + 122_000) });
  assert.equal(summary.timedOut, 1);
  const stored = await doc(run.generationId);
  assert.equal(stored.status, "failed");
  assert.equal(stored.error, "The generation service lost this request. Credits refunded.");
  assert.equal(stored.lookFailures, undefined);
  assert.equal(alerts(errors, "[reconcile][alert] generation lost: no answer at the timeout").length, 1);
  assert.equal(await topup(), 100);
});

test("B: a queued run whose cancel says already started keeps generating; a successful look clears failed looks", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(5);
  const run = await submit();
  await backdate(run.generationId, 16 * 60_000);
  await h.collections.generations.updateOne({ _id: run.generationId }, { $set: { lookFailures: { count: 2, since: new Date() } } });
  hf.cancelStatus = 400;
  const summary = await lib.reconcile.reconcile({ client: await instantClient(), now: () => minutes(1) });
  assert.equal(summary.timedOut, 0);
  assert.deepEqual(hf.cancels, [run.requestId]);
  const stored = await doc(run.generationId);
  assert.equal(stored.status, "in_progress", "it runs: watched until the hard cap");
  assert.equal(stored.lookFailures, undefined);
  assert.equal(await topup(), 95, "still charged");
});

test("B: a run Higgsfield completed is finished at the timeout, never failed, even while its copy fails; a racing completion beats a fail", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(5);
  const run = await submit();
  Object.assign(hf.jobs.get(run.requestId), { status: "completed", media: { images: [{ url: `${CDN}/done/0.png` }] } });
  hf.cdnFail.add("/done/0.png");
  await backdate(run.generationId, 16 * 60_000);
  const summary = await lib.reconcile.reconcile({ client: await instantClient(), now: () => minutes(1) });
  assert.equal(summary.timedOut, 1);
  const stored = await doc(run.generationId);
  assert.deepEqual([stored.status, stored.copyPending, stored.outputs[0].url], ["completed", true, `${CDN}/done/0.png`]);
  assert.equal(await topup(), 95, "a completed run stays charged");

  // A fail that loses the race against a completion changes nothing.
  const racing = await submit();
  await h.collections.generations.updateOne({ _id: racing.generationId }, { $set: { status: "in_progress", hfCompletedAt: new Date() } });
  assert.deepEqual(await lib.transitions.failGeneration(await doc(racing.generationId), "failed", "x"), { transitioned: false });
  assert.equal((await doc(racing.generationId)).status, "in_progress");
  assert.equal(await topup(), 90);
});

// ------------------------------------------------------------------ C

test("C: past the grace period the run completes before its copy runs, and a stalled copy ends within the caller's budget", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  const run = await submit();
  Object.assign(hf.jobs.get(run.requestId), { status: "completed", media: { images: [{ url: `${CDN}/stall/0.png` }] } });
  await lib.finalize.finalizeGeneration({ generationId: run.generationId }, { copy: "defer" });
  const seen = [];
  hf.cdnHook = async (url, init) => {
    if (!url.pathname.startsWith("/stall/")) return undefined;
    seen.push((await doc(run.generationId)).status);
    return stall(init);
  };
  const late = new Date(Date.now() + lib.config.COPY_GRACE_MS + 1000);
  const started = Date.now();
  const copy = await lib.outputs.copyOutputs(run.generationId, { now: () => late, deadline: Date.now() + 5500 });
  const took = Date.now() - started;
  assert.ok(took < 15_000, `bounded (${took} ms)`);
  assert.deepEqual(seen, ["completed"], "the tile completed before the copy was tried");
  assert.deepEqual([copy.status, copy.transitioned, copy.pending], ["completed", true, 1]);
  const stored = await doc(run.generationId);
  assert.equal(stored.copyPending, true);
  assert.equal(stored.outputs[0].copyAttempts, 1);
  assert.equal(stored.copyLeaseUntil, undefined, "the lease is released");
  assert.ok(lib.config.COPY_LEASE_MS > lib.config.COPY_MAX_MS, "the lease outlives the longest copy");
});

test("C: a copier releases only its own lease", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const run = await submit();
  Object.assign(hf.jobs.get(run.requestId), { status: "completed", media: { images: [{ url: `${CDN}/lease/0.png` }] } });
  await lib.finalize.finalizeGeneration({ generationId: run.generationId }, { copy: "defer" });
  const until = new Date(Date.now() + 10 * 60_000);
  hf.cdnHook = async (url) => {
    // Our lease ran out mid-copy and another copier took over.
    if (url.pathname.startsWith("/lease/")) await h.collections.generations.updateOne({ _id: run.generationId }, { $set: { copyLeaseUntil: until, copyLeaseToken: "other-copier" } });
    return undefined;
  };
  await lib.outputs.copyOutputs(run.generationId);
  let stored = await doc(run.generationId);
  assert.equal(stored.copyLeaseToken, "other-copier");
  assert.equal(stored.copyLeaseUntil.getTime(), until.getTime());
  assert.equal(stored.status, "completed");
  // And while another holds the lease, nobody else copies.
  await h.collections.generations.updateOne({ _id: run.generationId }, { $set: { status: "in_progress" }, $unset: { "outputs.0.copiedAt": "" } });
  hf.cdnHook = null;
  const hits = hf.cdnHits.length;
  assert.equal((await lib.outputs.copyOutputs(run.generationId)).ran, false);
  assert.equal(hf.cdnHits.length, hits);
  stored = await doc(run.generationId);
  assert.equal(stored.copyLeaseToken, "other-copier");
});

// ------------------------------------------------------------------ D

test("D: a deleted run leaves the copy queue, and a copy that lands after the delete removes its object", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  const run = await submit();
  Object.assign(hf.jobs.get(run.requestId), { status: "completed", media: { images: [{ url: `${CDN}/gone/0.png` }] } });
  hf.cdnFail.add("/gone/0.png");
  await lib.finalize.finalizeGeneration({ generationId: run.generationId }, { copy: "defer" });
  await lib.outputs.copyOutputs(run.generationId, { forceFallback: true });
  assert.equal((await doc(run.generationId)).copyPending, true);
  unwrapOk(await lib.library.deleteGeneration(run.generationId));
  let stored = await doc(run.generationId);
  assert.deepEqual([stored.copyPending, stored.nextCopyAt, Boolean(stored.deletedAt)], [undefined, undefined, true]);
  hf.cdnFail.delete("/gone/0.png");
  const hits = hf.cdnHits.length;
  await lib.reconcile.reconcile({ client: await instantClient(), now: () => minutes(120) });
  assert.equal(hf.cdnHits.length, hits, "never copied again");
  assert.equal((await lib.outputs.copyOutputs(run.generationId)).ran, false);

  // A copy in flight while the user deletes: its object is removed again.
  const racing = await submit();
  Object.assign(hf.jobs.get(racing.requestId), { status: "completed", media: { images: [{ url: `${CDN}/race/0.png` }] } });
  await lib.finalize.finalizeGeneration({ generationId: racing.generationId }, { copy: "defer" });
  hf.cdnHook = async (url) => {
    if (url.pathname.startsWith("/race/")) await h.collections.generations.updateOne({ _id: racing.generationId }, { $set: { deletedAt: new Date(), purgePending: true } });
    return undefined;
  };
  await lib.outputs.copyOutputs(racing.generationId);
  stored = await doc(racing.generationId);
  assert.equal(stored.outputs[0].copiedAt, undefined);
  await assert.rejects(stat(join(h.media, ".data", "media", "u", ALICE, racing.generationId, "0.png")), { code: "ENOENT" });
});

test("D: the copy queue is walked by nextCopyAt with backoff, so failing runs never starve a due one; the copy is given up at expiresAt", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const errors = t.mock.method(console, "error", () => {});
  const later = minutes(60);
  const backedOff = [];
  for (let n = 0; n < 12; n++) {
    const queued = await insertCopyPending({ nextCopyAt: later, copyRetries: 6 });
    hf.cdnFail.add(queued.path);
    backedOff.push(queued);
  }
  const due = await insertCopyPending({ nextCopyAt: new Date(Date.now() - 1000) });
  const client = await instantClient();
  const first = await lib.reconcile.reconcile({ client });
  assert.equal(first.copied, 1);
  assert.deepEqual(hf.cdnHits, [due.path], "only the due run is tried");
  assert.equal((await doc(due.id)).copyPending, undefined);

  // A failing round backs off: 1 minute, then 2.
  const failing = await insertCopyPending();
  hf.cdnFail.add(failing.path);
  const t0 = Date.now();
  await lib.reconcile.reconcile({ client, now: () => new Date(t0) });
  let stored = await doc(failing.id);
  assert.deepEqual([stored.copyRetries, stored.nextCopyAt.getTime()], [1, t0 + 60_000]);
  await lib.reconcile.reconcile({ client, now: () => new Date(t0 + 30_000) });
  assert.equal(hf.cdnHits.filter((path) => path === failing.path).length, 1, "not before nextCopyAt");
  await lib.reconcile.reconcile({ client, now: () => new Date(t0 + 61_000) });
  stored = await doc(failing.id);
  assert.deepEqual([stored.copyRetries, stored.nextCopyAt.getTime()], [2, t0 + 61_000 + 120_000]);

  // Past expiresAt the platform URL is gone: given up, outputs unavailable.
  await h.collections.generations.updateOne({ _id: failing.id }, { $set: { expiresAt: new Date(t0), nextCopyAt: new Date(t0) } });
  await lib.reconcile.reconcile({ client, now: () => new Date(t0 + 200_000) });
  stored = await doc(failing.id);
  assert.deepEqual([stored.copyPending, stored.outputs[0].unavailable, stored.copyGaveUpAt instanceof Date], [undefined, true, true]);
  assert.deepEqual(alerts(errors, "[generation][alert] output copy given up"), [{ generationId: failing.id, reason: "expired" }]);
  const body = await (await lib.statusRoute.GET(new Request(`${APP}/api/generations/status?ids=${failing.id}`))).json();
  assert.deepEqual(body.items[0].outputs, [], "no dead platform URL reaches the tile");
});

test("D: a failed purge backs off (nextPurgeAt) and is retried after it", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  const run = await submit();
  Object.assign(hf.jobs.get(run.requestId), { status: "completed", media: { images: [{ url: `${CDN}/purge/0.png` }] } });
  await lib.finalize.finalizeGeneration({ generationId: run.generationId });
  hf.deleteStatus = 503;
  const t0 = Date.now();
  unwrapOk(await lib.library.deleteGeneration(run.generationId));
  let stored = await doc(run.generationId);
  assert.deepEqual([stored.purgePending, stored.purgeAttempts], [true, 1]);
  assert.ok(stored.nextPurgeAt.getTime() >= t0 + 60_000);
  const deletes = hf.deletes.length;
  const client = await instantClient();
  await lib.reconcile.reconcile({ client, now: () => new Date(t0 + 30_000) });
  assert.equal(hf.deletes.length, deletes, "not before nextPurgeAt");
  hf.deleteStatus = 200;
  const summary = await lib.reconcile.reconcile({ client, now: () => new Date(stored.nextPurgeAt.getTime() + 1000) });
  assert.equal(summary.purged, 1);
  stored = await doc(run.generationId);
  assert.ok(stored.purgedAt);
  assert.deepEqual([stored.purgePending, stored.nextPurgeAt, stored.purgeAttempts], [undefined, undefined, undefined]);
});

// ------------------------------------------------------------------ minors

test("minor 2: the reconciler's status and cancel calls are bounded (4 s × 2) and start only with enough lifetime left", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  const run = await submit();
  await backdate(run.generationId, 16 * 60_000);
  const { client, calls } = await recordingClient();
  // Too little lifetime left for a call: nothing is asked, nothing changes.
  await lib.reconcile.reconcile({ client, now: () => minutes(1), lifetimeMs: 5000 });
  assert.deepEqual([calls.status.length, calls.cancel.length], [0, 0]);
  assert.equal((await doc(run.generationId)).status, "queued");
  await lib.reconcile.reconcile({ client, now: () => minutes(2) });
  assert.deepEqual(calls.status, [{ timeoutMs: 4000, attempts: 2 }]);
  assert.deepEqual(calls.cancel, [{ timeoutMs: 4000, attempts: 2 }]);
  assert.equal((await doc(run.generationId)).status, "failed");
});

test("minor 3: refresh answers before the output copy, which runs after the response", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const run = await submit();
  Object.assign(hf.jobs.get(run.requestId), { status: "completed", media: { images: [{ url: `${CDN}/gate/0.png` }] } });
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  hf.cdnHook = async (url) => { if (url.pathname.startsWith("/gate/")) await gate; return undefined; };
  const answer = await Promise.race([
    lib.actions.refreshGeneration({ id: run.generationId }),
    new Promise((_, reject) => setTimeout(() => reject(new Error("refresh waited for the copy")), 3000)),
  ]);
  assert.equal(unwrapOk(answer).status, "in_progress");
  open();
  await eventually(async () => (await doc(run.generationId)).status === "completed");
});

test("minor 4: many 404s in one tick alert the operator (a key from another account?)", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  fakeHiggsfield(t);
  const errors = t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  const old = new Date(Date.now() - 5 * 60_000);
  for (let n = 0; n < 5; n++)
    await insertCopyPending({ status: "queued", hfRequestId: `req-gone-${n}`, copyPending: undefined, hfCompletedAt: undefined, finishedAt: undefined, outputs: [], createdAt: old, updatedAt: old });
  await lib.reconcile.reconcile({ client: await instantClient() });
  assert.deepEqual(alerts(errors, "[reconcile][alert] many requests not found at Higgsfield").map((entry) => entry.count), [5]);
  assert.equal(await h.collections.generations.countDocuments({ status: "failed" }), 0, "none failed on one 404");
});

test("minor 6: a completion without recognised media alerts with the request id and the shape, then refunds", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const errors = t.mock.method(console, "error", () => {});
  price(3);
  const run = await submit();
  Object.assign(hf.jobs.get(run.requestId), { status: "completed", media: { result: { files: [{ href: "https://cdn.test/x.glb" }] } } });
  const result = await lib.finalize.finalizeGeneration({ generationId: run.generationId });
  assert.equal(result.status, "failed");
  const [alert] = alerts(errors, "[generation][alert] completed without recognised media");
  assert.equal(alert.requestId, run.requestId);
  assert.equal(alert.generationId, run.generationId);
  assert.ok(alert.mediaKeys.includes("result"), JSON.stringify(alert.mediaKeys));
  assert.ok(!JSON.stringify(alert).includes("x.glb"), "names only, never values");
  assert.equal(await topup(), 100);
});
