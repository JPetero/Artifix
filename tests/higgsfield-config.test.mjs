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
const { getHiggsfieldConfig, toAuthorizationHeader, HiggsfieldCredentialsError } = await import("../lib/higgsfield/config.ts");
const { resetEnvCache, ConfigError } = await import("../lib/env.ts");

const SECRET = "hfSecretValue456";


/** Runs `fn` with only these HF_* variables set, then restores the environment. */
function withEnv(values, fn) {
  const keys = ["HF_CREDENTIALS", "HF_API_BASE_URL"];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, values);
  resetEnvCache();
  try { return fn(); }
  finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    resetEnvCache();
  }
}

test("HF_CREDENTIALS becomes the documented Key id:secret header", () => {
  withEnv({ HF_CREDENTIALS: `keyid123:${SECRET}`, HF_API_BASE_URL: "https://api.higgsfield.ai/" }, () => {
    assert.deepEqual(getHiggsfieldConfig(), {
      baseUrl: "https://api.higgsfield.ai",
      authorization: `Key keyid123:${SECRET}`,
    });
  });
  withEnv({ HF_CREDENTIALS: `keyid123:${SECRET}` }, () => {
    assert.equal(getHiggsfieldConfig().baseUrl, "https://api.higgsfield.ai");
  });
});

test("the header builder trims and allows a colon inside the secret", () => {
  assert.equal(toAuthorizationHeader(`  keyid:${SECRET}\n`), `Key keyid:${SECRET}`);
  assert.equal(toAuthorizationHeader("keyid:sec:ret"), "Key keyid:sec:ret");
});

test("malformed credentials, whitespace and control characters are rejected without echoing the secret", () => {
  for (const value of [
    "",
    "   ",
    SECRET,
    `:${SECRET}`,
    "keyid:",
    `key id:${SECRET}`,
    `keyid:${SECRET} extra`,
    `keyid:${SECRET}\r\nInjected: value`,
    `keyid:${SECRET}\0`,
    `keyid:\t${SECRET}`,
    `keyid:sëcret${SECRET}`,
  ]) {
    assert.throws(
      () => toAuthorizationHeader(value),
      (error) => error instanceof HiggsfieldCredentialsError && !error.message.includes(SECRET),
      JSON.stringify(value)
    );
  }
});

test("missing or invalid HF_CREDENTIALS raise a ConfigError that names the variable, not the value", () => {
  withEnv({}, () => {
    assert.throws(getHiggsfieldConfig, (error) => error instanceof ConfigError && /Missing HF_CREDENTIALS/.test(error.message));
  });
  for (const bad of [`no-colon-${SECRET}`, `keyid:${SECRET} x`]) {
    withEnv({ HF_CREDENTIALS: bad }, () => {
      assert.throws(
        getHiggsfieldConfig,
        (error) => error instanceof ConfigError && /Invalid HF_CREDENTIALS/.test(error.message) && !error.message.includes(SECRET)
      );
    });
  }
});

test("only plain-http loopback URLs count as the local mock", async () => {
  const { isLoopbackHttpUrl } = await import("../lib/higgsfield/config.ts");
  for (const url of ["http://localhost:4010", "http://127.0.0.1:4011/x", "http://[::1]:4010"]) assert.equal(isLoopbackHttpUrl(url), true, url);
  for (const url of ["https://localhost:4010", "http://api.higgsfield.ai", "http://10.0.0.1", "not a url"]) assert.equal(isLoopbackHttpUrl(url), false, url);
});
