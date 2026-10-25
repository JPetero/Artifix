import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { APP, PNG, SLOW, as, fakeHiggsfield, newUser, startHarness, unwrapOk, videoPlane } from "./generation-harness.mjs";

// Signed-in flows against a real MongoDB replica set with Higgsfield faked:
// uploads (storage presign → PUT → recordUpload → model input), ownership of
// media URLs, cancel and delete rules, the history index and the per-user
// rate limits.
const ALICE = "64b000000000000000000001";
const BOB = "64b000000000000000000002";
const CAROL = "64b000000000000000000003";
const DAVE = "64b000000000000000000004";

let h;
let library;
let generation;
let uploadRoute;
let mediaRoute;
let statusRoute;
let collections;

before(async () => {
  h = await startHarness("artifix-test-owned");
  if (h.skip) return;
  ({ collections } = h);
  for (const id of [ALICE, BOB, CAROL, DAVE]) await newUser(collections, h.ObjectId, id);
  library = await import("../lib/studio/actions.ts");
  generation = await import("../generation/actions.ts");
  uploadRoute = await import("../app/api/upload/route.ts");
  mediaRoute = await import("../app/media/[...key]/route.ts");
  statusRoute = await import("../app/api/generations/status/route.ts");
}, SLOW);

after(async () => {
  if (h && !h.skip) await h.stop();
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

function reference(url) {
  return { reference: [{ id: url, url, role: "reference", kind: "image" }] };
}

function stored(overrides = {}) {
  const now = new Date();
  return {
    _id: crypto.randomUUID(), userId: ALICE, surface: "video", modelId: "seedance-2.5", modelPath: "bytedance/seedance-2.5/text-to-video",
    prompt: "p", settings: {}, media: [], status: "completed", cost: 0, outputs: [], isPublic: false, createdAt: now, updatedAt: now, ...overrides,
  };
}

async function issueTicket(bytes = PNG.length, contentType = "image/png") {
  const response = await uploadRoute.POST(new Request(`${APP}/api/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: APP },
    body: JSON.stringify({ contentType, bytes }),
  }));
  return response;
}

/** The browser's PUT, against the development media route. */
async function put(ticket, body = PNG, headers = ticket.upload_headers) {
  const url = new URL(ticket.upload_url);
  const key = url.pathname.replace(/^\/media\//, "").split("/");
  return mediaRoute.PUT(
    new Request(ticket.upload_url, { method: "PUT", headers: { ...headers, "Content-Length": String(body.length) }, body }),
    { params: Promise.resolve({ key }) }
  );
}

test("an upload is a storage presign, a PUT and a record, and only then a model input", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  as(ALICE);
  const response = await issueTicket();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const ticket = await response.json();
  assert.match(ticket.public_url, new RegExp(`^${APP}/media/u/${ALICE}/uploads/[0-9a-f-]{36}\\.png$`));
  assert.ok(ticket.upload_url.startsWith(`${ticket.public_url}?exp=`));
  assert.deepEqual(ticket.upload_headers, { "Content-Type": "image/png" });
  const pending = await collections.uploads.findOne({ userId: ALICE, publicUrl: ticket.public_url });
  assert.equal(pending.status, "pending");
  assert.equal(pending.bytes, PNG.length);
  assert.ok(pending.key.endsWith(".png"));
  assert.deepEqual(unwrapOk(await library.listUploads()), [], "pending rows are not library items");

  const record = { publicUrl: ticket.public_url, kind: "image", contentType: "image/png", bytes: PNG.length, name: "ref.png" };
  // Before the PUT landed, the record is refused.
  assert.deepEqual(await library.recordUpload(record), { ok: false, error: "This upload was not found. Upload the file again." });
  // The PUT must match the signed type and size.
  assert.equal((await put(ticket, PNG, { "Content-Type": "image/jpeg" })).status, 403);
  assert.equal((await put(ticket, Buffer.concat([PNG, PNG]))).status, 403);
  assert.equal((await put(ticket)).status, 200);
  const served = await mediaRoute.GET(new Request(ticket.public_url), { params: Promise.resolve({ key: pending.key.split("/") }) });
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);

  // Another user cannot claim Alice's ticket; a different size or type is refused.
  as(BOB);
  assert.equal((await library.recordUpload(record)).ok, false);
  as(ALICE);
  assert.equal((await library.recordUpload({ ...record, bytes: PNG.length + 1 })).ok, false);
  assert.equal((await library.recordUpload({ ...record, contentType: "image/jpeg" })).ok, false);
  assert.match((await library.recordUpload({ ...record, bytes: 11 * 1024 * 1024 })).error, /too large/);

  const item = unwrapOk(await library.recordUpload(record));
  assert.equal(item.src, ticket.public_url);
  const done = await collections.uploads.findOne({ _id: pending._id });
  assert.equal(done.status, "complete");
  assert.equal(done.expiresAt, undefined);
  assert.equal(unwrapOk(await library.recordUpload(record)).src, ticket.public_url, "a replay answers with the stored item");
  assert.deepEqual(unwrapOk(await library.listUploads()).map((i) => i.src), [ticket.public_url]);

  // The recorded upload is accepted as a model input (decision 8.3).
  const submitted = unwrapOk(await generation.submitGeneration(videoPlane("ref", reference(ticket.public_url))));
  assert.equal(submitted.status, "queued");
  // Higgsfield cannot reach the development store, so the server re-hosted the
  // file through the platform upload URL (lib/higgsfield/inputs.ts); the
  // library keeps our own URL.
  const sent = hf.submits.at(-1).body;
  assert.ok(!sent.includes(ticket.public_url));
  assert.match(sent, /https:\/\/hf-uploads\.test\/public\/\d+/);
  assert.deepEqual(hf.uploads.map((u) => [u.method, u.headers["x-amz-tagging"]]), [["PUT", "retention=temporary"]]);
  const doc = await collections.generations.findOne({ _id: submitted.generationId });
  assert.deepEqual(doc.media.map((m) => m.url), [ticket.public_url]);
});

test("upload tickets are refused for bad types, sizes and origins", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(ALICE);
  assert.equal((await issueTicket(0)).status, 400);
  const big = await issueTicket(11 * 1024 * 1024);
  assert.equal(big.status, 400);
  assert.match((await big.json()).error, /too large/);
  assert.equal((await issueTicket(10, "image/svg+xml")).status, 400);
  const cross = await uploadRoute.POST(new Request(`${APP}/api/upload`, { method: "POST", headers: { Origin: "https://evil.example.com" }, body: "{}" }));
  assert.equal(cross.status, 403);
});

test("submitGeneration sends only media the user owns", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  as(ALICE);
  const output = "https://cdn.example.com/alice-output.png";
  await collections.generations.insertOne(stored({ outputs: [{ kind: "image", url: output }] }));
  await collections.generations.insertOne(stored({ userId: BOB, outputs: [{ kind: "image", url: "https://cdn.example.com/bob.png" }] }));
  const notOwned = { ok: false, error: "A reference is no longer in your library. Remove it and add it again." };

  for (const url of ["https://evil.example.com/x.png", "http://cdn.example.com/alice-output.png", "https://cdn.example.com/bob.png", "http://169.254.169.254/latest", `${APP}/media/u/${BOB}/uploads/x.png`]) {
    assert.deepEqual(await generation.submitGeneration(videoPlane("x", reference(url))), notOwned, url);
  }
  assert.equal(hf.submits.length, 0, "nothing reached Higgsfield");
  assert.equal(await collections.generations.countDocuments({ userId: ALICE, status: "pending_submit" }), 0, "nothing was recorded");

  const submitted = unwrapOk(await generation.submitGeneration(videoPlane("x", reference(output))));
  const doc = await collections.generations.findOne({ _id: submitted.generationId });
  assert.equal(doc.status, "queued");
  assert.deepEqual(doc.media.map((m) => m.url), [output]);
  assert.ok(hf.submits.at(-1).body.includes(output));
});

test("cancel refuses a run that already finished, so a completed tile is never relabelled", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  as(ALICE);
  const done = stored({ hfRequestId: "req-done", status: "completed", outputs: [{ kind: "video", url: "https://cdn.example.com/v.mp4" }] });
  const live = stored({ hfRequestId: "req-live", status: "queued" });
  await collections.generations.insertMany([done, live]);
  hf.jobs.set("req-live", { status: "queued" });

  assert.deepEqual(await generation.cancelGeneration({ id: done._id }), { ok: false, error: "This generation has already finished." });
  assert.equal(hf.cancels.length, 0);
  assert.deepEqual(unwrapOk(await generation.cancelGeneration({ id: live._id })), { id: live._id, status: "canceled", error: "Canceled" });
  assert.equal((await collections.generations.findOne({ _id: live._id })).status, "canceled");
  as(BOB);
  assert.deepEqual(await generation.cancelGeneration({ id: live._id }), { ok: false, error: "Generation not found." });
  assert.deepEqual(await generation.cancelGeneration({ id: "not-a-uuid" }), { ok: false, error: "Invalid generation request. Reload and try again." });
});

test("delete soft-deletes finished runs and refuses runs still tracked at Higgsfield", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  as(ALICE);
  const finished = stored({ hfRequestId: "req-del", status: "failed", error: "x" });
  await collections.generations.insertOne(finished);
  for (const status of ["pending_submit", "queued", "in_progress"]) {
    const doc = stored({ status });
    await collections.generations.insertOne(doc);
    assert.deepEqual(await library.deleteGeneration(doc._id), { ok: false, error: "This generation is still being processed. Try again once it finishes." }, status);
  }
  as(BOB);
  assert.deepEqual(await library.deleteGeneration(finished._id), { ok: false, error: "Generation not found." });
  as(ALICE);
  assert.deepEqual(await library.deleteGeneration(finished._id), { ok: true, data: null });
  const kept = await collections.generations.findOne({ _id: finished._id });
  assert.ok(kept.deletedAt instanceof Date, "kept for billing and audit");
  assert.equal(kept.hfRequestId, "req-del");
  assert.ok(kept.purgedAt instanceof Date);
  assert.deepEqual(hf.deletes, ["req-del"], "platform data deleted (decision 8.8)");
  const page = unwrapOk(await library.listGenerations());
  assert.ok(!page.records.some((r) => r.id === finished._id), "hidden from history");
  assert.deepEqual(await library.deleteGeneration(finished._id), { ok: false, error: "Generation not found." });
});

test("a history page is an index walk, with no in-memory sort", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const plan = await collections.generations
    .find({ userId: ALICE, deletedAt: { $exists: false }, surface: { $in: ["image", "video"] } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(61)
    .explain();
  const stages = JSON.stringify(plan.queryPlanner.winningPlan);
  assert.ok(stages.includes("user_recent"), stages);
  assert.ok(!stages.includes('"SORT"'), stages);
});

test("submits, status polls and upload tickets are rate-limited per user", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const hf = fakeHiggsfield(t);
  t.mock.method(console, "error", () => {});
  const { consumeRateLimit, USER_RATE_LIMITS } = await import("../lib/rate-limit.ts");
  const use = async (rule, userId) => {
    for (let n = 0; n < rule.limit; n++) await consumeRateLimit(rule, userId);
  };

  // Submits: over the limit nothing is recorded or sent; others are unaffected.
  await use(USER_RATE_LIMITS.submit, CAROL);
  as(CAROL);
  const before = hf.submits.length;
  assert.deepEqual(await generation.submitGeneration(videoPlane()), {
    ok: false,
    error: "You're starting generations too quickly. Wait a minute and try again.",
  });
  assert.equal(hf.submits.length, before, "nothing reached Higgsfield");
  assert.equal(await collections.generations.countDocuments({ userId: CAROL }), 0);
  as(DAVE);
  unwrapOk(await generation.submitGeneration(videoPlane()));
  assert.equal(hf.submits.length, before + 1, "another user's submit reaches Higgsfield");

  // Status polls: over the limit the route answers 429 (and never asks Higgsfield anyway).
  const doc = stored({ userId: CAROL, hfRequestId: "req-carol", status: "queued" });
  await collections.generations.insertOne(doc);
  await use(USER_RATE_LIMITS.status, CAROL);
  as(CAROL);
  const polled = hf.statuses.length;
  const limited = await statusRoute.GET(new Request(`${APP}/api/generations/status?ids=${doc._id}`));
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.equal(hf.statuses.length, polled, "no platform status call");

  // Upload tickets: 429 with the template's copy, before any storage work.
  await use(USER_RATE_LIMITS.uploadMinute, CAROL);
  const response = await issueTicket();
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: "Too many uploads right now. Wait a moment and try again." });
  assert.equal(await collections.uploads.countDocuments({ userId: CAROL }), 0);
  assert.equal(USER_RATE_LIMITS.uploadHour.windowMs, 3_600_000);
});
