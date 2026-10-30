import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { SLOW, as, newUser, startHarness, unwrapOk } from "./generation-harness.mjs";

// Decision 13.79 against a real MongoDB: film actions are scoped to the
// session user (another user's film is "not found"), frames and clips must
// be the owner's own media of the right kind, and Cast ids that are not
// the owner's members of the right kind are dropped.
const ALICE = "64b000000000000000000031";
const BOB = "64b000000000000000000032";
const CLIP = "1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c11";

let h;
let actions;
let castActions;
let read;
let collections;

before(async () => {
  h = await startHarness("artifix-test-films");
  if (h.skip) return;
  ({ collections } = h);
  for (const id of [ALICE, BOB]) await newUser(collections, h.ObjectId, id);
  actions = await import("../lib/films/actions.ts");
  castActions = await import("../lib/cast/actions.ts");
  read = await import("../lib/films/read.ts");
}, SLOW);

after(async () => {
  if (h && !h.skip) await h.stop();
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

async function output(userId, url, kind) {
  const now = new Date();
  await collections.generations.insertOne({
    _id: crypto.randomUUID(), userId, surface: kind, modelId: "m", modelPath: "a/b", prompt: "p", settings: {}, media: [],
    status: "completed", cost: 0, outputs: [{ kind, url }], isPublic: false, createdAt: now, updatedAt: now,
  });
  return url;
}

function clip(overrides = {}) {
  return { id: CLIP, scene: "Rain", motion: "", duration: 5, characterId: null, lookId: null, locationId: null, productIds: [], continueFromPrevious: false, frameUrl: null, videoUrl: null, ...overrides };
}

test("signed out, nothing works", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(null);
  assert.deepEqual(await actions.createFilm({ title: "N", aspect: "9:16" }), { ok: false, error: "Sign in to make films." });
});

test("user A cannot read, update or delete user B's film", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(BOB);
  const { id } = unwrapOk(await actions.createFilm({ title: "Bob's film", aspect: "16:9" }));
  as(ALICE);
  assert.deepEqual(await read.listOwnedFilms(ALICE), []);
  assert.equal(await read.getOwnedFilm(id, ALICE), null);
  assert.deepEqual(await actions.updateFilm({ id, title: "Stolen", aspect: "16:9", clips: [] }), { ok: false, error: "Film not found." });
  assert.deepEqual(await actions.deleteFilm({ id }), { ok: false, error: "Film not found." });
  as(BOB);
  assert.equal(unwrapOk(await actions.updateFilm({ id, title: "Renamed", aspect: "9:16", clips: [] })).title, "Renamed");
  unwrapOk(await actions.deleteFilm({ id }));
});

test("frames and clips must be the owner's own media; Cast ids are checked", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const bobsFrame = await output(BOB, "https://cdn.test/u/bob/frame.png", "image");
  const frame = await output(ALICE, "https://cdn.test/u/alice/frame.png", "image");
  const video = await output(ALICE, "https://cdn.test/u/alice/clip.mp4", "video");
  as(BOB);
  const bobsCharacter = unwrapOk(await castActions.createCastMember({ kind: "character", name: "Bob's" }));
  as(ALICE);
  const maya = unwrapOk(await castActions.createCastMember({ kind: "character", name: "Maya" }));
  const roof = unwrapOk(await castActions.createCastMember({ kind: "location", name: "Roof" }));
  const { id } = unwrapOk(await actions.createFilm({ title: "Night", aspect: "9:16" }));
  const base = { id, title: "Night", aspect: "9:16" };

  assert.deepEqual(await actions.updateFilm({ ...base, clips: [clip({ frameUrl: bobsFrame })] }), { ok: false, error: "Use frames, clips and audio from your own library." });
  assert.equal((await actions.updateFilm({ ...base, clips: [clip({ videoUrl: frame })] })).ok, false, "an image is not a clip");

  const saved = unwrapOk(await actions.updateFilm({ ...base, clips: [clip({ frameUrl: frame, videoUrl: video, characterId: bobsCharacter.id, locationId: maya.id })] }));
  assert.equal(saved.clips[0].characterId, null, "another user's character is dropped");
  assert.equal(saved.clips[0].locationId, null, "a character is not a location");
  const ok = unwrapOk(await actions.updateFilm({ ...base, clips: [clip({ frameUrl: frame, videoUrl: video, characterId: maya.id, locationId: roof.id })] }));
  assert.equal(ok.clips[0].characterId, maya.id);
  assert.equal(ok.clips[0].locationId, roof.id);
  assert.equal(ok.clips[0].videoUrl, video);
});

test("duplicate: a full copy of your own film; someone else's is not found (13.137)", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  as(ALICE);
  const { id } = unwrapOk(await actions.createFilm({ title: "Original", aspect: "9:16" }));
  unwrapOk(await actions.updateFilm({ id, title: "Original", aspect: "9:16", musicPrompt: "Warm beat", clips: [] }));
  const copy = unwrapOk(await actions.duplicateFilm({ id }));
  assert.notEqual(copy.id, id);
  const film = await read.getOwnedFilm(copy.id, ALICE);
  assert.equal(film.title, "Copy of Original");
  assert.equal(film.musicPrompt, "Warm beat");
  as(BOB);
  assert.deepEqual(await actions.duplicateFilm({ id }), { ok: false, error: "Film not found." });
  as(null);
  assert.deepEqual(await actions.duplicateFilm({ id }), { ok: false, error: "Sign in to make films." });
  as(ALICE);
  unwrapOk(await actions.deleteFilm({ id }));
  unwrapOk(await actions.deleteFilm({ id: copy.id }));
});
