import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier;
    try { return nextResolve(target, context); }
    catch (error) {
      // next/server is CommonJS without an exports map: Node needs the extension.
      if (error.code === "ERR_MODULE_NOT_FOUND" && target.startsWith("next/")) return nextResolve(`${target}.js`, context);
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error;
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context);
      if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context);
      throw error;
    }
  },
});
const { POST } = await import("../app/api/upload/route.ts");

function request(headers = {}, body = { contentType: "image/png" }) {
  return new Request("http://localhost:3000/api/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("signed-out uploads get 401 and the sign-in message, before any platform call", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  const response = await POST(request({ Origin: "http://localhost:3000" }));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error: "Sign in to upload references." });
  assert.equal(fetch.mock.callCount(), 0);
});

test("cross-origin requests are rejected first", async () => {
  const response = await POST(request({ Origin: "https://evil.example.com" }));
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Cross-origin/);
});
