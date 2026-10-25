import assert from "node:assert/strict";
import { test } from "node:test";

import { registerTsResolver } from "./catalog-harness.mjs";

// Lenient status and webhook parsing into one normalized output list
// (decision 3.11, docs/higgsfield-api.md §6, §10).
registerTsResolver();
const { parseStatus, parseWebhookEnvelope, parseSubmitReceipt } = await import("../lib/higgsfield/parse.ts");

test("images keep their order, or their index when batch slots carry one; errors[] stays raw", () => {
  const plain = parseStatus({ status: "completed", request_id: "r1", images: [{ url: "https://cdn/1.png" }, { url: "https://cdn/2.png" }] });
  assert.deepEqual(plain.outputs, [{ kind: "image", url: "https://cdn/1.png" }, { kind: "image", url: "https://cdn/2.png" }]);
  assert.equal(plain.known, "completed");
  assert.equal(plain.terminal, true);

  const batch = parseStatus({
    status: "completed",
    request_id: "r2",
    images: [{ index: 2, url: "https://cdn/c.png" }, { index: 0, url: "https://cdn/a.png", content_type: "image/PNG" }],
    errors: [{ index: 1, error: "slot failed" }],
  });
  assert.deepEqual(batch.outputs.map((o) => o.index), [0, 2]);
  assert.equal(batch.outputs[0].contentType, "image/png");
  assert.deepEqual(batch.errors, [{ index: 1, error: "slot failed" }]);
});

test("video, audio and audios[] are outputs; audio duplicates collapse; extra artifacts are kept raw", () => {
  const result = parseStatus({
    status: "completed",
    request_id: "r3",
    expires_at: "2026-10-31T12:05:12.481Z",
    video: { url: "https://cdn/v.mp4" },
    audio: { url: "https://cdn/a.wav" },
    audios: [{ url: "https://cdn/a.wav" }, { url: "https://cdn/b.wav" }],
    zip: { url: "https://cdn/x.zip" },
    ply: "https://cdn/x.ply",
    unknown_field: 1,
  });
  assert.deepEqual(result.outputs.map((o) => `${o.kind}:${o.url}`), ["video:https://cdn/v.mp4", "audio:https://cdn/a.wav", "audio:https://cdn/b.wav"]);
  assert.deepEqual(result.artifacts.map((a) => a.field), ["zip", "ply"]);
  assert.equal(result.expiresAt.toISOString(), "2026-10-31T12:05:12.481Z");
});

test("bad media entries are skipped, never thrown", () => {
  const result = parseStatus({ status: "completed", request_id: "r", images: [null, {}, { url: 3 }, { url: "javascript:alert(1)" }, { url: "https://user:pw@cdn/x.png" }, { url: "https://cdn/ok.png" }], video: "nope" });
  assert.deepEqual(result.outputs, [{ kind: "image", url: "https://cdn/ok.png" }]);
  assert.deepEqual(parseStatus(null).outputs, []);
  assert.equal(parseStatus("oops").status, "unknown");
});

test("failed carries its error text; nsfw and canceled are terminal; unknown statuses are not", () => {
  const failed = parseStatus({ status: "failed", request_id: "r", error: "Generation failed" });
  assert.equal(failed.error, "Generation failed");
  assert.equal(failed.terminal, true);
  assert.equal(parseStatus({ status: "failed", error: { detail: "bad frame" } }).error, "bad frame");
  for (const status of ["nsfw", "canceled"]) assert.equal(parseStatus({ status }).terminal, true);
  for (const status of ["queued", "in_progress"]) assert.equal(parseStatus({ status }).terminal, false);
  const odd = parseStatus({ status: "warming_up", request_id: "r" });
  assert.equal(odd.known, null);
  assert.equal(odd.terminal, false);
  assert.equal(odd.status, "warming_up");
});

test("webhook envelopes carry media under payload; anything without request_id or status is refused", () => {
  const envelope = parseWebhookEnvelope({
    request_id: "9417a243",
    status: "completed",
    error: null,
    expires_at: "2026-10-31T12:05:12.481Z",
    payload: { images: [{ url: "https://cdn/g.jpg", content_type: "image/jpeg" }] },
  });
  assert.equal(envelope.requestId, "9417a243");
  assert.deepEqual(envelope.outputs, [{ kind: "image", url: "https://cdn/g.jpg", contentType: "image/jpeg" }]);
  assert.deepEqual(parseWebhookEnvelope({ request_id: "r", status: "nsfw", error: null, payload: null }).outputs, []);
  assert.equal(parseWebhookEnvelope({ status: "completed" }), null);
  assert.equal(parseWebhookEnvelope({ request_id: "r" }), null);
  assert.equal(parseWebhookEnvelope([]), null);
});

test("a submit receipt needs request_id; expires_after is optional", () => {
  assert.deepEqual(parseSubmitReceipt({ status: "queued", request_id: "r", status_url: "https://x/s", cancel_url: "https://x/c", expires_after: 604800 }), {
    requestId: "r", status: "queued", statusUrl: "https://x/s", cancelUrl: "https://x/c", expiresAfter: 604800,
  });
  assert.deepEqual(parseSubmitReceipt({ request_id: "r" }), { requestId: "r", status: "queued" });
  assert.throws(() => parseSubmitReceipt({ status: "queued" }), (error) => error.kind === "invalid_response");
});
