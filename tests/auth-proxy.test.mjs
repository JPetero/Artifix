import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// proxy.ts redirects signed-out visitors of the account areas to /login,
// plus the pure helpers the login pages rely on (callbackUrl, error codes).
const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier;
    try { return nextResolve(target, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && target.startsWith("next/")) return nextResolve(`${target}.js`, context);
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error;
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context);
      if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context);
      throw error;
    }
  },
});

const { NextRequest } = await import("next/server.js");
const { proxy, config } = await import("../proxy.ts");
const { safeCallbackPath, magicLinkLifetimeLabel, MAGIC_LINK_MAX_AGE_SECONDS } = await import("../lib/auth/constants.ts");
const { authErrorMessage } = await import("../lib/auth/error-messages.ts");

const ORIGIN = "http://localhost:3000";
const request = (path, cookie) => new NextRequest(new URL(path, ORIGIN), { headers: cookie ? { cookie } : {} });

test("signed-out visitors of /assets, /account and /admin go to /login with a callbackUrl", () => {
  for (const path of ["/assets", "/assets/videos?page=2", "/account", "/account/billing", "/admin", "/admin/users", "/link-pages", "/link-pages/abc", "/cast", "/cast/abc", "/films", "/films/abc", "/workflows"]) {
    const response = proxy(request(path));
    assert.equal(response.status, 307, path);
    const location = new URL(response.headers.get("location"));
    assert.equal(location.origin, ORIGIN);
    assert.equal(location.pathname, "/login");
    assert.equal(location.searchParams.get("callbackUrl"), path);
  }
});

test("a session cookie (http or https name) lets the request through; pages still call auth()", () => {
  for (const cookie of ["authjs.session-token=abc", "__Secure-authjs.session-token=abc"]) {
    const response = proxy(request("/assets", cookie));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-middleware-next"), "1");
  }
  assert.equal(proxy(request("/assets", "authjs.session-token=")).status, 307, "an empty cookie is no session");
  assert.equal(proxy(request("/assets", "other=1")).status, 307);
});

test("other paths pass; the matcher covers every page but static build output", () => {
  for (const path of ["/", "/login", "/assetsfoo", "/pricing", "/api/auth/session", "/l/maya"]) {
    assert.equal(proxy(request(path)).status, 200, path);
  }
  const [matcher] = config.matcher;
  const source = new RegExp(`^${matcher.source}$`);
  for (const path of ["/", "/image", "/assets", "/admin/users", "/api/upload", "/login"]) assert.ok(source.test(path), path);
  for (const path of ["/_next/static/chunks/a.js", "/_next/image", "/favicon.ico", "/icon.svg"]) assert.ok(!source.test(path), path);
  assert.ok(matcher.missing.some((rule) => rule.key === "next-router-prefetch"));
});

test("every proxied response, redirects included, carries a nonce CSP that the request carries too", () => {
  const passed = proxy(request("/image"));
  const csp = passed.headers.get("content-security-policy");
  const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1];
  assert.ok(nonce && nonce.length >= 22, "a 128-bit nonce");
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(passed.headers.get("x-middleware-override-headers") ?? "", /content-security-policy/);
  assert.equal(passed.headers.get("x-middleware-request-content-security-policy"), csp);
  const other = proxy(request("/image")).headers.get("content-security-policy");
  assert.notEqual(other, csp, "a fresh nonce per request");
  assert.match(proxy(request("/assets")).headers.get("content-security-policy"), /frame-ancestors/);
});

test("callbackUrl only ever points back into this site", () => {
  assert.equal(safeCallbackPath("/assets?tab=video"), "/assets?tab=video");
  for (const bad of ["https://evil.example.com", "//evil.example.com", "/\\evil.example.com", "javascript:alert(1)", "", undefined, 42, "/login", "/login/check-email", "/x\u0000y"]) {
    assert.equal(safeCallbackPath(bad), "/", String(bad));
  }
});

test("Auth.js error codes map to plain messages and the link lifetime matches maxAge", () => {
  assert.match(authErrorMessage("Verification"), /expired or was already used/);
  assert.match(authErrorMessage("Configuration"), /temporarily unavailable/);
  assert.equal(authErrorMessage("<script>"), authErrorMessage(undefined));
  assert.equal(authErrorMessage("constructor"), authErrorMessage(undefined));
  assert.equal(MAGIC_LINK_MAX_AGE_SECONDS, 86400);
  assert.equal(magicLinkLifetimeLabel(), "24 hours");
  assert.equal(magicLinkLifetimeLabel(3600), "1 hour");
  assert.equal(magicLinkLifetimeLabel(600), "10 minutes");
});
