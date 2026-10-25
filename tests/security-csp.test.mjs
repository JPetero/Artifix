import assert from "node:assert/strict";
import { test } from "node:test";

// lib/security/csp.ts: the Content-Security-Policy proxy.ts sends (brief §10, decision 13.35).
const { buildCsp, parseMediaHosts, originOf } = await import("../lib/security/csp.ts");

const directive = (csp, name) => csp.split("; ").find((part) => part.startsWith(`${name} `))?.split(" ").slice(1) ?? null;

test("production: nonce scripts only, no eval, no inline script, framing refused, https upgraded", () => {
  const csp = buildCsp({ nonce: "abc123", development: false });
  assert.deepEqual(directive(csp, "script-src"), ["'self'", "'nonce-abc123'", "'strict-dynamic'"]);
  assert.deepEqual(directive(csp, "frame-ancestors"), ["'none'"]);
  assert.deepEqual(directive(csp, "object-src"), ["'none'"]);
  assert.deepEqual(directive(csp, "base-uri"), ["'self'"]);
  assert.deepEqual(directive(csp, "frame-src"), ["'none'"]);
  assert.ok(csp.split("; ").includes("upgrade-insecure-requests"));
  assert.ok(!csp.includes("unsafe-eval"));
  assert.ok(!directive(csp, "script-src").includes("'unsafe-inline'"));
  assert.ok(!csp.includes("localhost"));
  assert.deepEqual(directive(csp, "form-action"), ["'self'"]);
  assert.ok(!csp.includes("paddle"), "no Paddle hosts without a client token");
});

test("Paddle: the CDN, the checkout frame and Paddle.js's API hosts, per environment", () => {
  const live = buildCsp({ nonce: "n", development: false, mediaHosts: ["https://cdn.example.net"], paddle: "production" });
  assert.deepEqual(directive(live, "frame-src"), ["https://buy.paddle.com"]);
  assert.ok(directive(live, "script-src").includes("https://cdn.paddle.com"));
  assert.ok(directive(live, "style-src").includes("https://cdn.paddle.com"));
  assert.ok(directive(live, "img-src").includes("https://cdn.paddle.com"));
  for (const host of ["https://cdn.paddle.com", "https://create-checkout.paddle.com", "https://api.paddle.com", "https://public.profitwell.com"])
    assert.ok(directive(live, "connect-src").includes(host), host);
  assert.ok(!live.includes("sandbox-"));
  const sandbox = buildCsp({ nonce: "n", development: false, paddle: "sandbox" });
  assert.deepEqual(directive(sandbox, "frame-src"), ["https://sandbox-buy.paddle.com"]);
  for (const host of ["https://sandbox-cdn.paddle.com", "https://sandbox-create-checkout.paddle.com", "https://sandbox-api.paddle.com"])
    assert.ok(directive(sandbox, "connect-src").includes(host), host);
  assert.ok(!directive(sandbox, "frame-src").includes("https://buy.paddle.com"));
  assert.deepEqual(directive(sandbox, "form-action"), ["'self'"]);
});

test("R2: the public origin serves media and downloads, the S3 endpoint takes uploads", () => {
  const csp = buildCsp({
    nonce: "n",
    development: false,
    r2PublicBaseUrl: "https://media.artifix.ai/some/path",
    r2AccountId: "0123456789ABCDEF0123456789abcdef",
    mediaHosts: ["https://cdn.example.net"],
  });
  assert.deepEqual(directive(csp, "img-src"), ["'self'", "https://media.artifix.ai", "https://cdn.example.net", "data:", "blob:"]);
  assert.deepEqual(directive(csp, "media-src"), ["'self'", "https://media.artifix.ai", "https://cdn.example.net", "blob:"]);
  assert.deepEqual(directive(csp, "connect-src"), [
    "'self'",
    "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    "https://media.artifix.ai",
    "https://cdn.example.net",
  ]);
});

test("without CSP_MEDIA_HOSTS, media (never scripts or connections) may come from any https host", () => {
  const csp = buildCsp({ nonce: "n", development: false, r2PublicBaseUrl: "https://media.artifix.ai" });
  assert.ok(directive(csp, "img-src").includes("https:"));
  assert.ok(directive(csp, "media-src").includes("https:"));
  assert.ok(!directive(csp, "connect-src").includes("https:"));
  assert.ok(!directive(csp, "script-src").includes("https:"));
});

test("development adds eval, the HMR socket and loopback media for the local mocks", () => {
  const csp = buildCsp({ nonce: "n", development: true });
  assert.ok(directive(csp, "script-src").includes("'unsafe-eval'"));
  assert.ok(directive(csp, "connect-src").includes("ws:"));
  assert.ok(directive(csp, "img-src").includes("http://127.0.0.1:*"));
  assert.ok(!csp.includes("upgrade-insecure-requests"));
});

test("CSP_MEDIA_HOSTS keeps http(s) origins only, deduplicated", () => {
  assert.deepEqual(parseMediaHosts(" https://a.example.com/x , javascript:alert(1), https://a.example.com,http://b.example.com ,,"), [
    "https://a.example.com",
    "http://b.example.com",
  ]);
  assert.deepEqual(parseMediaHosts(undefined), []);
  assert.equal(originOf("not a url"), null);
  assert.equal(originOf("data:text/html,x"), null);
});

test("an S3-compatible store (R2_ENDPOINT, 13.48) takes uploads instead of the R2 host", () => {
  const csp = buildCsp({ nonce: "n", development: false, r2AccountId: "abc123", r2Endpoint: "https://s3.us-west-004.backblazeb2.com" });
  assert.ok(directive(csp, "connect-src").includes("https://s3.us-west-004.backblazeb2.com"));
  assert.ok(!directive(csp, "connect-src").some((s) => s.includes("r2.cloudflarestorage.com")));
});
