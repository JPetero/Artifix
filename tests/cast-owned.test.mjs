import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { SLOW, as, newUser, startHarness, unwrapOk } from "./generation-harness.mjs";

// Decision 13.75 against a real MongoDB: Cast actions are scoped to the
// session user (another user's member is "not found", never "forbidden"),
// every image must be the owner's own, a look's outfit must be one of the
// owner's outfits, and deleting an outfit clears it from looks.
const ALICE = "64b000000000000000000021";
const BOB = "64b000000000000000000022";
const LOOK_ID = "1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c11";

let h;
let actions;
let read;
let collections;

before(async () => {
  h = await startHarness("artifix-test-cast");
  if (h.skip) return;
  ({ collections } = h);
  for (const id of [ALICE, BOB]) await newUser(collections, h.ObjectId, id);
  actions = await import("../lib/cast/actions.ts");
  read = await import("../lib/cast/read.ts");
}, SLOW);

after(async () => {
  if (h && !h.skip) await h.stop();
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

async function image(userId, url) {
  const now = new Date();
  await collections.generations.insertOne({
    _id: crypto.randomUUID(), userId, surface: "image", modelId: "m", modelPath: "a/b", prompt: "p", settings: {}, media: [],
    status: "completed", cost: 0, outputs: [{ kind: "image", url }], isPublic: false, createdAt: now, updatedAt: now,
  });
  return url;
}

test("signed out, nothing works", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(null);
  assert.deepEqual(await actions.createCastMember({ kind: "character", name: "N" }), { ok: false, error: "Sign in to manage your Cast." });
  assert.equal(await collections.castMembers.countDocuments({ name: "N" }), 0);
});

test("user A cannot read, update or delete user B's member", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(BOB);
  const { id } = unwrapOk(await actions.createCastMember({ kind: "character", name: "Bob's hero" }));
  assert.equal((await collections.castMembers.findOne({ _id: id })).userId, BOB);

  as(ALICE);
  assert.deepEqual(await read.listOwnedCast(ALICE), []);
  assert.equal(await read.getOwnedCastMember(id, ALICE), null);
  assert.deepEqual(await actions.updateCastMember({ id, name: "Stolen" }), { ok: false, error: "Not found in your Cast." });
  assert.deepEqual(await actions.deleteCastMember({ id }), { ok: false, error: "Not found in your Cast." });
  assert.equal((await collections.castMembers.findOne({ _id: id })).name, "Bob's hero");

  as(BOB);
  const saved = unwrapOk(await actions.updateCastMember({ id, name: "Hero", description: "Tall", traits: { eyes: "green" }, images: [], looks: [] }));
  assert.equal(saved.name, "Hero");
  assert.deepEqual(saved.traits, { eyes: "green" });
  unwrapOk(await actions.deleteCastMember({ id }));
  assert.equal(await collections.castMembers.countDocuments({ _id: id }), 0);
});

test("images must be the owner's own; outfits too", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const bobs = await image(BOB, "https://cdn.test/u/bob/cast.png");
  const alices = await image(ALICE, "https://cdn.test/u/alice/cast.png");

  as(BOB);
  const bobsOutfit = unwrapOk(await actions.createCastMember({ kind: "outfit", name: "Bob's suit" }));
  as(ALICE);
  const outfit = unwrapOk(await actions.createCastMember({ kind: "outfit", name: "Red dress" }));
  const { id } = unwrapOk(await actions.createCastMember({ kind: "character", name: "Maya" }));
  const base = { id, name: "Maya", description: "", traits: {}, looks: [] };

  assert.deepEqual(await actions.updateCastMember({ ...base, images: [{ url: bobs, label: "" }] }), { ok: false, error: "Use pictures from your own images or uploads." });
  const look = (outfitId, images = []) => ({ id: LOOK_ID, name: "Gala", outfit: "", outfitId, images });
  assert.equal((await actions.updateCastMember({ ...base, images: [], looks: [look(null, [{ url: bobs, label: "" }])] })).ok, false, "look images are checked too");

  const saved = unwrapOk(await actions.updateCastMember({ ...base, images: [{ url: alices, label: "front" }], looks: [look(bobsOutfit.id)] }));
  assert.equal(saved.images[0].url, alices);
  assert.equal(saved.looks[0].outfitId, null, "another user's outfit is dropped");

  const dressed = unwrapOk(await actions.updateCastMember({ ...base, images: [{ url: alices, label: "front" }], looks: [look(outfit.id)] }));
  assert.equal(dressed.looks[0].outfitId, outfit.id);

  unwrapOk(await actions.deleteCastMember({ id: outfit.id }));
  assert.equal((await collections.castMembers.findOne({ _id: id })).looks[0].outfitId, null, "a deleted outfit leaves the look");
});
