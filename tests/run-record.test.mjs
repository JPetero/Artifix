import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier;
    try { return nextResolve(target, context); }
    catch (error) {
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error;
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context);
      if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context);
      throw error;
    }
  },
});
const { toRunRecord, aspectFromSettings, describeRunError, RUN_MESSAGES } = await import("../lib/studio/history.ts");

const createdAt = new Date("2026-10-25T12:00:00Z");

function doc(overrides = {}) {
  return {
    _id: "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f",
    hfRequestId: "req_123",
    surface: "video",
    modelId: "seedance-2.5",
    prompt: "A lighthouse at dusk",
    settings: { aspectRatio: "16:9", duration: 5 },
    status: "queued",
    outputs: [],
    createdAt,
    ...overrides,
  };
}

test("id is the generation id and requestId the Higgsfield request id", () => {
  const record = toRunRecord(doc(), "Seedance 2.5");
  assert.deepEqual(record, {
    id: "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f",
    requestId: "req_123",
    surface: "video",
    modelId: "seedance-2.5",
    modelLabel: "Seedance 2.5",
    prompt: "A lighthouse at dusk",
    settings: { aspectRatio: "16:9", duration: 5 },
    aspect: 16 / 9,
    status: "running",
    urls: [],
    createdAt: createdAt.getTime(),
  });
});

test("pending_submit, queued and in_progress are running; a missing request id reads as empty", () => {
  for (const status of ["pending_submit", "queued", "in_progress"]) {
    assert.equal(toRunRecord(doc({ status }), "M").status, "running");
  }
  const pending = toRunRecord(doc({ status: "pending_submit", hfRequestId: undefined }), "M");
  assert.equal(pending.requestId, "");
});

test("completed runs carry their output URLs, images before video", () => {
  const record = toRunRecord(
    doc({
      surface: "image",
      status: "completed",
      outputs: [
        { kind: "image", url: "https://cdn.example.com/1.png" },
        { kind: "image", url: "https://cdn.example.com/2.png" },
      ],
    }),
    "Soul"
  );
  assert.equal(record.status, "completed");
  assert.deepEqual(record.urls, ["https://cdn.example.com/1.png", "https://cdn.example.com/2.png"]);
  assert.equal(record.error, undefined);
  const mixed = toRunRecord(doc({ status: "completed", outputs: [{ kind: "video", url: "https://v/1.mp4" }, { kind: "image", url: "https://i/1.png" }] }), "M");
  assert.deepEqual(mixed.urls, ["https://i/1.png", "https://v/1.mp4"]);
});

test("terminal failures map to failed tiles with readable messages", () => {
  assert.deepEqual(
    [
      toRunRecord(doc({ status: "nsfw" }), "M"),
      toRunRecord(doc({ status: "canceled" }), "M"),
      toRunRecord(doc({ status: "failed", error: "Prompt too long" }), "M"),
      toRunRecord(doc({ status: "failed" }), "M"),
      toRunRecord(doc({ status: "completed", outputs: [] }), "M"),
      toRunRecord(doc({ status: "completed", outputs: [], error: "No frames rendered" }), "M"),
    ].map((r) => [r.status, r.error, r.urls.length]),
    [
      ["failed", "Blocked by the content filter", 0],
      ["failed", "Canceled", 0],
      ["failed", "Prompt too long", 0],
      ["failed", RUN_MESSAGES.noMedia, 0],
      ["failed", RUN_MESSAGES.noMedia, 0],
      // A reload shows the same reason the live tile did.
      ["failed", "No frames rendered", 0],
    ]
  );
});

test("projectId is kept only when set, and settings are copied", () => {
  const source = doc({ projectId: "0b5c1f0e-7a1d-4e2b-8c3d-9e0f1a2b3c4d" });
  const record = toRunRecord(source, "M");
  assert.equal(record.projectId, "0b5c1f0e-7a1d-4e2b-8c3d-9e0f1a2b3c4d");
  assert.notEqual(record.settings, source.settings);
  assert.ok(!("projectId" in toRunRecord(doc(), "M")));
});

test("aspect ratios and platform errors parse leniently", () => {
  assert.equal(aspectFromSettings({ aspect_ratio: "9:16" }), 9 / 16);
  assert.equal(aspectFromSettings({ ratio: "4x3" }), 4 / 3);
  assert.equal(aspectFromSettings({ aspectRatio: "auto" }), 1);
  assert.equal(aspectFromSettings({}), 1);
  assert.equal(describeRunError("boom"), "boom");
  assert.equal(describeRunError({ detail: "bad input" }), "bad input");
  assert.equal(describeRunError({ message: "oops" }), "oops");
  assert.equal(describeRunError(""), undefined);
  assert.equal(describeRunError({ detail: [1] }), undefined);
});

test("running tiles say when they are sending or finishing up", () => {
  assert.equal(toRunRecord(doc({ status: "pending_submit", hfRequestId: undefined }), "S").phase, "sending");
  assert.equal(toRunRecord(doc({ status: "in_progress" }), "S").phase, undefined, "generating");
  const finishing = toRunRecord(doc({ status: "in_progress", hfCompletedAt: createdAt }), "S");
  assert.equal(finishing.phase, "finishing", "Higgsfield is done, the copy is running");
  assert.equal(finishing.status, "running");
  assert.equal(
    "phase" in toRunRecord(doc({ status: "completed", hfCompletedAt: createdAt, outputs: [{ kind: "video", url: "https://media.example.com/a.mp4" }] }), "S"),
    false,
    "settled runs have no phase"
  );
});
