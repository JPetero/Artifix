import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import {
  APP, CDN, SLOW, as, balance, fakeHiggsfield, imagePlane, instantClient, newUser, price, startHarness, unwrapOk, videoPlane,
} from "./generation-harness.mjs";

// The generation lifecycle on a real replica set with a fake Higgsfield:
// submit (transaction, idempotency, definite vs unclear failures,
// concurrency), finalize (idempotent under concurrency and duplicate
// webhooks, refunds exactly once, copies to storage), the reconciler, the
// DB-only status route, cancel and delete.
const ALICE = "64b000000000000000000011";
const BOB = "64b000000000000000000012";
const WEBHOOK_SECRET = "hf-webhook-secret-0123456789abcdefghij";

let h;
let lib;

before(async () => {
  h = await startHarness("artifix-test-lifecycle", { HF_WEBHOOK_SECRET: WEBHOOK_SECRET, HF_WEBHOOK_BASE_URL: "https://hooks.test" });
  if (h.skip) return;
  lib = {
    submit: await import("../lib/generations/submit.ts"),
    finalize: await import("../lib/generations/finalize.ts"),
    outputs: await import("../lib/generations/outputs.ts"),
    reconcile: await import("../lib/generations/reconcile.ts"),
    webhook: await import("../lib/generations/webhook.ts"),
    hfWebhook: await import("../lib/higgsfield/webhook.ts"),
    statusRoute: await import("../app/api/generations/status/route.ts"),
    cronRoute: await import("../app/api/cron/reconcile/route.ts"),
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
  await newUser(collections, ObjectId, BOB, { subscription: 0, topup: 100 });
  price(0);
  as(ALICE);
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

const ledger = (generationId) => h.collections.creditLedger.find({ refType: "generation", refId: generationId }).toArray();
const doc = (id) => h.collections.generations.findOne({ _id: id });

async function submit(plane = imagePlane(), userId = ALICE) {
  return lib.submit.submitForUser(userId, plane, undefined, { client: await instantClient() });
}

function webhookRequest(gid, body, token = lib.hfWebhook.webhookToken(gid, WEBHOOK_SECRET)) {
  return new Request(`https://hooks.test/api/webhooks/higgsfield?gid=${gid}&t=${token}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "webhook-id": `msg_${gid}` },
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------- submit

test("submit: pending_submit → queued, with the persisted body sent byte for byte under the generation id", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const submitted = await submit();
  assert.equal(submitted.status, "queued");
  const stored = await doc(submitted.generationId);
  assert.equal(stored.status, "queued");
  assert.equal(stored.hfRequestId, submitted.requestId);
  assert.equal(stored.hfStatusUrl, `https://api.higgsfield.test/requests/${submitted.requestId}/status`);
  const [sent] = hf.submits;
  assert.equal(sent.path, "/z-image/turbo");
  assert.equal(sent.key, submitted.generationId, "Idempotency-Key = generation id");
  assert.equal(sent.body, stored.submission.body, "the exact persisted bytes");
  assert.equal(sent.webhook, lib.hfWebhook.webhookUrlFor(submitted.generationId));
  assert.equal(stored.submission.webhookUrl, sent.webhook);
  assert.match(sent.webhook, new RegExp(`^https://hooks\\.test/api/webhooks/higgsfield\\?gid=${submitted.generationId}&t=[0-9a-f]{64}$`));
  assert.equal(stored.cost, 0);
  assert.deepEqual(await ledger(submitted.generationId), [], "free runs write no ledger entries");
});

test("submit: a definite 4xx fails the run with a plain message and refunds the debit", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(7);
  hf.plan.push({ status: 422, body: { detail: [{ loc: ["body", "prompt"], msg: "String should have at most 800 characters" }] } });
  await assert.rejects(submit(), (error) => error.message === "prompt: String should have at most 800 characters. Credits refunded.");
  const [stored] = await h.collections.generations.find({ userId: ALICE }).toArray();
  assert.equal(stored.status, "failed");
  assert.equal(stored.error, "prompt: String should have at most 800 characters. Credits refunded.");
  const entries = await ledger(stored._id);
  assert.deepEqual(entries.map((e) => [e.reason, e.delta, e.bucket]).sort(), [["generation_debit", -7, "topup"], ["generation_refund", 7, "topup"]]);
  assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), { subscription: 0, topup: 100 });
  // Key problems read as an outage, never as "your key".
  hf.plan.push({ status: 401, body: { detail: "Invalid credentials" } });
  await assert.rejects(submit(), (error) => /unavailable/.test(error.message) && !/key|credential/i.test(error.message));
});

test("submit: an unclear outcome stays pending_submit and the reconciler's resubmit replays the same request", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(3);
  // Created, but every answer is lost or a 5xx.
  hf.plan.push({ status: 500, create: true }, { status: 503 }, "network", { status: 504 });
  const submitted = await submit(videoPlane());
  assert.deepEqual([submitted.status, submitted.requestId], ["pending_submit", ""]);
  assert.equal(hf.submits.length, 4, "4 attempts");
  assert.ok(hf.submits.every((s) => s.key === submitted.generationId && s.body === hf.submits[0].body), "same key, same bytes");
  let stored = await doc(submitted.generationId);
  assert.equal(stored.status, "pending_submit");
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 97, "still charged: the run may exist");

  // Not yet stale: the reconciler leaves it alone.
  const client = await instantClient();
  await lib.reconcile.reconcile({ client });
  assert.equal(hf.submits.length, 4);
  const later = new Date(Date.now() + 3 * 60_000);
  const summary = await lib.reconcile.reconcile({ client, now: () => later });
  assert.equal(summary.resubmitted, 1);
  stored = await doc(submitted.generationId);
  assert.equal(stored.status, "queued");
  assert.equal(stored.hfRequestId, hf.byKey.get(submitted.generationId), "the original request id, replayed");
  assert.equal(hf.jobs.size, 1, "no second generation");
  assert.equal(hf.submits.at(-1).body, hf.submits[0].body);
  assert.equal(hf.submits.at(-1).webhook, hf.submits[0].webhook);
  assert.equal(stored.submission.attempts, 2);
});

// Review finding A (decision 13.26): the first submit was unclear, so the
// resubmit's refusal cannot prove that no request exists.
test("reconciler: a resubmit refused after an unclear submit proves nothing; the run waits, and the 15-minute look refunds it", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(4);
  const refused = { status: 400, body: { detail: "Invalid parameters" } };
  hf.plan.push("network", "network", "network", "network", refused, refused);
  const submitted = await submit();
  assert.equal(submitted.status, "pending_submit");
  const client = await instantClient();
  const later = new Date(Date.now() + 3 * 60_000);
  const summary = await lib.reconcile.reconcile({ client, now: () => later });
  assert.equal(summary.refunded, 0);
  let stored = await doc(submitted.generationId);
  assert.equal(stored.status, "pending_submit", "the first attempt may have created it");
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 96, "still charged");

  // Past the 15-minute mark the last look gets the same refusal, and nothing
  // shows Higgsfield working on it: failed and refunded.
  await h.collections.generations.updateOne({ _id: submitted.generationId }, { $set: { createdAt: new Date(Date.now() - 16 * 60_000) } });
  const second = await lib.reconcile.reconcile({ client, now: () => new Date(later.getTime() + 3 * 60_000) });
  assert.equal(second.timedOut, 1);
  stored = await doc(submitted.generationId);
  assert.equal(stored.status, "failed");
  assert.equal(stored.error, "Invalid parameters. Credits refunded.");
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 100);
  assert.equal(hf.submits.length, 6, "same key every time");
  assert.ok(hf.submits.every((s) => s.key === submitted.generationId));
});

test("submit: the per-user concurrency cap holds, even for simultaneous submits", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  fakeHiggsfield(t);
  const cap = lib.config.DEFAULT_CONCURRENCY.video;
  for (let n = 0; n < cap - 1; n++) await submit(videoPlane(`clip ${n}`));
  const results = await Promise.allSettled([submit(videoPlane("a")), submit(videoPlane("b")), submit(videoPlane("c"))]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1, "exactly one more fits");
  for (const r of results.filter((r) => r.status === "rejected")) assert.equal(r.reason.message, `You already have ${cap} video generations running. Wait for one to finish.`);
  assert.equal(await h.collections.generations.countDocuments({ userId: ALICE, surface: "video" }), cap);
  // Other surfaces and other users have their own slots.
  await submit(imagePlane());
  await submit(videoPlane(), BOB);
});

test("submit: not enough credits refuses before anything is recorded or sent", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  price(101);
  await assert.rejects(submit(), /enough credits/);
  assert.equal(await h.collections.generations.countDocuments({}), 0);
  assert.equal(hf.submits.length, 0);
  // Subscription credits are spent first.
  await h.collections.users.updateOne({ _id: new h.ObjectId(ALICE) }, { $set: { "credits.subscription": 10 } });
  price(6);
  const submitted = await submit();
  assert.deepEqual((await ledger(submitted.generationId)).map((e) => e.bucket), ["subscription"]);
  assert.deepEqual(await balance(h.collections, h.ObjectId, ALICE), { subscription: 4, topup: 100 });
});

// ---------------------------------------------------------------- finalize

test("finalize: concurrent finalizers and duplicate webhooks make exactly one transition and one refund", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  price(5);
  const submitted = await submit();
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 95);
  hf.jobs.get(submitted.requestId).status = "nsfw";

  const results = await Promise.all(Array.from({ length: 6 }, () => lib.finalize.finalizeGeneration({ requestId: submitted.requestId })));
  assert.equal(results.filter((r) => r.transitioned).length, 1);
  assert.ok(results.every((r) => r.status === "nsfw"));
  const stored = await doc(submitted.generationId);
  assert.equal(stored.status, "nsfw");
  assert.equal(stored.error, "Blocked by content filter. Credits refunded.");

  const envelope = { request_id: submitted.requestId, status: "nsfw", error: null, payload: null };
  const deferred = [];
  const first = await lib.webhook.handleHiggsfieldWebhook(webhookRequest(submitted.generationId, envelope), { defer: (task) => deferred.push(task) });
  assert.equal(first.status, 200);
  const second = await lib.webhook.handleHiggsfieldWebhook(webhookRequest(submitted.generationId, envelope), { defer: (task) => deferred.push(task) });
  assert.deepEqual(await second.json(), { ok: true, duplicate: true });
  assert.equal(await h.collections.hfWebhookEvents.countDocuments({ requestId: submitted.requestId }), 1);

  const refunds = (await ledger(submitted.generationId)).filter((e) => e.reason === "generation_refund");
  assert.equal(refunds.length, 1);
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 100);
});

test("finalize: a completed run is copied to storage with its dimensions before it reads completed", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const submitted = await submit();
  const job = hf.jobs.get(submitted.requestId);
  job.status = "in_progress";
  assert.equal((await lib.finalize.finalizeGeneration({ generationId: submitted.generationId })).status, "in_progress");
  job.status = "completed";
  job.media = { images: [{ url: `${CDN}/out/a.png` }], expires_at: "2026-11-01T00:00:00.000Z" };

  const results = await Promise.all([1, 2, 3].map(() => lib.finalize.finalizeGeneration({ generationId: submitted.generationId })));
  assert.equal(results.filter((r) => r.transitioned).length, 1, "one completion");
  const stored = await doc(submitted.generationId);
  assert.equal(stored.status, "completed");
  const [output] = stored.outputs;
  const key = `u/${ALICE}/${submitted.generationId}/0.png`;
  assert.equal(output.url, `${APP}/media/${key}`);
  assert.equal(output.r2Key, key);
  assert.equal(output.sourceUrl, `${CDN}/out/a.png`, "the platform URL is kept");
  assert.deepEqual([output.width, output.height, output.contentType], [1, 1, "image/png"]);
  assert.ok(output.copiedAt instanceof Date);
  assert.equal(stored.expiresAt.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.ok((await stat(join(h.media, ".data", "media", ...key.split("/")))).size > 0);
  assert.equal(hf.cdnHits.length, 1, "copied once despite three finalizers");
});

test("webhook: completion is acknowledged at once and the copy runs deferred", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const submitted = await submit(videoPlane());
  Object.assign(hf.jobs.get(submitted.requestId), { status: "completed", media: { video: { url: `${CDN}/out/v.mp4` } } });
  const deferred = [];
  // The payload is never trusted: its URL is not the one that gets copied.
  const envelope = { request_id: submitted.requestId, status: "completed", error: null, payload: { video: { url: "https://evil.example.com/x.mp4" } } };
  const response = await lib.webhook.handleHiggsfieldWebhook(webhookRequest(submitted.generationId, envelope), { defer: (task) => deferred.push(task) });
  assert.equal(response.status, 200);
  assert.equal((await doc(submitted.generationId)).status, "in_progress", "not completed before the copy");
  assert.equal(deferred.length, 1);
  await Promise.all(deferred.map((task) => task()));
  const stored = await doc(submitted.generationId);
  assert.equal(stored.status, "completed");
  assert.equal(stored.outputs[0].url, `${APP}/media/u/${ALICE}/${submitted.generationId}/0.mp4`);
  assert.deepEqual([stored.outputs[0].width, stored.outputs[0].height, stored.outputs[0].durationSec], [1280, 720, 5]);
  assert.ok(!hf.cdnHits.some((path) => path.includes("evil")));
});

test("webhook: a bad token is 404, a request id mismatch 400, a broken body 400, our outage 503", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  const submitted = await submit();
  const defer = () => {};
  const envelope = { request_id: submitted.requestId, status: "completed", error: null, payload: {} };
  assert.equal((await lib.webhook.handleHiggsfieldWebhook(webhookRequest(submitted.generationId, envelope, "0".repeat(64)), { defer })).status, 404);
  assert.equal((await lib.webhook.handleHiggsfieldWebhook(webhookRequest(submitted.generationId, { ...envelope, request_id: "req-other" }), { defer })).status, 400);
  assert.equal((await lib.webhook.handleHiggsfieldWebhook(webhookRequest(submitted.generationId, { status: "completed" }), { defer })).status, 400);
  // Higgsfield's status endpoint is down: 503, and the event stays unprocessed for the retry.
  hf.jobs.get(submitted.requestId).status = "completed";
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("fetch failed"); });
  const down = await lib.webhook.handleHiggsfieldWebhook(webhookRequest(submitted.generationId, envelope), { defer, finalize: { client: await instantClient() } });
  assert.equal(down.status, 503);
  const event = await h.collections.hfWebhookEvents.findOne({ requestId: submitted.requestId });
  assert.equal(event.processedAt, undefined);
});

test("copies: a failed output is retried, and past the grace period the run completes on platform URLs", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  const submitted = await submit();
  Object.assign(hf.jobs.get(submitted.requestId), { status: "completed", media: { images: [{ url: `${CDN}/p/0.png` }, { url: `${CDN}/p/1.png` }] } });
  hf.cdnFail.add("/p/1.png");
  let result = await lib.finalize.finalizeGeneration({ generationId: submitted.generationId });
  assert.equal(result.status, "in_progress");
  let stored = await doc(submitted.generationId);
  assert.ok(stored.outputs[0].copiedAt);
  assert.equal(stored.outputs[1].copiedAt, undefined);
  assert.equal(stored.outputs[1].copyAttempts, 1);

  const late = new Date(Date.now() + lib.config.COPY_GRACE_MS + 1000);
  const copy = await lib.outputs.copyOutputs(submitted.generationId, { now: () => late });
  assert.equal(copy.status, "completed");
  stored = await doc(submitted.generationId);
  assert.equal(stored.copyPending, true);
  assert.equal(stored.outputs[1].url, `${CDN}/p/1.png`, "the platform URL until our copy lands");
  assert.equal(stored.outputs[0].url, `${APP}/media/u/${ALICE}/${submitted.generationId}/0.png`);

  // The failed round backs off: the next retry is a minute later.
  assert.equal(stored.copyRetries, 1);
  assert.equal(stored.nextCopyAt.getTime(), late.getTime() + 60_000);
  hf.cdnFail.delete("/p/1.png");
  const client = await instantClient();
  assert.equal((await lib.reconcile.reconcile({ client, now: () => new Date(late.getTime() + 30_000) })).copied, 0, "not due yet");
  const summary = await lib.reconcile.reconcile({ client, now: () => new Date(late.getTime() + 61_000) });
  assert.equal(summary.copied, 1);
  stored = await doc(submitted.generationId);
  assert.equal(stored.copyPending, undefined);
  assert.equal(stored.outputs[1].url, `${APP}/media/u/${ALICE}/${submitted.generationId}/1.png`);
  result = await lib.finalize.finalizeGeneration({ generationId: submitted.generationId });
  assert.equal(result.transitioned, false);
});

// Review minor 4: one 404 ("not found or another account") is not proof.
test("finalize: failed carries the platform's reason; a request Higgsfield lost is refunded once its 404 persists", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  price(2);
  const failed = await submit();
  Object.assign(hf.jobs.get(failed.requestId), { status: "failed", error: "Generation failed" });
  await lib.finalize.finalizeGeneration({ requestId: failed.requestId });
  assert.equal((await doc(failed.generationId)).error, "Generation failed. Credits refunded.");

  // A 404 that clears again: the streak resets.
  const flaky = await submit();
  const job = hf.jobs.get(flaky.requestId);
  hf.jobs.delete(flaky.requestId);
  assert.equal((await lib.finalize.finalizeGeneration({ requestId: flaky.requestId })).notFound, true);
  assert.equal((await doc(flaky.generationId)).hfNotFound.count, 1);
  hf.jobs.set(flaky.requestId, job);
  await lib.finalize.finalizeGeneration({ requestId: flaky.requestId });
  assert.equal((await doc(flaky.generationId)).hfNotFound, undefined);

  const lost = await submit();
  hf.jobs.delete(lost.requestId);
  const t0 = Date.now();
  for (const [count, minutes] of [[1, 0], [2, 1], [3, 2]]) {
    const result = await lib.finalize.finalizeGeneration({ requestId: lost.requestId }, { now: () => new Date(t0 + minutes * 60_000) });
    assert.deepEqual([result.status, result.notFound, result.transitioned], ["queued", true, false], `look ${count}`);
    assert.equal((await doc(lost.generationId)).hfNotFound.count, count);
  }
  // Seen on more than 3 looks, over 3 minutes: lost.
  const result = await lib.finalize.finalizeGeneration({ requestId: lost.requestId }, { now: () => new Date(t0 + 3 * 60_000) });
  assert.deepEqual([result.status, result.transitioned], ["failed", true]);
  assert.match((await doc(lost.generationId)).error, /lost this request\. Credits refunded\./);
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 98, "only the flaky run stays charged");
});

// ---------------------------------------------------------------- reconciler

// Review finding B (decision 13.26): the 15-minute rule never refunds and
// discards work Higgsfield is doing or has done.
test("reconciler: stale runs are re-fetched; past 15 minutes a queued run is canceled and refunded, a running one keeps generating until the 45-minute hard cap", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const errors = t.mock.method(console, "error", () => {});
  price(5);
  const stale = await submit(imagePlane("stale"));
  const queued = await submit(imagePlane("queued"));
  const running = await submit(imagePlane("running"));
  Object.assign(hf.jobs.get(stale.requestId), { status: "completed", media: { images: [{ url: `${CDN}/s/0.png` }] } });
  hf.jobs.get(running.requestId).status = "in_progress";
  await h.collections.generations.updateMany({ userId: ALICE }, { $set: { status: "in_progress" } });
  await h.collections.generations.updateOne({ _id: queued.generationId }, { $set: { status: "queued" } });
  const client = await instantClient();

  // 4 minutes later, with webhooks on (3-minute threshold): every run is re-fetched once.
  const four = new Date(Date.now() + 4 * 60_000);
  const first = await lib.reconcile.reconcile({ client, now: () => four });
  assert.equal(first.finalized, 1);
  assert.equal((await doc(stale.generationId)).status, "completed");
  assert.equal((await doc(running.generationId)).status, "in_progress");

  // 16 minutes: the queued run is canceled at Higgsfield (free), then failed
  // and refunded. The running one is Higgsfield's work in progress: kept.
  const sixteen = new Date(Date.now() + 16 * 60_000);
  await h.collections.generations.updateMany({ status: { $ne: "completed" } }, { $set: { createdAt: new Date(Date.now() - 16 * 60_000) } });
  const second = await lib.reconcile.reconcile({ client, now: () => sixteen });
  assert.equal(second.timedOut, 1);
  assert.deepEqual(hf.cancels, [queued.requestId]);
  const canceled = await doc(queued.generationId);
  assert.deepEqual([canceled.status, canceled.hfStatus], ["failed", "canceled"]);
  assert.equal(canceled.error, "The generation took too long and was stopped. Credits refunded.");
  assert.equal((await doc(running.generationId)).status, "in_progress");
  const tile = await (await lib.statusRoute.GET(new Request(`${APP}/api/generations/status?ids=${running.generationId}`))).json();
  assert.equal(tile.items[0].status, "in_progress", "the tile keeps generating");
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 90);

  // 46 minutes after creation, still running: the hard cap fails and
  // refunds it, and the operator hears about it (Higgsfield may bill it).
  await h.collections.generations.updateOne({ _id: running.generationId }, { $set: { createdAt: new Date(Date.now() - 46 * 60_000) } });
  const fortySix = new Date(Date.now() + 46 * 60_000);
  const third = await lib.reconcile.reconcile({ client, now: () => fortySix });
  assert.equal(third.timedOut, 1);
  const capped = await doc(running.generationId);
  assert.equal(capped.status, "failed");
  assert.equal(capped.error, "The generation took too long and was stopped. Credits refunded.");
  assert.ok(errors.mock.calls.some((call) => call.arguments[0] === "[reconcile][alert] generation reached the hard cap" && call.arguments[1].requestId === running.requestId));
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 95, "only the completed run stays charged");
  const fourth = await lib.reconcile.reconcile({ client, now: () => fortySix });
  assert.deepEqual([fourth.timedOut, fourth.finalized, fourth.refunded], [0, 0, 0], "idempotent");
});

test("cron route: only the Bearer CRON_SECRET runs a tick", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  fakeHiggsfield(t);
  const call = (auth) => lib.cronRoute.GET(new Request(`${APP}/api/cron/reconcile`, { headers: auth ? { Authorization: auth } : {} }));
  delete process.env.CRON_SECRET;
  h.resetEnv();
  assert.equal((await call("Bearer x")).status, 404);
  process.env.CRON_SECRET = "cron-secret-0123456789abcdefghijklmnop";
  h.resetEnv();
  t.after(() => { delete process.env.CRON_SECRET; h.resetEnv(); });
  assert.equal((await call()).status, 401);
  assert.equal((await call("Bearer wrong")).status, 401);
  const ok = await call("Bearer cron-secret-0123456789abcdefghijklmnop");
  assert.equal(ok.status, 200);
  assert.deepEqual(Object.keys(await ok.json()).sort(), ["copied", "errors", "finalized", "ok", "purged", "refunded", "resubmitted", "timedOut"]);
});

// ---------------------------------------------------------------- status route

test("status route: DB only, the caller's own ids only, storage URLs only once completed", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const mine = await submit();
  const theirs = await submit(imagePlane(), BOB);
  Object.assign(hf.jobs.get(mine.requestId), { status: "completed", media: { images: [{ url: `${CDN}/m/0.png` }] } });
  const get = (ids) => lib.statusRoute.GET(new Request(`${APP}/api/generations/status?ids=${ids}`));

  const calls = hf.statuses.length;
  let response = await get(mine.generationId);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { items: [{ id: mine.generationId, status: "queued", outputs: [], error: null }], notFound: [] });
  assert.equal(hf.statuses.length, calls, "never asks Higgsfield");

  as(BOB);
  response = await get(mine.generationId);
  assert.equal(response.status, 404, "another user's id reads as missing");
  assert.deepEqual((await response.json()).items, []);
  response = await get(`${theirs.generationId},${mine.generationId}`);
  assert.deepEqual(await response.json(), { items: [{ id: theirs.generationId, status: "queued", outputs: [], error: null }], notFound: [mine.generationId] });

  as(ALICE);
  await lib.finalize.finalizeGeneration({ generationId: mine.generationId });
  const body = await (await get(mine.generationId)).json();
  assert.deepEqual(body.items[0].outputs, [{ kind: "image", url: `${APP}/media/u/${ALICE}/${mine.generationId}/0.png`, width: 1, height: 1 }]);

  assert.equal((await get("not-a-uuid")).status, 400);
  assert.equal((await get(Array.from({ length: 51 }, () => crypto.randomUUID()).join(","))).status, 400);
  as(null);
  assert.equal((await get(mine.generationId)).status, 401);
});

// ---------------------------------------------------------------- cancel, delete

test("cancel: 202 cancels and refunds; 400 says already started and keeps tracking; unsent runs can't be canceled yet", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  price(3);
  const queued = await submit();
  const canceled = unwrapOk(await lib.actions.cancelGeneration({ id: queued.generationId }));
  assert.deepEqual(canceled, { id: queued.generationId, status: "canceled", error: "Canceled. Credits refunded." });
  assert.deepEqual(hf.cancels, [queued.requestId]);
  assert.equal((await balance(h.collections, h.ObjectId, ALICE)).topup, 100);
  assert.deepEqual(await lib.actions.cancelGeneration({ id: queued.generationId }), { ok: false, error: "This generation has already finished." });

  const started = await submit();
  hf.cancelStatus = 400;
  assert.deepEqual(await lib.actions.cancelGeneration({ id: started.generationId }), { ok: false, error: "This generation has already started and can't be canceled." });
  assert.equal((await doc(started.generationId)).status, "in_progress");

  hf.plan.push("network", "network", "network", "network");
  const unsent = await submit();
  assert.deepEqual(await lib.actions.cancelGeneration({ id: unsent.generationId }), { ok: false, error: "This generation is still being sent, so it can't be canceled yet. Try again in a moment." });

  as(BOB);
  assert.deepEqual(await lib.actions.cancelGeneration({ id: started.generationId }), { ok: false, error: "Generation not found." });
});

test("delete: a finished run's stored outputs and platform data are removed", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const submitted = await submit();
  Object.assign(hf.jobs.get(submitted.requestId), { status: "completed", media: { images: [{ url: `${CDN}/d/0.png` }] } });
  await lib.finalize.finalizeGeneration({ generationId: submitted.generationId });
  const file = join(h.media, ".data", "media", "u", ALICE, submitted.generationId, "0.png");
  assert.ok(await readFile(file));
  as(BOB);
  assert.deepEqual(await lib.library.deleteGeneration(submitted.generationId), { ok: false, error: "Generation not found." });
  as(ALICE);
  unwrapOk(await lib.library.deleteGeneration(submitted.generationId));
  await assert.rejects(stat(file), { code: "ENOENT" });
  assert.deepEqual(hf.deletes, [submitted.requestId]);
  const stored = await doc(submitted.generationId);
  assert.ok(stored.deletedAt && stored.purgedAt);
  assert.equal(stored.purgePending, undefined);
});

test("refresh: a user's re-check finalizes from Higgsfield and answers in the status shape", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  const submitted = await submit();
  hf.jobs.get(submitted.requestId).status = "in_progress";
  const item = unwrapOk(await lib.actions.refreshGeneration({ id: submitted.generationId }));
  assert.deepEqual(item, { id: submitted.generationId, status: "in_progress", outputs: [], error: null });
  as(BOB);
  assert.deepEqual(await lib.actions.refreshGeneration({ id: submitted.generationId }), { ok: false, error: "Generation not found." });
});
