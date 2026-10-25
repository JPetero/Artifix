import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { Webhook } from "standardwebhooks";

import { registerTsResolver } from "./catalog-harness.mjs";

// Webhook URL tokens and Standard Webhooks signatures (decisions 3.7, 13.4).
registerTsResolver();
const webhook = await import("../lib/higgsfield/webhook.ts");
const { resetEnvCache } = await import("../lib/env.ts");

const GID = "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f";
const SECRET = "hf-webhook-secret-0123456789abcdefghij";
const SIGNING = "whsec_" + Buffer.from("a-test-signing-key-of-32-bytes!!").toString("base64");

function withEnv(t, values) {
  const saved = {};
  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetEnvCache();
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetEnvCache();
  });
}

const body = JSON.stringify({ request_id: "req_1", status: "completed", error: null, payload: { images: [{ url: "https://cdn/x.png" }] } });
function signed(at = new Date(), secret = SIGNING, id = "msg_1") {
  return { "webhook-id": id, "webhook-timestamp": String(Math.floor(at.getTime() / 1000)), "webhook-signature": new Webhook(secret).sign(id, at, body) };
}

test("the webhook URL is the documented ?gid=&t= form with a deterministic HMAC token", (t) => {
  withEnv(t, { HF_WEBHOOK_SECRET: SECRET, HF_WEBHOOK_BASE_URL: "https://hooks.example.com", HF_API_BASE_URL: "https://api.higgsfield.ai" });
  const token = createHmac("sha256", SECRET).update(GID).digest("hex");
  const url = webhook.webhookUrlFor(GID);
  assert.equal(url, `https://hooks.example.com/api/webhooks/higgsfield?gid=${GID}&t=${token}`);
  assert.equal(webhook.webhookUrlFor(GID), url, "the same URL on every resubmit");
  assert.notEqual(webhook.webhookUrlFor("0b5c1f0e-7a1d-4e2b-8c3d-9e0f1a2b3c4d"), url);
});

test("without the secret or the base URL there is no webhook (reconcile-only)", (t) => {
  withEnv(t, { HF_WEBHOOK_SECRET: undefined, HF_WEBHOOK_BASE_URL: "https://hooks.example.com" });
  assert.equal(webhook.webhookUrlFor(GID), undefined);
  withEnv(t, { HF_WEBHOOK_SECRET: SECRET, HF_WEBHOOK_BASE_URL: undefined });
  assert.equal(webhook.webhookUrlFor(GID), undefined);
});

test("a loopback http base is used only with the local mock", (t) => {
  t.mock.method(console, "warn", () => {});
  withEnv(t, { HF_WEBHOOK_SECRET: SECRET, HF_WEBHOOK_BASE_URL: "http://localhost:3105", HF_API_BASE_URL: "http://127.0.0.1:4011" });
  assert.match(webhook.webhookUrlFor(GID), /^http:\/\/localhost:3105\/api\/webhooks\/higgsfield\?gid=/);
  withEnv(t, { HF_API_BASE_URL: "https://api.higgsfield.ai" });
  assert.equal(webhook.webhookUrlFor(GID), undefined, "the real API rejects non-https webhook URLs");
});

test("tokens verify in constant time and refuse anything else", (t) => {
  withEnv(t, { HF_WEBHOOK_SECRET: SECRET });
  const token = webhook.webhookToken(GID, SECRET);
  assert.equal(webhook.verifyWebhookToken(GID, token), true);
  assert.equal(webhook.verifyWebhookToken(GID, token.toUpperCase()), false);
  assert.equal(webhook.verifyWebhookToken(GID, token.slice(0, 63) + (token[63] === "0" ? "1" : "0")), false);
  assert.equal(webhook.verifyWebhookToken("0b5c1f0e-7a1d-4e2b-8c3d-9e0f1a2b3c4d", token), false);
  assert.equal(webhook.verifyWebhookToken(GID, "short"), false);
  assert.equal(webhook.verifyWebhookToken(GID, null), false);
  assert.equal(webhook.verifyWebhookToken(null, token), false);
  withEnv(t, { HF_WEBHOOK_SECRET: undefined });
  assert.equal(webhook.verifyWebhookToken(GID, token), false, "webhooks off: every token fails");
});

test("with a signing secret, valid signatures pass and invalid, unsigned or replayed deliveries fail", (t) => {
  withEnv(t, { HF_WEBHOOK_SIGNING_SECRET: SIGNING });
  assert.deepEqual(webhook.verifyWebhookSignature(body, new Headers(signed())), { ok: true, signed: true, webhookId: "msg_1" });
  // Rotation: any matching v1 entry passes.
  const other = "whsec_" + Buffer.from("another-signing-key-of-32-bytes!").toString("base64");
  const both = signed();
  both["webhook-signature"] = `${signed(new Date(), other)["webhook-signature"]} ${both["webhook-signature"]}`;
  assert.equal(webhook.verifyWebhookSignature(body, both).ok, true);

  assert.deepEqual(webhook.verifyWebhookSignature(body, {}), { ok: false, reason: "unsigned" });
  assert.deepEqual(webhook.verifyWebhookSignature(body + " ", signed()), { ok: false, reason: "invalid" }, "re-serialized bodies do not match");
  assert.deepEqual(webhook.verifyWebhookSignature(body, signed(new Date(), other)), { ok: false, reason: "invalid" });
  const old = signed(new Date(Date.now() - 10 * 60_000));
  assert.deepEqual(webhook.verifyWebhookSignature(body, old), { ok: false, reason: "invalid" }, "outside the 5-minute tolerance");
});

test("without a signing secret every delivery passes unsigned, keeping its webhook-id", (t) => {
  withEnv(t, { HF_WEBHOOK_SIGNING_SECRET: undefined });
  assert.deepEqual(webhook.verifyWebhookSignature(body, {}), { ok: true, signed: false });
  assert.deepEqual(webhook.verifyWebhookSignature(body, { "Webhook-Id": "msg_9" }), { ok: true, signed: false, webhookId: "msg_9" });
});
