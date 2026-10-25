import assert from "node:assert/strict";
import { test } from "node:test";

import { registerTsResolver } from "./catalog-harness.mjs";

// Resolve extensionless and @/ TypeScript imports, as Next.js does.
registerTsResolver();

const { createHiggsfieldClient } = await import("../lib/higgsfield/client.ts");
const { uploadMedia } = await import("../generation/upload.ts");
const { parseUploadTicket } = await import("../generation/upload-contract.ts");

const ticket = {
  upload_url: "https://storage.example.com/reference.png?signature=test",
  public_url: "https://cdn.example.com/reference.png",
  content_type: "image/png",
  upload_headers: {
    "Content-Type": "image/png",
    "x-amz-tagging": "retention=temporary",
  },
};

function client(fetch) {
  return createHiggsfieldClient({ authorization: "Key test-id:test-secret", baseUrl: "https://api.higgsfield.ai", fetch, sleep: async () => {} });
}

function png() {
  return new File([new Uint8Array([137, 80, 78, 71])], "reference.png", { type: "image/png" });
}

test("platform requests a signed upload URL using server credentials", async (t) => {
  t.mock.method(console, "info", () => {});
  const api = client(async (url, options) => {
    assert.equal(url, "https://api.higgsfield.ai/files/generate-upload-url");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Key test-id:test-secret");
    assert.deepEqual(JSON.parse(options.body), { content_type: "image/png" });
    return Response.json(ticket);
  });
  assert.deepEqual(await api.createUpload("image/png"), ticket);
});

test("platform does not log signed storage URLs", async (t) => {
  const log = t.mock.method(console, "info", () => {});
  await client(async () => Response.json(ticket)).createUpload("image/png");
  assert.ok(!JSON.stringify(log.mock.calls).includes("signature=test"));
});

test("unsupported content types are rejected before calling the platform", async () => {
  let calls = 0;
  const api = client(async () => { calls++; return Response.json(ticket); });
  for (const type of ["image/svg+xml", "text/html", "", null]) {
    await assert.rejects(() => api.createUpload(type), /Unsupported file type/);
  }
  assert.equal(calls, 0);
});

test("platform upload failures preserve the HTTP status", async (t) => {
  t.mock.method(console, "info", () => {});
  const api = client(async () => Response.json({ detail: "Invalid credentials" }, { status: 401 }));
  await assert.rejects(() => api.createUpload("image/png"), (error) => error.status === 401);
});

test("malformed upload tickets are rejected", async (t) => {
  t.mock.method(console, "info", () => {});
  for (const invalid of [
    {},
    { ...ticket, upload_url: "http://storage.example.com/file" },
    { ...ticket, public_url: "javascript:alert(1)" },
    { ...ticket, content_type: "image/jpeg" },
    { ...ticket, upload_headers: null },
    { ...ticket, upload_headers: { "Content-Type": "image/jpeg" } },
    { ...ticket, upload_headers: { ...ticket.upload_headers, Authorization: "Key test-id:test-secret" } },
  ]) {
    await assert.rejects(() => client(async () => Response.json(invalid)).createUpload("image/png"), /Invalid upload response/);
  }
});

test("browser PUT forwards signed headers and bytes, never platform credentials", async (t) => {
  const file = png();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return calls.length === 1 ? Response.json(ticket) : new Response(null, { status: 200 });
  });
  assert.deepEqual(await uploadMedia(file), { url: ticket.public_url });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/api/upload");
  // The size is part of the request, so the presign can sign Content-Length.
  assert.deepEqual(JSON.parse(calls[0].options.body), { contentType: "image/png", bytes: file.size });
  assert.equal(calls[1].url, ticket.upload_url);
  assert.equal(calls[1].options.method, "PUT");
  assert.deepEqual(calls[1].options.headers, ticket.upload_headers);
  assert.equal(calls[1].options.body, file);
  assert.equal(calls[1].options.credentials, "omit");
});

test("browser shows the sign-in message without attempting the PUT", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Sign in to upload references." }, { status: 401 }));
  await assert.rejects(() => uploadMedia(png()), /Sign in to upload references\./);
  assert.equal(fetch.mock.callCount(), 1);
});

test("browser handles an unexpected non-JSON route error", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("<html>server error</html>", { status: 500 }));
  await assert.rejects(() => uploadMedia(png()), /Could not prepare reference upload/);
});

test("browser rejects malformed tickets before attempting storage upload", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ upload_url: ticket.upload_url }));
  await assert.rejects(() => uploadMedia(png()), /Invalid upload response/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("storage failures do not return a public URL", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1 ? Response.json(ticket) : new Response(null, { status: 403 }));
  await assert.rejects(() => uploadMedia(png()), /Reference upload failed \(403\)/);
});

test("browser rejects unsupported files before requesting a signed URL", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(ticket));
  await assert.rejects(() => uploadMedia(new File(["<svg/>"], "reference.svg", { type: "image/svg+xml" })), /Unsupported file type/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("tickets may use plain http only on loopback hosts (the development store and the mock)", () => {
  const local = { ...ticket, upload_url: "http://localhost:3105/media/u/x/uploads/a.png?exp=1&sig=2", public_url: "http://localhost:3105/media/u/x/uploads/a.png" };
  assert.deepEqual(parseUploadTicket(local, "image/png"), local);
  assert.deepEqual(parseUploadTicket({ ...local, upload_url: "http://127.0.0.1:4011/upload/x" }, "image/png").upload_url, "http://127.0.0.1:4011/upload/x");
  for (const bad of ["http://storage.example.com/x", "http://10.0.0.2/x", "http://user:pw@localhost/x"])
    assert.throws(() => parseUploadTicket({ ...local, upload_url: bad }, "image/png"), /Invalid upload response/, bad);
});

test("in production, loopback http tickets are refused too", () => {
  const saved = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const local = { ...ticket, upload_url: "http://localhost:3105/media/a.png?sig=2", public_url: "http://localhost:3105/media/a.png" };
    assert.throws(() => parseUploadTicket(local, "image/png"), /Invalid upload response/);
    assert.deepEqual(parseUploadTicket(ticket, "image/png"), ticket);
  } finally {
    if (saved === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = saved;
  }
});

test("browser refuses oversized files before requesting a ticket", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(ticket));
  const big = new File([new Uint8Array(11 * 1024 * 1024)], "big.png", { type: "image/png" });
  await assert.rejects(() => uploadMedia(big), /too large/);
  assert.equal(fetch.mock.callCount(), 0);
});
