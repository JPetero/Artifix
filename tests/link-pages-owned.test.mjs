import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { SLOW, as, newUser, startHarness, unwrapOk } from "./generation-harness.mjs";

// Decision 13.64 against a real MongoDB: link page actions are scoped to the
// session user (another user's page is "not found", never "forbidden"),
// slugs are unique across users, avatars must be the owner's own images,
// and a disabled page is hidden from the public read.
const ALICE = "64b000000000000000000011";
const BOB = "64b000000000000000000012";

let h;
let actions;
let read;
let collections;

before(async () => {
  h = await startHarness("artifix-test-link-pages");
  if (h.skip) return;
  ({ collections } = h);
  for (const id of [ALICE, BOB]) await newUser(collections, h.ObjectId, id);
  actions = await import("../lib/link-pages/actions.ts");
  read = await import("../lib/link-pages/read.ts");
}, SLOW);

after(async () => {
  if (h && !h.skip) await h.stop();
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

function body(id, overrides = {}) {
  return {
    id, slug: "maya", displayName: "Maya", bio: "", avatarUrl: null,
    buttons: [{ label: "Chat me", url: "https://www.fanvue.com/maya" }], adult: true, aiCharacter: true, ...overrides,
  };
}

test("signed out, nothing works", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(null);
  assert.deepEqual(await actions.listLinkPages(), { ok: false, error: "Sign in to manage your link pages." });
  assert.equal((await actions.createLinkPage({ slug: "nobody", displayName: "N" })).ok, false);
  assert.equal(await collections.linkPages.countDocuments({ slug: "nobody" }), 0);
});

test("user A cannot read, update or delete user B's page", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(BOB);
  const { id } = unwrapOk(await actions.createLinkPage({ slug: "bobs-page", displayName: "Bob" }));
  const created = await collections.linkPages.findOne({ _id: id });
  assert.equal(created.userId, BOB);
  assert.equal(created.adult, true, "the 18+ gate is on by default");
  assert.equal(created.aiCharacter, true, "the AI label is on by default");

  as(ALICE);
  assert.deepEqual(unwrapOk(await actions.listLinkPages()), [], "B's page is not in A's list");
  assert.equal(await read.getOwnedLinkPage(id, ALICE), null);
  assert.deepEqual(await actions.updateLinkPage(body(id, { slug: "stolen" })), { ok: false, error: "Link page not found." });
  assert.deepEqual(await actions.deleteLinkPage({ id }), { ok: false, error: "Link page not found." });
  const after = await collections.linkPages.findOne({ _id: id });
  assert.equal(after.slug, "bobs-page");
  assert.equal(after.displayName, "Bob");

  as(BOB);
  assert.equal(unwrapOk(await actions.listLinkPages()).length, 1);
  const updated = unwrapOk(await actions.updateLinkPage(body(id, { slug: "bobs-page", displayName: "Bobby" })));
  assert.equal(updated.displayName, "Bobby");
  unwrapOk(await actions.deleteLinkPage({ id }));
  assert.equal(await collections.linkPages.countDocuments({ _id: id }), 0);
});

test("slugs are unique across users and validated on the server", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(ALICE);
  const { id } = unwrapOk(await actions.createLinkPage({ slug: "Maya", displayName: "Maya" }));
  as(BOB);
  assert.deepEqual(await actions.createLinkPage({ slug: "maya", displayName: "Other" }), { ok: false, error: "That address is taken. Pick another." });
  const bobs = unwrapOk(await actions.createLinkPage({ slug: "maya-two", displayName: "Other" }));
  assert.deepEqual(await actions.updateLinkPage(body(bobs.id, { slug: "maya" })), { ok: false, error: "That address is taken. Pick another." });
  assert.match((await actions.createLinkPage({ slug: "admin", displayName: "X" })).error, /reserved/);

  as(ALICE);
  const refused = await actions.updateLinkPage(body(id, { buttons: [{ label: "Bad", url: "javascript:alert(1)" }] }));
  assert.equal(refused.ok, false);
  assert.match(refused.error, /https/);
  const plain = await actions.updateLinkPage(body(id, { buttons: [{ label: "Bad", url: "http://fanvue.com" }] }));
  assert.equal(plain.ok, false);
  assert.equal((await collections.linkPages.findOne({ _id: id })).buttons.length, 0, "nothing was saved");
});

test("the avatar must be one of the owner's own images", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const now = new Date();
  const bobsImage = "https://cdn.test/u/bob/out.png";
  const alicesImage = "https://cdn.test/u/alice/out.png";
  const alicesUpload = "https://cdn.test/u/alice/uploads/me.png";
  await collections.generations.insertMany([
    { _id: crypto.randomUUID(), userId: BOB, surface: "image", modelId: "m", modelPath: "a/b", prompt: "p", settings: {}, media: [], status: "completed", cost: 0, outputs: [{ kind: "image", url: bobsImage }], isPublic: false, createdAt: now, updatedAt: now },
    { _id: crypto.randomUUID(), userId: ALICE, surface: "image", modelId: "m", modelPath: "a/b", prompt: "A portrait", settings: {}, media: [], status: "completed", cost: 0, outputs: [{ kind: "image", url: alicesImage }], isPublic: false, createdAt: now, updatedAt: now },
  ]);
  await collections.uploads.insertOne({ _id: crypto.randomUUID(), userId: ALICE, kind: "image", publicUrl: alicesUpload, contentType: "image/png", bytes: 10, status: "complete", createdAt: now });

  as(ALICE);
  const { id } = unwrapOk(await actions.createLinkPage({ slug: "alice-avatar", displayName: "Alice" }));
  const refused = await actions.updateLinkPage(body(id, { slug: "alice-avatar", avatarUrl: bobsImage }));
  assert.deepEqual(refused, { ok: false, error: "Choose a picture from your own images or uploads." });
  assert.equal(unwrapOk(await actions.updateLinkPage(body(id, { slug: "alice-avatar", avatarUrl: alicesImage }))).avatarUrl, alicesImage);
  assert.equal(unwrapOk(await actions.updateLinkPage(body(id, { slug: "alice-avatar", avatarUrl: alicesUpload }))).avatarUrl, alicesUpload);
  assert.equal(unwrapOk(await actions.updateLinkPage(body(id, { slug: "alice-avatar", avatarUrl: null }))).avatarUrl, null);
  assert.equal((await collections.linkPages.findOne({ _id: id })).avatarUrl, undefined);

  const options = await read.listAvatarOptions(ALICE);
  assert.deepEqual(options.map((o) => o.url).sort(), [alicesImage, alicesUpload].sort());
});

test("a disabled page is hidden from the public read", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(ALICE);
  const { id } = unwrapOk(await actions.createLinkPage({ slug: "public-one", displayName: "Public" }));
  assert.equal((await read.getPublicLinkPage("public-one")).id, id);
  assert.equal(await read.getPublicLinkPage("Public-One"), null, "only the stored lower-case slug");
  await collections.linkPages.updateOne({ _id: id }, { $set: { disabled: true } });
  assert.equal(await read.getPublicLinkPage("public-one"), null);
  assert.equal((await read.getOwnedLinkPage(id, ALICE)).disabled, true, "the owner still sees it");
});
