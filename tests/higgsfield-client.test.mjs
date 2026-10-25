import assert from "node:assert/strict";
import { test } from "node:test";

import { registerTsResolver } from "./catalog-harness.mjs";

// lib/higgsfield/client.ts with a stubbed fetch (no network): submit retries
// and idempotency (decision 3.4), 429 handling, never-retried statuses, the
// cancel / delete / estimate / upload contracts, logging and the key guard.
registerTsResolver();
const { createHiggsfieldClient, isModelPath } = await import("../lib/higgsfield/client.ts");
const { HiggsfieldError, isDefiniteRejection, isTransient, userMessage, isIdempotencyMismatch } = await import("../lib/higgsfield/errors.ts");

const AUTH = "Key test-id:test-secret";
const KEY = "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f";
const PROMPT = "a private prompt about my cat";
const MEDIA = "https://cdn.example.com/private-reference.png";
const WEBHOOK = "https://app.example.com/api/webhooks/higgsfield?gid=g1&t=" + "a".repeat(64);
const receipt = { status: "queued", request_id: "req_123", status_url: "https://api.higgsfield.ai/requests/req_123/status", cancel_url: "https://api.higgsfield.ai/requests/req_123/cancel" };

/** A client whose fetch answers from `responses` in order and records every call; sleeps are instant but counted. */
function harness(t, responses, { now } = {}) {
  t.mock.method(console, "info", () => {});
  const calls = [];
  const sleeps = [];
  let clock = 0;
  const api = createHiggsfieldClient({
    authorization: AUTH,
    baseUrl: "https://api.higgsfield.ai/",
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      const next = responses[Math.min(calls.length - 1, responses.length - 1)];
      if (next instanceof Error) throw next;
      return typeof next === "function" ? next() : next.clone();
    },
    sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    random: () => 0.5,
    now: now ?? (() => clock),
  });
  return { api, calls, sleeps };
}

const ok = (body = receipt, headers = {}) => Response.json(body, { headers });
const status = (code, body = { detail: "x" }, headers = {}) => new Response(JSON.stringify(body), { status: code, headers });

test("submit sends the key, Idempotency-Key, Hf-Expires-After and hf_webhook, and maps the receipt", async (t) => {
  const { api, calls } = harness(t, [ok({ ...receipt, expires_after: 3600 }, { "X-Correlation-ID": "corr-1" })]);
  const body = JSON.stringify({ prompt: PROMPT, image_url: MEDIA });
  const result = await api.submit("bytedance/seedance-2.5", body, { idempotencyKey: KEY, webhookUrl: WEBHOOK, expiresAfter: 3600 });
  assert.deepEqual(result, { requestId: "req_123", status: "queued", statusUrl: receipt.status_url, cancelUrl: receipt.cancel_url, expiresAfter: 3600, correlationId: "corr-1" });
  const [call] = calls;
  assert.equal(call.url, `https://api.higgsfield.ai/bytedance/seedance-2.5?hf_webhook=${encodeURIComponent(WEBHOOK)}`);
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers.Authorization, AUTH);
  assert.equal(call.init.headers["Idempotency-Key"], KEY);
  assert.equal(call.init.headers["Hf-Expires-After"], "3600");
  assert.equal(call.init.headers["Content-Type"], "application/json");
  assert.equal(call.init.body, body, "the persisted bytes are sent as they are");
  assert.equal(call.init.redirect, "manual");
});

test("network errors, timeouts and 500/502/503/504 are retried with the same key and bytes, with 1/2/4 s backoff", async (t) => {
  const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
  const { api, calls, sleeps } = harness(t, [new TypeError("fetch failed"), status(502), timeout, ok()]);
  const body = JSON.stringify({ prompt: PROMPT });
  const result = await api.submit("z-image/turbo", body, { idempotencyKey: KEY });
  assert.equal(result.requestId, "req_123");
  assert.equal(calls.length, 4);
  assert.deepEqual(sleeps, [1000, 2000, 4000], "1 s, 2 s, 4 s (jitter at its midpoint)");
  for (const call of calls) {
    assert.equal(call.init.headers["Idempotency-Key"], KEY);
    assert.equal(call.init.body, body);
  }
  for (const code of [500, 503, 504]) {
    const retried = harness(t, [status(code), ok()]);
    await retried.api.submit("z-image/turbo", body, { idempotencyKey: KEY });
    assert.equal(retried.calls.length, 2, String(code));
  }
});

test("at most 4 attempts: the last unclear error is thrown and is not a definite rejection", async (t) => {
  const { api, calls } = harness(t, [status(503, { detail: { code: "admission_control_unavailable", retryable: true } })]);
  await assert.rejects(api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => {
    assert.ok(error instanceof HiggsfieldError);
    assert.equal(error.status, 503);
    assert.equal(error.code, "admission_control_unavailable");
    assert.equal(isDefiniteRejection(error), false);
    assert.equal(isTransient(error), true);
    return true;
  });
  assert.equal(calls.length, 4);
  const network = harness(t, [new TypeError("fetch failed")]);
  await assert.rejects(network.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => error.kind === "network" && !isDefiniteRejection(error));
  assert.equal(network.calls.length, 4);
});

test("the 60 s deadline stops retries early", async (t) => {
  let clock = 0;
  const { api, calls } = harness(t, [() => { clock += 25_000; return status(500); }], { now: () => clock });
  await assert.rejects(api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => error.status === 500);
  assert.ok(calls.length < 4, `stopped after ${calls.length} attempts`);
});

test("429 waits Retry-After and resends the same intent; it ends as a definite rejection when the budget runs out", async (t) => {
  const { api, calls, sleeps } = harness(t, [status(429, { detail: { code: "account_queue_full", retry_after_seconds: 30 } }, { "Retry-After": "7" }), ok()]);
  await api.submit("z-image/turbo", '{"prompt":"x"}', { idempotencyKey: KEY });
  assert.deepEqual(sleeps, [7000]);
  assert.equal(calls[0].init.headers["Idempotency-Key"], calls[1].init.headers["Idempotency-Key"]);
  assert.equal(calls[0].init.body, calls[1].init.body);

  const body = harness(t, [status(429, { detail: { code: "account_queue_full", retry_after_seconds: 3 } }), ok()]);
  await body.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY });
  assert.deepEqual(body.sleeps, [3000], "falls back to detail.retry_after_seconds");

  const stuck = harness(t, [status(429, {}, { "Retry-After": "20" })]);
  await assert.rejects(stuck.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY, deadlineMs: 60_000 }), (error) => {
    assert.equal(error.status, 429);
    assert.equal(isDefiniteRejection(error), true, "nothing was created or charged");
    return true;
  });
  assert.equal(stuck.calls.length, 3, "20 s waits within 60 s");
});

test("400, 401, 403, 404, 409, 422 and 423 are never retried; on a clean first attempt all but 409 are definite", async (t) => {
  for (const code of [400, 401, 403, 404, 409, 422, 423]) {
    const { api, calls } = harness(t, [status(code), ok()]);
    await assert.rejects(api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => error.status === code && isDefiniteRejection(error) === (code !== 409));
    assert.equal(calls.length, 1, String(code));
  }
  // The documented idempotency mismatch means the key was used: a request exists.
  const mismatch = harness(t, [status(422, { detail: "Idempotency-Key was already used with different request parameters" })]);
  await assert.rejects(mismatch.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => isIdempotencyMismatch(error) && !isDefiniteRejection(error));
});

// Review finding A (decision 13.26): once an attempt's outcome is unknown,
// the request may exist, so no later refusal of the intent proves otherwise.
test("after an unclear attempt, a later 409/429/403/423/400/401/422 is unclear, never definite", async (t) => {
  const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
  for (const first of [timeout, new TypeError("fetch failed"), status(502)]) {
    for (const [code, headers] of [[409], [429, { "Retry-After": "120" }], [403], [423], [400], [401], [422]]) {
      const { api, calls } = harness(t, [first, status(code, { detail: "x" }, headers ?? {})]);
      await assert.rejects(api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => {
        assert.equal(error.status, code);
        assert.equal(error.afterUnclear, true, `${code} after ${first instanceof Error ? first.name : first.status}`);
        assert.equal(isDefiniteRejection(error), false);
        return true;
      });
      assert.equal(calls.length, 2);
    }
  }
  // A 429 creates nothing, so a refusal after it is still definite.
  const clean = harness(t, [status(429, {}, { "Retry-After": "1" }), status(403, { detail: "Insufficient balance" })]);
  await assert.rejects(clean.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => error.status === 403 && !error.afterUnclear && isDefiniteRejection(error));
  // The reconciler's resubmits follow an unclear submit: nothing they get is definite.
  const resubmit = harness(t, [status(400, { detail: "Invalid parameters" })]);
  await assert.rejects(resubmit.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY, afterUnclear: true }), (error) => error.status === 400 && error.afterUnclear && !isDefiniteRejection(error));
});

// Review minor 1: Retry-After 0 or a past date never makes a tight loop.
test("429 waits at least 1 s, at most five times per call; Retry-After is reported for the reconciler", async (t) => {
  const zero = harness(t, [status(429, {}, { "Retry-After": "0" })]);
  await assert.rejects(zero.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => error.status === 429 && error.retryAfterMs === 1000 && isDefiniteRejection(error));
  assert.deepEqual(zero.sleeps, [1000, 1000, 1000, 1000, 1000], "floored at 1 s, five waits");
  assert.equal(zero.calls.length, 6);
  const past = harness(t, [status(429, {}, { "Retry-After": "Wed, 21 Oct 2015 07:28:00 GMT" }), ok()]);
  await past.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY });
  assert.deepEqual(past.sleeps, [1000], "a past date waits 1 s");
  const long = harness(t, [status(429, {}, { "Retry-After": "300" })]);
  await assert.rejects(long.api.submit("z-image/turbo", "{}", { idempotencyKey: KEY, deadlineMs: 15_000 }), (error) => error.retryAfterMs === 300_000);
  assert.deepEqual(long.sleeps, [], "a wait past the deadline is not slept");
});

test("a 2xx without request_id is unclear, never a definite rejection", async (t) => {
  const { api } = harness(t, [ok({ status: "queued" })]);
  await assert.rejects(api.submit("z-image/turbo", "{}", { idempotencyKey: KEY }), (error) => error.kind === "invalid_response" && !isDefiniteRejection(error));
});

test("malformed paths, keys, expiries and webhook URLs never reach the network", async (t) => {
  const { api, calls } = harness(t, [ok()]);
  for (const [path, options] of [
    ["../requests", { idempotencyKey: KEY }],
    ["a//b", { idempotencyKey: KEY }],
    ["z-image/turbo", { idempotencyKey: "has space" }],
    ["z-image/turbo", { idempotencyKey: "x".repeat(256) }],
    ["z-image/turbo", { idempotencyKey: KEY, expiresAfter: 3599 }],
    ["z-image/turbo", { idempotencyKey: KEY, webhookUrl: "javascript:alert(1)" }],
  ]) await assert.rejects(api.submit(path, "{}", options), (error) => error.status === 400 && isDefiniteRejection(error));
  assert.equal(calls.length, 0);
  assert.equal(isModelPath("bytedance/seedance-2.5/text-to-video"), true);
  assert.equal(isModelPath("/abs"), false);
});

test("logs carry method, path, status, ids, attempt and timing, never bodies or the query string", async (t) => {
  const log = t.mock.method(console, "info", () => {});
  const api = createHiggsfieldClient({ authorization: AUTH, baseUrl: "https://api.higgsfield.ai", fetch: async () => ok(receipt, { "X-Correlation-ID": "corr-9" }) });
  await api.submit("bytedance/seedance-2.5", JSON.stringify({ prompt: PROMPT, image_url: MEDIA }), { idempotencyKey: KEY, webhookUrl: WEBHOOK });
  assert.equal(log.mock.callCount(), 1);
  const [, entry] = log.mock.calls[0].arguments;
  assert.deepEqual(Object.keys(entry).sort(), ["attempt", "correlationId", "durationMs", "method", "path", "requestId", "status"]);
  assert.equal(entry.path, "/bytedance/seedance-2.5");
  assert.equal(entry.requestId, "req_123");
  const logged = JSON.stringify(log.mock.calls);
  for (const secret of [PROMPT, MEDIA, "test-secret", "hf_webhook", "status_url", "a".repeat(64)]) assert.ok(!logged.includes(secret), secret);
});

test("status, cancel and delete call our base URL with the request id, even for a receipt URL on another host", async (t) => {
  const { api, calls } = harness(t, [ok({ status: "in_progress", request_id: "req_123" }), new Response(null, { status: 202 }), status(400), ok({ request_id: "req_123", status: "deleted" }), status(404), status(409)]);
  const result = await api.status("https://evil.example.com/requests/req_123/status");
  assert.equal(result.known, "in_progress");
  assert.equal(await api.cancel(receipt.cancel_url), "canceled");
  assert.equal(await api.cancel("req_123"), "already_started");
  assert.equal(await api.deleteRequest("req_123"), "deleted");
  assert.equal(await api.deleteRequest("req_123"), "not_found");
  assert.equal(await api.deleteRequest("req_123"), "running");
  assert.deepEqual(calls.map((call) => `${call.init.method} ${call.url}`), [
    "GET https://api.higgsfield.ai/requests/req_123/status",
    "POST https://api.higgsfield.ai/requests/req_123/cancel",
    "POST https://api.higgsfield.ai/requests/req_123/cancel",
    "DELETE https://api.higgsfield.ai/requests/req_123",
    "DELETE https://api.higgsfield.ai/requests/req_123",
    "DELETE https://api.higgsfield.ai/requests/req_123",
  ]);
  assert.equal(calls[1].init.body, undefined, "cancel sends no body");
  for (const call of calls) assert.ok(!call.url.includes("evil"));
  await assert.rejects(api.status("../../etc"), (error) => error.status === 400);
  await assert.rejects(api.cancel("https://api.higgsfield.ai/requests/req_123/status"), (error) => error.status === 400, "a status URL is not a cancel URL");
});

test("status retries network errors and 5xx, never 401 or 404", async (t) => {
  const flaky = harness(t, [new TypeError("fetch failed"), status(500), ok({ status: "queued", request_id: "r" })]);
  assert.equal((await flaky.api.status("r")).known, "queued");
  assert.equal(flaky.calls.length, 3);
  for (const code of [401, 404]) {
    const { api, calls } = harness(t, [status(code), ok()]);
    await assert.rejects(api.status("r"), (error) => error.status === code);
    assert.equal(calls.length, 1);
  }
});

test("estimate parses the usd string; uploads return a validated ticket", async (t) => {
  const ticket = { upload_url: "https://storage.example.com/put?sig=x", public_url: "https://cdn.example.com/in.png", content_type: "image/png", upload_headers: { "Content-Type": "image/png", "x-amz-tagging": "retention=temporary" } };
  const { api, calls } = harness(t, [ok({ usd: "0.094" }), ok(ticket), ok({ usd: "abc" })]);
  assert.deepEqual(await api.estimate("higgsfield-ai/soul/v2/standard", { prompt: "x" }), { usd: 0.094, raw: "0.094" });
  assert.equal(calls[0].url, "https://api.higgsfield.ai/estimate/higgsfield-ai/soul/v2/standard");
  assert.deepEqual(await api.createUpload("image/png"), ticket);
  assert.deepEqual(JSON.parse(calls[1].init.body), { content_type: "image/png" });
  await assert.rejects(api.estimate("z-image/turbo", {}), (error) => error.kind === "invalid_response");
  await assert.rejects(api.createUpload("image/svg+xml"), /Unsupported file type/);
});

test("error details read as strings, validation lists or objects; user messages stay neutral", () => {
  const cases = [
    [{ detail: "Invalid credentials" }, 401, "Invalid credentials"],
    [{ detail: [{ loc: ["body", "duration"], msg: "Input should be 5 or 10", type: "enum" }, { loc: ["body", "prompt"], msg: "Field required" }] }, 422, "duration: Input should be 5 or 10; prompt: Field required"],
    [{ detail: { code: "account_queue_full", message: "Too many queued generations for this account", retryable: true } }, 429, "Too many queued generations for this account"],
    [{ code: "api_key_expired", detail: "This API key has expired." }, 403, "This API key has expired."],
    [{ detail: { code: "model_blocked" } }, 423, "Platform request failed (423, model_blocked)"],
    [null, 500, "Platform request failed (500)"],
  ];
  for (const [body, code, message] of cases) {
    const error = new HiggsfieldError({ kind: "http", status: code, body });
    assert.equal(error.message, message);
  }
  const user = (code, body) => userMessage(new HiggsfieldError({ kind: "http", status: code, body }));
  assert.match(user(401, { detail: "Invalid credentials" }), /unavailable/);
  assert.match(user(403, { code: "api_key_disabled", detail: "This API key is disabled." }), /unavailable/);
  assert.doesNotMatch(user(403, { detail: "Insufficient balance" }), /balance|key/i);
  assert.match(user(423, {}), /not available/);
  assert.match(user(404, {}), /not available/);
  assert.match(user(429, {}), /busy/);
  assert.equal(user(422, { detail: [{ loc: ["body", "duration"], msg: "Input should be 5 or 10" }] }), "duration: Input should be 5 or 10");
  const mismatch = new HiggsfieldError({ kind: "http", status: 422, body: { detail: "Idempotency-Key was already used with different request parameters" } });
  assert.equal(isIdempotencyMismatch(mismatch), true);
  assert.doesNotMatch(userMessage(mismatch), /Idempotency/);
  assert.match(userMessage(new HiggsfieldError({ kind: "network" })), /Could not reach/);
});

test("the client refuses an authorization value that is not a Key header", () => {
  for (const authorization of ["", "test-id:test-secret", "Bearer abc", "Key a b", "Key abc\r\nX: y"]) {
    assert.throws(() => createHiggsfieldClient({ authorization, baseUrl: "https://api.higgsfield.ai" }), /Invalid platform authorization/);
  }
});
