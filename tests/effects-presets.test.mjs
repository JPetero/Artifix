import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { SLOW, startHarness } from "./generation-harness.mjs";

// Effects (decision 6.14): the seeded presets are valid against the catalog
// (installed, Live, settings that parse, a request the generator can send),
// the seed is idempotent, and the public reads only return active, valid
// presets.
let h;
let presetsRead;
let seed;
let collections;
let SEED_PRESETS;
let validatePreset;
let template;
let types;
let catalog;

before(async () => {
  h = await startHarness("artifix-test-presets");
  ({ SEED_PRESETS } = await import("../lib/presets/seed-data.ts"));
  ({ validatePreset } = await import("../lib/presets/validate.ts"));
  template = await import("../lib/presets/template.ts");
  types = await import("../lib/presets/types.ts");
  catalog = await import("../generation/catalog/index.ts");
  if (h.skip) return;
  ({ collections } = h);
  presetsRead = await import("../lib/presets/read.ts");
  seed = await import("../lib/presets/seed.ts");
}, SLOW);

after(async () => {
  if (h && !h.skip) await h.stop();
});

function needsMongo(t) {
  if (h.skip) { t.skip(h.skip); return false; }
  return true;
}

// Names of the live site's effects (ui-inventory §4.5.1); ours must differ (decision 2.5).
const THEIR_EFFECT_NAMES = [
  "floating fall", "studio slide", "eyes in", "wild ride", "smash and grab", "incline", "high flip", "street colossus",
  "cutout", "selfception", "act natural", "world morphing", "lacewalker", "burning man", "melting", "boarding pass",
  "monster dab", "lidar transition", "architecture wave", "clones", "scrapbook collage", "stop world", "agamemnon",
  "earth zoom", "fallen angel", "bullet time", "comic", "cyclope", "infinite clones", "frozen in motion", "vanish",
  "particles", "mighty fighter", "windows", "canvas", "pigeons", "fairytale castle", "tracking", "superstar",
  "pearl earring", "lsd", "skatedog", "blue depth", "palette", "moonwalk",
];

test("every seeded effect runs on a Live catalog model with valid settings and a sendable request", () => {
  assert.ok(SEED_PRESETS.length >= 12, "about a dozen launch effects");
  const slugs = new Set();
  for (const preset of SEED_PRESETS) {
    assert.ok(!slugs.has(preset.slug), `${preset.slug} is unique`);
    slugs.add(preset.slug);
    const { model, tab } = validatePreset(preset);
    assert.equal(model.status, "live", `${preset.slug} uses a Live model`);
    assert.ok(!catalog.UNVERIFIED_MODEL_IDS.has(model.id), `${preset.slug} model is verified`);
    assert.equal(model.surface, preset.surface);
    assert.ok(catalog.entryTabs(model).includes(tab), `${preset.slug} opens in a tab of its model`);
    // Every stored setting survives the catalog's parse unchanged.
    const parsed = catalog.parseSettings(model, preset.settings);
    for (const [key, value] of Object.entries(preset.settings)) assert.equal(parsed[key], value, `${preset.slug}.${key}`);
    assert.equal(template.templateProblem(preset.promptTemplate), null);
    assert.ok(preset.description && preset.description.length > 20, `${preset.slug} has a description`);
    assert.ok(!THEIR_EFFECT_NAMES.includes(preset.title.toLowerCase()), `${preset.title} is our own name`);
    // Placeholder covers are our own files.
    assert.equal(types.coverKindOf(preset.coverUrl), "placeholder");
    assert.ok(existsSync(new URL(`../public${preset.coverUrl}`, import.meta.url)), `${preset.coverUrl} exists`);
    const svg = readFileSync(new URL(`../public${preset.coverUrl}`, import.meta.url), "utf8");
    assert.doesNotMatch(svg, /https?:\/\/(?!www\.w3\.org)/, "no external references in cover art");
  }
  const categories = new Set(SEED_PRESETS.map((p) => p.category));
  for (const name of ["Camera moves", "Cinematic", "Product", "Portrait", "Stylize"]) assert.ok(categories.has(name), name);
  assert.ok(SEED_PRESETS.some((p) => p.inputs?.some((i) => i.role === "start" && i.required)), "an image-to-video effect needs a start frame");
});

test("validatePreset refuses hidden models, bad settings, foreign roles and extra placeholders", () => {
  const base = SEED_PRESETS.find((p) => p.slug === "studio-turntable");
  assert.throws(() => validatePreset({ ...base, modelId: "flux-2" }), /not in the catalog/);
  assert.throws(() => validatePreset({ ...base, modelId: "nope" }), /not in the catalog/);
  assert.throws(() => validatePreset({ ...base, surface: "image" }), /video model/);
  assert.throws(() => validatePreset({ ...base, settings: { ...base.settings, duration: 99 } }), /not valid|Duration/);
  assert.throws(() => validatePreset({ ...base, settings: { madeUp: "x" } }), /no setting madeUp/);
  assert.throws(() => validatePreset({ ...base, inputs: [{ role: "audio", kind: "audio", label: "Track", required: true }] }), /takes no audio input/);
  assert.throws(() => validatePreset({ ...base, inputs: [{ role: "start", kind: "video", label: "Clip", required: true }] }), /must be image/);
  assert.throws(() => validatePreset({ ...base, promptTemplate: "{subject} and {subject}" }), /at most once/);
  assert.throws(() => validatePreset({ ...base, promptTemplate: "{subject} in {place}" }), /Unknown placeholder/);
  assert.throws(() => validatePreset({ ...base, coverUrl: "//evil.example/x.svg" }), /coverUrl/);
  assert.throws(() => validatePreset({ ...base, inputMode: "frames" }), /no input mode/);
  // An endpoint without a prompt field cannot carry a template.
  const motion = { ...base, slug: "motion-test", modelId: "kling-3-motion-control", inputs: [{ role: "start", kind: "image", label: "Character", required: true }, { role: "source", kind: "video", label: "Motion", required: true }], settings: {} };
  assert.doesNotThrow(() => validatePreset(motion));
  assert.throws(() => validatePreset({ ...motion, inputs: [motion.inputs[0]] }), /Preset "motion-test"/);
});

test("prompt templates fill the {subject} slot or append to a complete prompt", () => {
  const { applyPromptTemplate, splitTemplate } = template;
  assert.equal(applyPromptTemplate("A shot of {subject}, at dusk.", "  a red  bike "), "A shot of a red bike, at dusk.");
  assert.equal(applyPromptTemplate("A shot of {subject}.", "", "your product"), "A shot of your product.");
  assert.equal(applyPromptTemplate("A shot of {subject}.", ""), "A shot of the subject.");
  assert.equal(applyPromptTemplate("Redraw this image as ink.", ""), "Redraw this image as ink.");
  assert.equal(applyPromptTemplate("Redraw this image as ink.", "make it blue"), "Redraw this image as ink. make it blue");
  assert.deepEqual(splitTemplate("A {subject} here"), { before: "A ", after: " here", hasSlot: true });
  assert.equal(types.presetHref("video", "gentle-push-in"), "/video?preset=gentle-push-in");
  assert.equal(types.categoryKeyOf("Camera moves"), "camera-moves");
  assert.equal(types.coverKindOf("https://cdn.test/e.mp4"), "video");
  assert.equal(types.coverKindOf("https://cdn.test/e.webp"), "image");
});

test("the seed upserts by slug, is idempotent and keeps createdAt", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const first = await seed.seedPresets(collections.presets, SEED_PRESETS, new Date("2026-01-01T00:00:00Z"));
  assert.equal(first.inserted.length, SEED_PRESETS.length);
  assert.equal(await collections.presets.countDocuments(), SEED_PRESETS.length);
  const second = await seed.seedPresets(collections.presets, SEED_PRESETS, new Date("2026-02-01T00:00:00Z"));
  assert.deepEqual([second.inserted.length, second.updated.length, second.unchanged.length], [0, 0, SEED_PRESETS.length]);
  // An edited field is restored; createdAt stays, updatedAt moves; extra fields go.
  await collections.presets.updateOne({ slug: "ink-sketch" }, { $set: { title: "Changed", stray: 1 } });
  const third = await seed.seedPresets(collections.presets, SEED_PRESETS, new Date("2026-03-01T00:00:00Z"));
  assert.deepEqual(third.updated, ["ink-sketch"]);
  const doc = await collections.presets.findOne({ slug: "ink-sketch" });
  assert.equal(doc.title, "Ink Sketch");
  assert.equal(doc.stray, undefined);
  assert.equal(doc.createdAt.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(doc.updatedAt.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(await collections.presets.countDocuments(), SEED_PRESETS.length, "no duplicates");
  // An invalid seed writes nothing.
  await assert.rejects(seed.seedPresets(collections.presets, [{ ...SEED_PRESETS[0], slug: "bad-one", modelId: "nope" }]), /not in the catalog/);
  assert.equal(await collections.presets.countDocuments({ slug: "bad-one" }), 0);
});

test("public preset reads return active, valid effects only", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  await seed.seedPresets(collections.presets);
  const push = await presetsRead.getActivePreset("gentle-push-in");
  assert.equal(push.title, "Gentle Push-In");
  assert.equal(push.href, "/video?preset=gentle-push-in");
  assert.equal(push.modelId, "ltx-2.5-pro");
  assert.equal(push.modelLabel, catalog.getModel("ltx-2.5-pro").label);
  assert.equal(push.tab, "create");
  assert.equal(push.coverKind, "placeholder");
  assert.equal(push.categoryKey, "camera-moves");
  assert.ok(Math.abs(push.aspect - 16 / 9) < 1e-9);
  assert.deepEqual(push.inputs.map((i) => [i.role, i.required]), [["start", true]]);
  assert.equal((await presetsRead.getActivePreset("ink-sketch")).tab, "edit");

  for (const slug of ["nope", "../etc", "GENTLE-PUSH-IN", ""]) assert.equal(await presetsRead.getActivePreset(slug), null, slug);
  await collections.presets.updateOne({ slug: "film-portrait" }, { $set: { active: false } });
  assert.equal(await presetsRead.getActivePreset("film-portrait"), null, "inactive is a 404");
  // A preset whose model left the catalog reads as missing.
  t.mock.method(console, "warn", () => {});
  await collections.presets.insertOne({ ...SEED_PRESETS[0], slug: "orphan", modelId: "removed-model" });
  assert.equal(await presetsRead.getActivePreset("orphan"), null);

  const all = await presetsRead.listActivePresets();
  assert.equal(all.length, SEED_PRESETS.length - 1);
  assert.ok(!all.some((p) => p.slug === "film-portrait" || p.slug === "orphan"));
  assert.deepEqual(all.map((p) => p.order), [...all.map((p) => p.order)].sort((a, b) => a - b), "admin order");
  assert.ok((await presetsRead.listActivePresets({ category: "Product" })).every((p) => p.category === "Product"));
  assert.deepEqual(
    (await presetsRead.listActivePresets({ category: "camera-moves" })).map((p) => p.slug),
    ["gentle-push-in", "rising-reveal", "side-glide"]
  );
  assert.ok((await presetsRead.listActivePresets({ surface: "image" })).every((p) => p.surface === "image"));
  assert.equal((await presetsRead.listActivePresets({ limit: 2 })).length, 2);
  const categories = await presetsRead.listPresetCategories();
  assert.equal(categories[0].key, "camera-moves");
  assert.equal(categories.find((c) => c.key === "portrait").count, 1);
  const related = await presetsRead.listRelatedPresets(push, 4);
  assert.deepEqual(related.slice(0, 2).map((p) => p.slug), ["rising-reveal", "side-glide"]);
  assert.ok(!related.some((p) => p.slug === push.slug));
});
