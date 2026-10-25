import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { registerTsResolver } from "./catalog-harness.mjs";

// lib/storage and the copy-source policy after the Phase 3 review (decision
// 13.26): bounded copies (caller's signal, idle timeout, R2 aborts), every
// redirect hop checked, private addresses refused in production, the stored
// type pinned to the key, and multipart uploads for sources without a length.
registerTsResolver();
const keys = await import("../lib/storage/keys.ts");
const { createLocalStorage } = await import("../lib/storage/local.ts");
const { createR2Storage } = await import("../lib/storage/r2.ts");

const USER = "64b000000000000000000001";
const GEN = "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f";
const PNG_1x1 = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c636000010000050001" + "0d0a2db40000000049454e44ae426082", "hex");
const KEY = keys.outputKey(USER, GEN, 0, "png");
const SOURCE = "https://cdn.example.com/out.png";
const png = () => new Response(PNG_1x1, { headers: { "Content-Type": "image/png", "Content-Length": String(PNG_1x1.length) } });

async function localStore(t, overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), "artifix-media-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return createLocalStorage({ root, baseUrl: "http://localhost:3105/", secret: "test-secret-0123456789", ...overrides });
}

/** A local S3 stand-in: `handle(req, body, res)` answers each request; returns the endpoint. */
async function s3Server(t, handle) {
  const { createServer } = await import("node:http");
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => handle(req, Buffer.concat(chunks), res));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

function r2(endpoint, fetch) {
  return createR2Storage({ accountId: "acct123", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "SECRETEXAMPLE", bucket: "artifix-media", publicBaseUrl: "https://media.example.com", endpoint, fetch });
}

/** A body that sends a few bytes and then nothing, until the request's signal aborts (as fetch does). */
function stalledBody(init) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(PNG_1x1.subarray(0, 8));
      init.signal?.addEventListener("abort", () => controller.error(init.signal.reason ?? new Error("aborted")), { once: true });
    },
  });
}

/** A fetch that never answers until its signal aborts. */
const silentFetch = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));

test("minor 5: every redirect hop passes the URL check, and redirects are followed by hand", async (t) => {
  const calls = [];
  const storage = await localStore(t, {
    fetch: async (url, init) => {
      calls.push({ url, redirect: init.redirect });
      if (url === SOURCE) return new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/latest/meta-data" } });
      if (url === "https://cdn.example.com/moved.png") return new Response(null, { status: 301, headers: { Location: "/final.png" } });
      return png();
    },
  });
  const allowUrl = (url) => url.protocol === "https:" && url.hostname === "cdn.example.com";
  await assert.rejects(storage.putFromUrl({ key: KEY, sourceUrl: SOURCE, allowUrl }), /redirect not allowed/);
  assert.deepEqual(calls, [{ url: SOURCE, redirect: "manual" }], "the metadata address is never fetched");
  await assert.rejects(storage.putFromUrl({ key: KEY, sourceUrl: "http://cdn.example.com/out.png", allowUrl }), /source URL not allowed/);
  const stored = await storage.putFromUrl({ key: KEY, sourceUrl: "https://cdn.example.com/moved.png", allowUrl });
  assert.equal(stored.bytes, PNG_1x1.length);
  assert.equal(calls.at(-1).url, "https://cdn.example.com/final.png");
});

test("minor 5: a source that is not media of the output's kind is refused; the stored type is the key's", async (t) => {
  for (const [type, kind] of [["text/html", "image"], ["application/json", "image"], ["video/mp4", "image"]]) {
    const storage = await localStore(t, { fetch: async () => new Response(PNG_1x1, { headers: { "Content-Type": type } }) });
    await assert.rejects(storage.putFromUrl({ key: KEY, sourceUrl: SOURCE, kind }), /not media/, type);
    assert.equal(await storage.statObject(KEY), null);
  }
  const storage = await localStore(t, { fetch: async () => new Response(PNG_1x1, { headers: { "Content-Type": "image/webp" } }) });
  assert.equal((await storage.putFromUrl({ key: KEY, sourceUrl: SOURCE, kind: "image" })).contentType, "image/png");
  await assert.rejects(storage.putFromUrl({ key: `u/${USER}/${GEN}/0.html`, sourceUrl: SOURCE }), /unsupported media type/);
  // The extension always belongs to the output's kind.
  assert.equal(keys.outputExtension("video/mp4", "https://cdn.example.com/x.mp4", "image"), "png");
  assert.equal(keys.outputExtension("image/webp", undefined, "image"), "webp");
  assert.equal(keys.outputExtension(undefined, "https://cdn.example.com/page.html", "video"), "mp4");
  assert.equal(keys.acceptsSourceType(undefined, "image"), true);
  assert.equal(keys.acceptsSourceType("application/octet-stream", "video"), true);
  assert.equal(keys.acceptsSourceType("application/mp4", "video"), true);
  assert.equal(keys.acceptsSourceType("text/plain", "audio"), false);
});

test("C: a stalled source is aborted by the idle timeout, before or after its headers; the caller's signal bounds the copy", async (t) => {
  const quiet = await localStore(t, { fetch: async (url, init) => new Response(stalledBody(init), { headers: { "Content-Type": "image/png" } }) });
  let started = Date.now();
  await assert.rejects(quiet.putFromUrl({ key: KEY, sourceUrl: SOURCE, idleTimeoutMs: 200 }), /write failed|stalled/);
  assert.ok(Date.now() - started < 3000);
  assert.equal(await quiet.statObject(KEY), null, "no partial file");
  const silent = await localStore(t, { fetch: silentFetch });
  started = Date.now();
  await assert.rejects(silent.putFromUrl({ key: KEY, sourceUrl: SOURCE, idleTimeoutMs: 200 }), /source stalled/);
  assert.ok(Date.now() - started < 3000);
  started = Date.now();
  await assert.rejects(silent.putFromUrl({ key: KEY, sourceUrl: SOURCE, signal: AbortSignal.timeout(200) }), /timed out/);
  assert.ok(Date.now() - started < 3000);
});

test("C: an R2 write that never finishes is aborted by the caller's signal", async (t) => {
  // The bucket takes the connection and never answers.
  const endpoint = await s3Server(t, () => {});
  const storage = r2(endpoint, async () => png());
  const started = Date.now();
  await assert.rejects(storage.putFromUrl({ key: KEY, sourceUrl: SOURCE, signal: AbortSignal.timeout(300) }), /R2 write failed/);
  assert.ok(Date.now() - started < 5000, `aborted after ${Date.now() - started} ms`);
});

test("minor 8: a source without Content-Length goes up to R2 in parts, never buffered whole; the type is the key's", async (t) => {
  const seen = [];
  const parts = new Map();
  let object = null;
  const endpoint = await s3Server(t, (req, body, res) => {
    const url = new URL(req.url, "http://x");
    const key = url.pathname.split("/").slice(2).join("/");
    seen.push(`${req.method} ${[...url.searchParams.keys()].sort().join(",")}`);
    if (req.method === "POST" && url.searchParams.has("uploads")) {
      object = { type: req.headers["content-type"], key };
      res.writeHead(200, { "Content-Type": "application/xml" });
      return res.end(`<?xml version="1.0" encoding="UTF-8"?><InitiateMultipartUploadResult><Bucket>artifix-media</Bucket><Key>${key}</Key><UploadId>up-1</UploadId></InitiateMultipartUploadResult>`);
    }
    if (req.method === "PUT" && url.searchParams.get("uploadId") === "up-1") {
      parts.set(Number(url.searchParams.get("partNumber")), body);
      res.writeHead(200, { ETag: `"p${url.searchParams.get("partNumber")}"` });
      return res.end();
    }
    if (req.method === "POST" && url.searchParams.get("uploadId") === "up-1") {
      object.body = Buffer.concat([...parts.entries()].sort(([a], [b]) => a - b).map(([, part]) => part));
      res.writeHead(200, { "Content-Type": "application/xml" });
      return res.end(`<?xml version="1.0" encoding="UTF-8"?><CompleteMultipartUploadResult><Location>x</Location><Bucket>artifix-media</Bucket><Key>${key}</Key><ETag>"done"</ETag></CompleteMultipartUploadResult>`);
    }
    res.writeHead(400);
    res.end();
  });
  const size = 9 * 1024 * 1024 + 123;
  const payload = Buffer.alloc(size);
  for (let n = 0; n < size; n++) payload[n] = n % 251;
  PNG_1x1.copy(payload);
  // Chunked with no Content-Length; the source calls it webp, the key says png.
  const storage = r2(endpoint, async () => new Response(new ReadableStream({
    start(controller) {
      for (let at = 0; at < size; at += 256 * 1024) controller.enqueue(payload.subarray(at, Math.min(size, at + 256 * 1024)));
      controller.close();
    },
  }), { headers: { "Content-Type": "image/webp" } }));
  const stored = await storage.putFromUrl({ key: KEY, sourceUrl: SOURCE, kind: "image" });
  assert.deepEqual([stored.bytes, stored.contentType], [size, "image/png"]);
  assert.deepEqual([object.key, object.type], [KEY, "image/png"]);
  assert.ok(object.body.equals(payload), "every byte, in order");
  assert.ok(parts.size >= 2, `${parts.size} parts`);
  assert.equal(seen[0], "POST uploads", seen.join(" | "));
  assert.deepEqual(Buffer.from(stored.head.subarray(0, PNG_1x1.length)), PNG_1x1);
});

test("minor 5: copy sources are https only, and in production every host must resolve to public addresses", async () => {
  const { isAllowedCopySource, isPrivateAddress } = await import("../lib/generations/media.ts");
  for (const address of ["10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "127.0.0.1", "0.0.0.0", "169.254.169.254", "100.64.0.1", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "2002:a00:1::1", "not-an-ip"])
    assert.equal(isPrivateAddress(address), true, address);
  for (const address of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "::ffff:8.8.8.8"])
    assert.equal(isPrivateAddress(address), false, address);
  const production = (answer) => ({ production: true, resolve: async () => { if (answer instanceof Error) throw answer; return answer; } });
  const check = (url, options) => isAllowedCopySource(new URL(url), options);
  assert.equal(await check("https://cdn.example.com/a.png", production(["93.184.216.34"])), true);
  assert.equal(await check("https://cdn.example.com/a.png", production(["93.184.216.34", "10.0.0.5"])), false, "any private answer refuses");
  assert.equal(await check("https://cdn.example.com/a.png", production([])), false);
  assert.equal(await check("https://cdn.example.com/a.png", production(new Error("ENOTFOUND"))), false);
  assert.equal(await check("https://127.0.0.1/a.png", production(["8.8.8.8"])), false);
  assert.equal(await check("https://[::1]/a.png", production(["8.8.8.8"])), false);
  assert.equal(await check("https://169.254.169.254/latest", production(["8.8.8.8"])), false);
  assert.equal(await check("https://metadata.internal/a.png", production(["8.8.8.8"])), false);
  assert.equal(await check("http://cdn.example.com/a.png", production(["93.184.216.34"])), false);
  assert.equal(await check("http://127.0.0.1:4013/media/a.png", production(["127.0.0.1"])), false, "never the loopback mock in production");
  assert.equal(await check("https://user:pass@cdn.example.com/a.png", production(["93.184.216.34"])), false);
  assert.equal(await check("ftp://cdn.example.com/a.png", production(["93.184.216.34"])), false);
  assert.equal(await check("https://cdn.example.com/a.png", { production: false, resolve: async () => { throw new Error("no DNS in development"); } }), true);
});
