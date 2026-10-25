import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

import { APP, SLOW, as, newUser, startHarness } from "./generation-harness.mjs";

// Community (brief §9, §10, decision 6.14) and the library's bulk actions
// (brief §9 /assets, /projects/[id]) against a real MongoDB: publishing
// rules, ownership (another user's id is "not found"), public reads that
// only ever show published items, cursor pagination, reports and their
// rate limit, and moveToProject / bulk delete / bulk publish / uploads.
const ALICE = "64c000000000000000000001";
const BOB = "64c000000000000000000002";

let h;
let collections;
let community;
let read;
let library;
let publish;

before(async () => {
  h = await startHarness("artifix-test-community");
  if (h.skip) return;
  ({ collections } = h);
  for (const id of [ALICE, BOB]) await newUser(collections, h.ObjectId, id);
  community = await import("../lib/community/actions.ts");
  read = await import("../lib/community/read.ts");
  library = await import("../lib/library/actions.ts");
  publish = await import("../lib/community/publish.ts");
}, SLOW);

after(async () => {
  if (h && !h.skip) await h.stop();
});

beforeEach(async () => {
  if (!h || h.skip) return;
  await collections.generations.deleteMany({});
  await collections.reports.deleteMany({});
  await collections.rateLimits.deleteMany({});
  await collections.projects.deleteMany({});
  await collections.uploads.deleteMany({});
  as(null);
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

let clock = Date.parse("2026-10-01T00:00:00Z");
function output(userId, id, n = 0, kind = "image") {
  const ext = kind === "video" ? "mp4" : "png";
  const key = `u/${userId}/${id}/${n}.${ext}`;
  return { kind, url: `${APP}/media/${key}`, r2Key: key, width: 1024, height: 768, copiedAt: new Date() };
}
async function generation(overrides = {}) {
  const id = overrides._id ?? crypto.randomUUID();
  const userId = overrides.userId ?? ALICE;
  const kind = overrides.surface === "video" ? "video" : "image";
  const createdAt = new Date((clock += 1000));
  const doc = {
    _id: id, userId, surface: "image", modelId: "soul-2", modelPath: "higgsfield-ai/soul/v2/text-to-image",
    prompt: `secret prompt ${id.slice(0, 4)}`, settings: { aspectRatio: "4:3" }, media: [], status: "completed", cost: 0,
    outputs: [output(userId, id, 0, kind)], isPublic: false, createdAt, updatedAt: createdAt, ...overrides,
  };
  await collections.generations.insertOne(doc);
  return doc;
}

test("publishing follows the rules: own, completed, copied to storage, never nsfw/failed/canceled", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const ok = await generation();
  const blocked = await generation({ status: "nsfw", outputs: [] });
  const failed = await generation({ status: "failed", outputs: [] });
  const canceled = await generation({ status: "canceled", outputs: [] });
  const running = await generation({ status: "in_progress", outputs: [] });
  const saving = await generation({ copyPending: true });
  const notCopied = await generation({ outputs: [{ kind: "image", url: "https://cdn.test/a.png" }] });
  const gone = await generation({ outputs: [{ ...output(ALICE, "x"), unavailable: true }] });
  const audio = await generation({ surface: "audio", outputs: [{ kind: "audio", url: `${APP}/media/u/${ALICE}/a/0.mp3`, r2Key: `u/${ALICE}/a/0.mp3` }] });
  const deleted = await generation({ deletedAt: new Date() });
  const bobs = await generation({ userId: BOB });

  assert.deepEqual(await community.publishGeneration({ id: ok._id }), { ok: false, error: "Sign in to publish to Community." });
  as(ALICE);
  assert.deepEqual(await community.publishGeneration({ id: "nope" }), { ok: false, error: "Invalid id." });
  assert.deepEqual(await community.publishGeneration({ id: ok._id }), { ok: true });
  const published = await collections.generations.findOne({ _id: ok._id });
  assert.equal(published.isPublic, true);
  assert.ok(published.publishedAt instanceof Date);
  // Idempotent: publishing again keeps the original publishedAt.
  assert.deepEqual(await community.publishGeneration({ id: ok._id }), { ok: true });
  assert.equal((await collections.generations.findOne({ _id: ok._id })).publishedAt.getTime(), published.publishedAt.getTime());

  const expect = [
    [blocked, /content filter/], [failed, /Only finished/], [canceled, /Only finished/], [running, /still running/],
    [saving, /still being saved/], [notCopied, /still being saved/], [gone, /no longer available/], [audio, /Audio/],
    [deleted, /^Generation not found\.$/], [bobs, /^Generation not found\.$/],
  ];
  for (const [doc, message] of expect) {
    const result = await community.publishGeneration({ id: doc._id });
    assert.equal(result.ok, false, doc.status);
    assert.match(result.error, message);
    assert.equal((await collections.generations.findOne({ _id: doc._id })).isPublic, false);
  }

  // Unpublish clears the flag and the date; another user's id is not found.
  as(BOB);
  assert.deepEqual(await community.unpublishGeneration({ id: ok._id }), { ok: false, error: "Generation not found." });
  as(ALICE);
  assert.deepEqual(await community.unpublishGeneration({ id: ok._id }), { ok: true });
  const after = await collections.generations.findOne({ _id: ok._id });
  assert.equal(after.isPublic, false);
  assert.equal(after.publishedAt, undefined);
});

test("public reads show published, non-deleted items only, with anonymized authors", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const doc = await generation({ prompt: "A lighthouse at dusk", presetId: "nope-effect" });
  const hidden = await generation({ prompt: "private words" });
  as(ALICE);
  assert.equal(await read.getPublicGeneration(doc._id), null, "not published yet");
  assert.deepEqual(await community.publishGeneration({ id: doc._id }), { ok: true });

  const page = await read.getPublicGeneration(doc._id, null);
  assert.equal(page.prompt, "A lighthouse at dusk");
  assert.equal(page.modelId, "soul-2");
  assert.equal(page.isOwner, false);
  assert.equal(page.recreateHref, `/image?model=soul-2&recreate=${doc._id}`);
  assert.equal(page.preset, undefined, "an unknown effect is not linked");
  assert.match(page.author.handle, /^creator-[0-9a-f]{6}$/);
  assert.equal(page.author.initial, "6", "the first character of the stored address");
  assert.ok(!JSON.stringify(page).includes("@example.com"), "no email leaves the server");
  // Media URLs carry the storage key (u/<userId>/…); nothing else names the owner.
  assert.ok(!JSON.stringify({ ...page, cover: null, outputs: null }).includes(ALICE), "no user id outside the media URLs");
  assert.equal((await read.getPublicGeneration(doc._id, ALICE)).isOwner, true);
  assert.equal(await read.getPublicGeneration(hidden._id), null, "a private prompt is never public");
  assert.equal(await read.getPublicGeneration("not-a-uuid"), null);

  // Deleted, or media no longer in storage: gone from the public page.
  await collections.generations.updateOne({ _id: doc._id }, { $set: { deletedAt: new Date() } });
  assert.equal(await read.getPublicGeneration(doc._id), null);
  await collections.generations.updateOne({ _id: doc._id }, { $unset: { deletedAt: "" }, $set: { "outputs.0.unavailable": true } });
  assert.equal(await read.getPublicGeneration(doc._id), null);
  const feed = await read.listCommunityFeed();
  assert.deepEqual(feed.items, []);
});

test("the community feed pages 24 at a time by cursor and filters by kind", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const base = Date.parse("2026-10-10T00:00:00Z");
  const ids = [];
  for (let n = 0; n < 30; n++) {
    const doc = await generation({
      userId: n % 2 ? BOB : ALICE,
      surface: n % 3 === 0 ? "video" : "image",
      isPublic: true,
      // Two items share a timestamp: the _id tie-break keeps them apart.
      publishedAt: new Date(base + Math.min(n, 28) * 60_000),
    });
    ids.push(doc._id);
  }
  await generation({ isPublic: false });
  await generation({ isPublic: true, publishedAt: new Date(base), deletedAt: new Date() });
  await generation({ isPublic: true, publishedAt: new Date(base), status: "failed", outputs: [] });

  const first = await read.listCommunityFeed();
  assert.equal(first.items.length, 24);
  assert.ok(first.nextCursor);
  const second = await read.listCommunityFeed({ cursor: first.nextCursor });
  assert.equal(second.items.length, 6);
  assert.equal(second.nextCursor, null);
  const seen = [...first.items, ...second.items].map((item) => item.id);
  assert.equal(new Set(seen).size, 30, "no item twice, none skipped");
  assert.deepEqual(new Set(seen), new Set(ids));
  const times = [...first.items, ...second.items].map((item) => item.publishedAt);
  assert.deepEqual(times, [...times].sort((a, b) => b - a), "newest first");

  const videos = await read.listCommunityFeed({ kind: "video", limit: 48 });
  assert.equal(videos.items.length, 10);
  assert.ok(videos.items.every((item) => item.surface === "video" && item.cover.kind === "video"));

  // The action is public (signed out) and validates the cursor.
  as(null);
  const action = await community.loadCommunityPage({ cursor: first.nextCursor, kind: "all" });
  assert.equal(action.ok, true);
  assert.equal(action.data.items.length, 6);
  assert.deepEqual(await community.loadCommunityPage({ cursor: "../x" }), { ok: false, error: "Invalid cursor." });
  assert.deepEqual(await community.loadCommunityPage({ kind: "audio" }), { ok: false, error: "Invalid kind." });
});

test("reports are signed-in, only on published items, one open report per reporter, and rate limited", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const doc = await generation({ isPublic: true, publishedAt: new Date() });
  const hidden = await generation();
  const input = { id: doc._id, reason: "spam", note: "  looks like an ad  " };
  assert.deepEqual(await community.reportGeneration(input), { ok: false, error: "Sign in to report a generation." });
  as(ALICE);
  assert.deepEqual(await community.reportGeneration(input), { ok: false, error: "You can't report your own generation." });
  as(BOB);
  assert.deepEqual(await community.reportGeneration({ ...input, reason: "rude" }), { ok: false, error: "Invalid reason." });
  assert.deepEqual(await community.reportGeneration({ ...input, id: hidden._id }), { ok: false, error: "Generation not found." });
  assert.deepEqual(await community.reportGeneration(input), { ok: true });
  assert.deepEqual(await community.reportGeneration({ id: doc._id, reason: "copyright" }), { ok: true });
  const reports = await collections.reports.find({}).toArray();
  assert.equal(reports.length, 1, "reporting again updates the open report");
  assert.equal(reports[0].reason, "copyright");
  assert.equal(reports[0].note, undefined);
  assert.equal(reports[0].reporterId, BOB);
  assert.equal(reports[0].ownerId, ALICE);
  assert.ok(reports[0].createdAt instanceof Date);

  // Admin unpublish takes it down and closes the reports.
  assert.equal(await publish.adminUnpublish(doc._id, "admin-1"), true);
  assert.equal(await read.getPublicGeneration(doc._id), null);
  const closed = await collections.reports.findOne({ generationId: doc._id });
  assert.equal(closed.resolution, "unpublished");
  assert.equal(closed.resolvedBy, "admin-1");

  // 20 reports an hour per user.
  const others = [];
  for (let n = 0; n < 20; n++) others.push(await generation({ isPublic: true, publishedAt: new Date() }));
  let refused = 0;
  for (const other of others) {
    const result = await community.reportGeneration({ id: other._id, reason: "other" });
    if (!result.ok) {
      refused += 1;
      assert.equal(result.error, "You've sent a lot of reports. Try again later.");
    }
  }
  assert.equal(refused, 3, "the three counted attempts above (one was not found) use up the hour");
});

test("publish and unpublish are rate limited per user", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const doc = await generation();
  as(ALICE);
  for (let n = 0; n < 15; n++) {
    assert.deepEqual(await community.publishGeneration({ id: doc._id }), { ok: true });
    assert.deepEqual(await community.unpublishGeneration({ id: doc._id }), { ok: true });
  }
  assert.deepEqual(await community.publishGeneration({ id: doc._id }), { ok: false, error: "Too many publish changes. Wait a minute and try again." });
});

test("recreate sources: public for anyone (no inputs), private only for the owner", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const media = [{ role: "start", kind: "image", url: `${APP}/media/u/${ALICE}/uploads/x.png` }];
  const pub = await generation({ isPublic: true, publishedAt: new Date(), media, presetId: "gentle-push-in" });
  const priv = await generation({ media, modelId: "kling-3-pro", surface: "video" });
  const other = await read.getRecreateSource(pub._id, BOB);
  assert.equal(other.prompt, pub.prompt);
  assert.deepEqual(other.media, [], "another user's uploads are never reused");
  assert.equal(other.own, false);
  assert.equal(other.presetId, "gentle-push-in");
  assert.equal(await read.getRecreateSource(priv._id, BOB), null);
  assert.equal(await read.getRecreateSource(priv._id, null), null);
  const own = await read.getRecreateSource(priv._id, ALICE);
  assert.equal(own.modelId, "kling-3", "renamed ids map to the current entry");
  assert.equal(own.settings.tier, "pro");
  assert.deepEqual(own.media, media);
});

test("moveToProject moves only the owner's generations into the owner's projects", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const a1 = await generation();
  const a2 = await generation();
  const b1 = await generation({ userId: BOB });
  const projectA = crypto.randomUUID();
  const projectB = crypto.randomUUID();
  const now = new Date();
  await collections.projects.insertMany([
    { _id: projectA, userId: ALICE, name: "Trailer", createdAt: now, updatedAt: now },
    { _id: projectB, userId: BOB, name: "Bob's", createdAt: now, updatedAt: now },
  ]);
  assert.deepEqual(await library.moveToProject({ ids: [a1._id], projectId: projectA }), { ok: false, error: "Sign in to manage your library." });
  as(ALICE);
  assert.deepEqual(await library.moveToProject({ ids: [], projectId: projectA }), { ok: false, error: "Invalid ids." });
  assert.deepEqual(await library.moveToProject({ ids: [a1._id], projectId: projectB }), { ok: false, error: "Project not found." });
  assert.deepEqual(await library.moveToProject({ ids: [a1._id, b1._id], projectId: projectA }), { ok: false, error: "Generation not found." });
  assert.equal((await collections.generations.findOne({ _id: a1._id })).projectId, undefined, "all or nothing");
  assert.deepEqual(await library.moveToProject({ ids: [a1._id, a2._id, a1._id], projectId: projectA }), { ok: true, count: 2, failed: [] });
  assert.equal((await collections.generations.findOne({ _id: a2._id })).projectId, projectA);
  assert.equal((await collections.generations.findOne({ _id: b1._id })).projectId, undefined);

  // Server-side filters: the project view and the per-kind tabs.
  await generation({ surface: "video", projectId: projectA });
  const inProject = await library.listLibraryGenerations({ projectId: projectA });
  assert.equal(inProject.data.records.length, 3);
  const videos = await library.listLibraryGenerations({ projectId: projectA, surface: "video" });
  assert.deepEqual(videos.data.records.map((r) => r.surface), ["video"]);
  const all = await library.listLibraryGenerations({ limit: 2 });
  assert.equal(all.data.records.length, 2);
  const rest = await library.listLibraryGenerations({ cursor: all.data.nextCursor, limit: 10 });
  assert.equal(rest.data.records.length, 1);
  assert.ok(![...all.data.records, ...rest.data.records].some((r) => r.id === b1._id), "never another user's");
  const summaries = await library.listProjectSummaries();
  assert.deepEqual(summaries.data.map((p) => [p.name, p.generationCount]), [["Trailer", 3]]);
  assert.ok(summaries.data[0].cover.startsWith(`${APP}/media/u/${ALICE}/`));

  assert.deepEqual(await library.moveToProject({ ids: [a2._id], projectId: null }), { ok: true, count: 1, failed: [] });
  assert.equal((await collections.generations.findOne({ _id: a2._id })).projectId, undefined);
  as(BOB);
  assert.deepEqual((await library.listProjectSummaries()).data.map((p) => p.name), ["Bob's"]);
});

test("bulk delete and bulk publish act per item, on the owner's generations only", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const done = await generation({ isPublic: true, publishedAt: new Date() });
  const failedRun = await generation({ status: "failed", outputs: [] });
  const running = await generation({ status: "in_progress", outputs: [] });
  const bobs = await generation({ userId: BOB });
  as(ALICE);
  const removed = await library.deleteGenerations({ ids: [done._id, failedRun._id, running._id, bobs._id] });
  assert.equal(removed.ok, true);
  assert.equal(removed.count, 2);
  assert.deepEqual(removed.failed, [running._id, bobs._id]);
  assert.match(removed.error, /still being processed/);
  const gone = await collections.generations.findOne({ _id: done._id });
  assert.ok(gone.deletedAt instanceof Date);
  assert.equal(gone.isPublic, false, "a deleted generation leaves Community");
  assert.equal((await collections.generations.findOne({ _id: bobs._id })).deletedAt, undefined);

  const p1 = await generation();
  const p2 = await generation({ status: "nsfw", outputs: [] });
  const published = await library.publishGenerations({ ids: [p1._id, p2._id, bobs._id] });
  assert.equal(published.count, 1);
  assert.deepEqual(published.failed, [p2._id, bobs._id]);
  assert.match(published.error, /content filter/);
  assert.equal((await collections.generations.findOne({ _id: p1._id })).isPublic, true);
  assert.equal((await collections.generations.findOne({ _id: bobs._id })).isPublic, false);
  const list = await library.listLibraryGenerations({});
  assert.equal(list.data.records.find((r) => r.id === p1._id).isPublic, true);
  as(null);
  assert.deepEqual(await library.publishGenerations({ ids: [p1._id] }), { ok: false, error: "Sign in to publish to Community." });
  assert.deepEqual(await library.deleteGenerations({ ids: [p1._id] }), { ok: false, error: "Sign in to manage your library." });
});

test("uploads: list and delete the owner's own, refuse one a running generation uses", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const now = new Date();
  const upload = (userId, name) => ({
    _id: crypto.randomUUID(), userId, kind: "image", publicUrl: `${APP}/media/u/${userId}/uploads/${name}.png`,
    key: `u/${userId}/uploads/${name}.png`, contentType: "image/png", bytes: 10, name: `${name}.png`, status: "complete", createdAt: now,
  });
  const mine = upload(ALICE, "mine");
  const busy = upload(ALICE, "busy");
  const theirs = upload(BOB, "theirs");
  await collections.uploads.insertMany([mine, busy, theirs, { ...upload(ALICE, "pending"), status: "pending", expiresAt: new Date(Date.now() + 60_000) }]);
  await generation({ status: "queued", outputs: [], media: [{ role: "reference", kind: "image", url: busy.publicUrl }] });
  as(ALICE);
  const listed = await library.listLibraryUploads();
  assert.deepEqual(listed.data.map((u) => u.name).sort(), ["busy.png", "mine.png"]);
  assert.deepEqual(await library.deleteUpload({ id: theirs._id }), { ok: false, error: "Upload not found." });
  assert.match((await library.deleteUpload({ id: busy._id })).error, /in progress/);
  assert.deepEqual(await library.deleteUpload({ id: mine._id }), { ok: true });
  assert.equal(await collections.uploads.countDocuments({ _id: mine._id }), 0);
  assert.equal(await collections.uploads.countDocuments({ _id: theirs._id }), 1);
  assert.deepEqual(await library.deleteUpload({ id: mine._id }), { ok: false, error: "Upload not found." });
});
