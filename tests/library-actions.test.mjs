import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier;
    try { return nextResolve(target, context); }
    catch (error) {
      // next/server (the refresh action's `after`) ships as next/server.js.
      if (error.code === "ERR_MODULE_NOT_FOUND" && target.startsWith("next/")) return nextResolve(`${target}.js`, context);
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error;
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context);
      if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context);
      throw error;
    }
  },
});

// Signed out (Phase 1 has no accounts) and no database: nothing may reach MongoDB.
delete process.env.MONGODB_URI;
const library = await import("../lib/studio/actions.ts");
const generation = await import("../generation/actions.ts");
const { runAction } = await import("../lib/studio/server-db.ts");
const { UserError, unwrap } = await import("../lib/studio/action-result.ts");

const PROJECT = "0b5c1f0e-7a1d-4e2b-8c3d-9e0f1a2b3c4d";
const plane = { model: "seedance-2.5", prompt: { text: "A lighthouse" }, media: {}, settings: {} };

test("signed-out reads are empty and never touch the database", async () => {
  assert.deepEqual(await library.listGenerations(), { ok: true, data: { records: [], nextCursor: null } });
  assert.deepEqual(await library.listGenerations({ cursor: null, limit: 10 }), { ok: true, data: { records: [], nextCursor: null } });
  assert.deepEqual(await library.listProjects(), { ok: true, data: [] });
  assert.deepEqual(await library.listUploads(), { ok: true, data: [] });
});

test("signed-out writes answer with the sign-in message as a value", async () => {
  assert.deepEqual(await generation.submitGeneration(plane), { ok: false, error: "Sign in to generate." });
  assert.deepEqual(await generation.cancelGeneration({ id: "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f" }), { ok: false, error: "Sign in to generate." });
  assert.deepEqual(await generation.refreshGeneration({ id: "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f" }), { ok: false, error: "Sign in to generate." });
  assert.deepEqual(await library.deleteGeneration("6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f"), { ok: false, error: "Sign in to generate." });
  for (const result of [
    await library.createProject({ id: PROJECT, name: "Trailer" }),
    await library.renameProject({ id: PROJECT, name: "Teaser" }),
    await library.deleteProject(PROJECT),
    await library.touchProject(PROJECT),
  ]) assert.deepEqual(result, { ok: false, error: "Sign in to manage projects." });
  assert.deepEqual(
    await library.recordUpload({ publicUrl: "https://cdn.example.com/a.png", kind: "image", contentType: "image/png", bytes: 4 }),
    { ok: false, error: "Sign in to upload references." }
  );
});

test("invalid input is refused before anything else, without echoing it", async () => {
  assert.deepEqual(await library.listGenerations({ cursor: "../../etc" }), { ok: false, error: "Invalid cursor." });
  assert.deepEqual(await library.createProject({ id: "not-a-uuid", name: "x" }), { ok: false, error: "Invalid id." });
  assert.deepEqual(await library.createProject({ id: PROJECT, name: "   " }), { ok: false, error: "Invalid name." });
  assert.deepEqual(await library.deleteProject(PROJECT.toUpperCase()), { ok: false, error: "Invalid request. Reload and try again." });
  const svg = await library.recordUpload({ publicUrl: "https://cdn.example.com/a.svg", kind: "image", contentType: "image/svg+xml", bytes: 4 });
  assert.equal(svg.ok, false);
  assert.match(svg.error, /Unsupported file type/);
  const mismatch = await library.recordUpload({ publicUrl: "https://cdn.example.com/a.png", kind: "video", contentType: "image/png", bytes: 4 });
  assert.deepEqual(mismatch, { ok: false, error: "The file kind does not match its type." });
  const http = await library.recordUpload({ publicUrl: "http://cdn.example.com/a.png", kind: "image", contentType: "image/png", bytes: 4 });
  assert.deepEqual(http, { ok: false, error: "Invalid publicUrl." });
});

test("runAction passes UserError messages and hides every other error", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  assert.deepEqual(await runAction("x", async () => 42), { ok: true, data: 42 });
  assert.deepEqual(await runAction("x", async () => { throw new UserError("Project not found."); }), { ok: false, error: "Project not found." });
  const hidden = await runAction("x", async () => { throw new Error("connect ECONNREFUSED mongo.internal:27017"); });
  assert.deepEqual(hidden, { ok: false, error: "Something went wrong. Try again." });
  assert.ok(!JSON.stringify(log.mock.calls).includes("mongo.internal"));
  assert.equal(unwrap({ ok: true, data: "x" }), "x");
  assert.throws(() => unwrap({ ok: false, error: "Sign in to generate." }), /Sign in to generate\./);
});
