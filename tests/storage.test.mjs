import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { registerTsResolver } from "./catalog-harness.mjs";

// lib/storage: key layout, the local development driver end to end (copy,
// presigned PUT, stat, delete), the R2 presign's signed headers (offline),
// and the ownership check on URLs.
registerTsResolver();
const keys = await import("../lib/storage/keys.ts");
const { createLocalStorage } = await import("../lib/storage/local.ts");
const { createR2Storage } = await import("../lib/storage/r2.ts");
const { parseUploadTicket } = await import("../generation/upload-contract.ts");

const USER = "64b000000000000000000001";
const GEN = "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f";
const PNG_1x1 = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c636000010000050001" + "0d0a2db40000000049454e44ae426082", "hex");

test("keys follow u/{userId}/{generationId}/{n}.{ext} and u/{userId}/uploads/{uuid}.{ext}", () => {
  assert.equal(keys.outputKey(USER, GEN, 0, "png"), `u/${USER}/${GEN}/0.png`);
  assert.equal(keys.uploadKey(USER, GEN, "mp4"), `u/${USER}/uploads/${GEN}.mp4`);
  assert.equal(keys.userPrefix(USER), `u/${USER}/`);
  for (const bad of ["../x", "u/a/../b/c.png", "u/a/b", `u/${USER}/x/.hidden`, "s3/x/y/z.png", `u/${USER}/a b/c.png`]) assert.equal(keys.isValidKey(bad), false, bad);
  assert.throws(() => keys.outputKey("../etc", GEN, 0, "png"));
  assert.throws(() => keys.outputKey(USER, GEN, -1, "png"));
  assert.throws(() => keys.uploadKey(USER, GEN, "p/ng"));
});

test("extensions come from the content type, then the source URL, then the kind", () => {
  assert.equal(keys.extensionFor("image/jpeg"), "jpg");
  assert.equal(keys.extensionFor("audio/x-wav"), "wav");
  assert.equal(keys.extensionFor(undefined, "https://cdn.example.com/a/b/out.WEBP?sig=1"), "webp");
  assert.equal(keys.extensionFor(undefined, "https://cdn.example.com/a/b/out.jpeg"), "jpg");
  assert.equal(keys.extensionFor(undefined, "https://cdn.example.com/x", "video"), "mp4");
  assert.equal(keys.extensionFor("application/x-unknown", undefined, "image"), "png");
  assert.equal(keys.contentTypeForKey(`u/${USER}/${GEN}/0.mp4`), "video/mp4");
  assert.equal(keys.normalizeContentType("Image/PNG; charset=binary"), "image/png");
  assert.equal(keys.normalizeContentType("nonsense"), undefined);
});

async function localStore(t, overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), "artifix-media-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const storage = createLocalStorage({ root, baseUrl: "http://localhost:3105/", secret: "test-secret-0123456789", ...overrides });
  return { root, storage };
}

test("local driver: a copy streams the source to .data-style files and reports bytes, type and head", async (t) => {
  const { root, storage } = await localStore(t, {
    fetch: async (url, init) => {
      assert.equal(init.credentials, "omit");
      assert.equal(url, "https://cdn.example.com/out.png");
      return new Response(PNG_1x1, { headers: { "Content-Type": "image/png", "Content-Length": String(PNG_1x1.length) } });
    },
  });
  const key = keys.outputKey(USER, GEN, 0, "png");
  const stored = await storage.putFromUrl({ key, sourceUrl: "https://cdn.example.com/out.png" });
  assert.equal(stored.url, `http://localhost:3105/media/${key}`);
  assert.equal(stored.bytes, PNG_1x1.length);
  assert.equal(stored.contentType, "image/png");
  assert.deepEqual(Buffer.from(stored.head), PNG_1x1);
  assert.deepEqual(await readFile(join(root, "u", USER, GEN, "0.png")), PNG_1x1);
  assert.deepEqual(await storage.statObject(key), { bytes: PNG_1x1.length, contentType: "image/png" });
  assert.equal(storage.keyFromUrl(stored.url), key);
  assert.equal(storage.keyFromUrl("https://evil.example.com/media/" + key), null);
  await storage.deleteObject(key);
  await storage.deleteObject(key);
  assert.equal(await storage.statObject(key), null);
});

test("local driver: a source that fails, lies about its length or is too large leaves nothing behind", async (t) => {
  const key = keys.outputKey(USER, GEN, 1, "mp4");
  const cases = [
    [() => new Response("nope", { status: 404 }), /source answered 404/],
    [() => new Response(new Uint8Array(10), { headers: { "Content-Length": "20" } }), /ended early|write failed|larger/],
    [() => new Response(new Uint8Array(10), { headers: { "Content-Length": "10" } }), /too large/, 5],
  ];
  for (const [answer, pattern, maxBytes] of cases) {
    const { storage } = await localStore(t, { fetch: async () => answer() });
    await assert.rejects(storage.putFromUrl({ key, sourceUrl: "https://cdn.example.com/v.mp4", ...(maxBytes ? { maxBytes } : {}) }), pattern);
    assert.equal(await storage.statObject(key), null);
  }
});

test("local driver: presigned PUTs are same-origin tickets bound to key, type, size and expiry", async (t) => {
  let now = Date.parse("2026-10-25T12:00:00Z");
  const { storage } = await localStore(t, { now: () => now });
  const key = keys.uploadKey(USER, GEN, "png");
  const ticket = await storage.presignUpload({ key, contentType: "image/png", bytes: PNG_1x1.length });
  // The template's contract, so generation/upload.ts keeps working.
  assert.deepEqual(parseUploadTicket(ticket, "image/png"), ticket);
  assert.equal(ticket.public_url, `http://localhost:3105/media/${key}`);
  assert.deepEqual(ticket.upload_headers, { "Content-Type": "image/png" });
  const url = new URL(ticket.upload_url);
  const signature = { key, contentType: "image/png", bytes: PNG_1x1.length, exp: Number(url.searchParams.get("exp")), sig: url.searchParams.get("sig") };
  assert.equal(storage.verifyUpload(signature), true);
  assert.equal(storage.verifyUpload({ ...signature, bytes: signature.bytes + 1 }), false, "size is signed");
  assert.equal(storage.verifyUpload({ ...signature, contentType: "image/jpeg" }), false, "type is signed");
  assert.equal(storage.verifyUpload({ ...signature, key: keys.uploadKey(USER, "0b5c1f0e-7a1d-4e2b-8c3d-9e0f1a2b3c4d", "png") }), false);
  await storage.writeUpload(key, new Response(PNG_1x1).body, PNG_1x1.length);
  assert.equal((await storage.statObject(key)).bytes, PNG_1x1.length);
  await assert.rejects(storage.writeUpload(key, new Response(Buffer.concat([PNG_1x1, PNG_1x1])).body, PNG_1x1.length));
  assert.equal((await storage.statObject(key)).bytes, PNG_1x1.length, "a failed write keeps the old file");
  now += 16 * 60_000;
  assert.equal(storage.verifyUpload(signature), false, "expired");
});

test("R2 presigned PUTs sign content-type and content-length, carry no checksum, and point at the bucket", async () => {
  const storage = createR2Storage({ accountId: "acct123", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "SECRETEXAMPLE", bucket: "artifix-media", publicBaseUrl: "https://media.example.com/" });
  const key = keys.uploadKey(USER, GEN, "png");
  const ticket = await storage.presignUpload({ key, contentType: "image/png", bytes: 1234 });
  const url = new URL(ticket.upload_url);
  assert.equal(url.origin, "https://acct123.r2.cloudflarestorage.com");
  assert.equal(url.pathname, `/artifix-media/${key}`);
  assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "900");
  assert.ok(![...url.searchParams.keys()].some((name) => /checksum/i.test(name)), "no SDK checksum parameters");
  assert.equal(ticket.public_url, `https://media.example.com/${key}`);
  assert.deepEqual(ticket.upload_headers, { "Content-Type": "image/png" });
  assert.deepEqual(parseUploadTicket(ticket, "image/png"), ticket);
  assert.equal(storage.keyFromUrl(`https://media.example.com/${key}`), key);
  assert.equal(storage.keyFromUrl("https://media.example.com/other/x.png"), null);
  assert.ok(!ticket.upload_url.includes("SECRETEXAMPLE"));
});

test("isOwnedUrl accepts only our storage URLs under the user's own prefix", async (t) => {
  const { resetEnvCache } = await import("../lib/env.ts");
  const saved = { APP_URL: process.env.APP_URL };
  process.env.APP_URL = "http://localhost:3105";
  for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_BASE_URL"]) delete process.env[key];
  resetEnvCache();
  t.after(() => { if (saved.APP_URL === undefined) delete process.env.APP_URL; else process.env.APP_URL = saved.APP_URL; resetEnvCache(); });
  const { isOwnedUrl, storageDriver } = await import("../lib/storage/index.ts");
  assert.equal(storageDriver(), "local");
  assert.equal(isOwnedUrl(`http://localhost:3105/media/u/${USER}/${GEN}/0.png`, USER), true);
  assert.equal(isOwnedUrl(`http://localhost:3105/media/u/${USER}/uploads/${GEN}.png`, USER), true);
  assert.equal(isOwnedUrl(`http://localhost:3105/media/u/64b000000000000000000002/${GEN}/0.png`, USER), false);
  assert.equal(isOwnedUrl(`https://cdn.example.com/media/u/${USER}/${GEN}/0.png`, USER), false);
  assert.equal(isOwnedUrl(`http://localhost:3105/media/u/${USER}/${GEN}/0.png`, "../x"), false);
});

test("R2 driver: copies stream into PutObject with the source's length and type; head and delete work", async (t) => {
  const { createServer } = await import("node:http");
  const objects = new Map();
  const seen = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const path = new URL(req.url, "http://x").pathname;
      seen.push({ method: req.method, url: path, headers: req.headers, bytes: body.length });
      if (req.method === "PUT") { objects.set(path, { body, type: req.headers["content-type"] }); res.writeHead(200, { ETag: '"x"' }); return res.end(); }
      if (req.method === "HEAD") {
        const object = objects.get(path);
        if (!object) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { "Content-Length": object.body.length, "Content-Type": object.type });
        return res.end();
      }
      if (req.method === "DELETE") { objects.delete(path); res.writeHead(204); return res.end(); }
      res.writeHead(400); res.end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const storage = createR2Storage({
    accountId: "acct123", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "SECRETEXAMPLE", bucket: "artifix-media", publicBaseUrl: "https://media.example.com", endpoint,
    fetch: async () => new Response(PNG_1x1, { headers: { "Content-Type": "image/png", "Content-Length": String(PNG_1x1.length) } }),
  });
  const key = keys.outputKey(USER, GEN, 0, "png");
  const stored = await storage.putFromUrl({ key, sourceUrl: "https://cdn.example.com/out.png" });
  assert.deepEqual([stored.url, stored.bytes, stored.contentType], [`https://media.example.com/${key}`, PNG_1x1.length, "image/png"]);
  const put = seen.find((request) => request.method === "PUT");
  assert.equal(put.url, `/artifix-media/${key}`);
  assert.equal(put.headers["content-length"], String(PNG_1x1.length));
  assert.equal(put.headers["content-type"], "image/png");
  assert.equal(put.bytes, PNG_1x1.length);
  assert.ok(!Object.keys(put.headers).some((name) => name.startsWith("x-amz-checksum")), "no checksum headers");
  assert.deepEqual(await storage.statObject(key), { bytes: PNG_1x1.length, contentType: "image/png" });
  await storage.deleteObject(key);
  assert.equal(await storage.statObject(key), null);
});
