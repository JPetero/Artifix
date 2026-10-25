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
const schema = await import("../lib/env-schema.ts");
const env = await import("../lib/env.ts");

const SECRETS = {
  AUTH_SECRET: "auth-secret-0123456789abcdefghijklmnop",
  AUTH_RESEND_KEY: "re_resendSecretValue123",
  MONGODB_URI: "mongodb+srv://user:dbPassword123@cluster0.example.mongodb.net/",
  HF_CREDENTIALS: "keyid123:hfSecretValue456",
  HF_WEBHOOK_SECRET: "hf-webhook-secret-0123456789abcdefghij",
  HF_WEBHOOK_BASE_URL: "https://hooks.example.com",
  PADDLE_API_KEY: "pdl_sdbx_apikey_paddleSecretValue_0123",
  PADDLE_WEBHOOK_SECRET: "pdl_ntfset_paddleWebhookValue",
  NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "test_clientTokenValue",
  PADDLE_PRICE_STARTER_MONTHLY: "pri_11111111111111111111111111",
  PADDLE_PRICE_STARTER_ANNUAL: "pri_22222222222222222222222222",
  PADDLE_PRICE_PLUS_MONTHLY: "pri_33333333333333333333333333",
  PADDLE_PRICE_PLUS_ANNUAL: "pri_44444444444444444444444444",
  PADDLE_PRICE_ULTRA_MONTHLY: "pri_55555555555555555555555555",
  PADDLE_PRICE_ULTRA_ANNUAL: "pri_66666666666666666666666666",
  PADDLE_PRICE_TOPUP_SMALL: "pri_77777777777777777777777777",
  PADDLE_PRICE_TOPUP_MEDIUM: "pri_88888888888888888888888888",
  PADDLE_PRICE_TOPUP_LARGE: "pri_99999999999999999999999999",
  R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  R2_ACCESS_KEY_ID: "r2AccessKeyValue",
  R2_SECRET_ACCESS_KEY: "r2SecretAccessValue",
  R2_BUCKET: "artifix-media",
  R2_PUBLIC_BASE_URL: "https://media.example.com/",
  CRON_SECRET: "cron-secret-0123456789abcdefghijklmnop",
};
const SECRET_FRAGMENTS = ["auth-secret-0123", "re_resendSecret", "dbPassword123", "hfSecretValue456", "hf-webhook-secret", "paddleSecretValue", "paddleWebhookValue", "r2SecretAccess", "cron-secret-0123"];

function silent() {
  const messages = [];
  return { warn: (message) => messages.push(message), messages };
}

test("defaults apply when nothing is set", () => {
  const result = schema.parseServerEnv({});
  assert.deepEqual(result.issues, []);
  assert.equal(result.env.APP_URL, "http://localhost:3000");
  assert.equal(result.env.AUTH_URL, "http://localhost:3000");
  assert.equal(result.env.NEXT_PUBLIC_BRAND_NAME, "Artifix");
  assert.equal(result.env.EMAIL_FROM, "Artifix <login@artifixstudio.com>");
  assert.equal(result.env.SIGNUP_BONUS_CREDITS, 0);
  assert.equal(result.env.MONGODB_DB, "artifix-studio");
  assert.equal(result.env.HF_API_BASE_URL, "https://api.higgsfield.ai");
  assert.equal(result.env.HF_MAX_CONCURRENCY, 4);
  assert.equal(result.env.HF_EXPIRES_AFTER_SECONDS, undefined);
  assert.equal(result.env.CREDIT_USD_VALUE, 0.01);
  assert.equal(result.env.CREDIT_MARKUP, 1.5);
  assert.equal(result.env.SKIP_ENV_VALIDATION, false);
  assert.deepEqual(result.unconfigured, schema.FEATURE_NAMES);
});

test("AUTH_URL follows APP_URL, and URLs lose trailing slashes", () => {
  const result = schema.parseServerEnv({ APP_URL: "https://artifixstudio.com/", R2_PUBLIC_BASE_URL: "https://media.example.com/" });
  assert.equal(result.env.APP_URL, "https://artifixstudio.com");
  assert.equal(result.env.AUTH_URL, "https://artifixstudio.com");
  assert.equal(result.env.R2_PUBLIC_BASE_URL, "https://media.example.com");
});

test("empty and whitespace-only strings count as unset", () => {
  const result = schema.parseServerEnv({ APP_URL: "", MONGODB_URI: "   ", HF_MAX_CONCURRENCY: "", CREDIT_MARKUP: " ", HF_CREDENTIALS: "" });
  assert.deepEqual(result.issues, []);
  assert.equal(result.env.APP_URL, "http://localhost:3000");
  assert.equal(result.env.MONGODB_URI, undefined);
  assert.equal(result.env.HF_MAX_CONCURRENCY, 4);
  assert.equal(result.env.CREDIT_MARKUP, 1.5);
  assert.deepEqual(result.missing.database, ["MONGODB_URI"]);
  assert.deepEqual(result.missing.higgsfield, ["HF_CREDENTIALS"]);
});

test("HF_CREDENTIALS must be key_id:key_secret", () => {
  for (const good of ["abc:def", "id-1:se:cr/et+=", " id:secret "]) {
    const result = schema.parseServerEnv({ HF_CREDENTIALS: good });
    assert.deepEqual(result.issues, [], good);
    assert.equal(result.configured.higgsfield, true, good);
  }
  for (const bad of ["no-colon", ":secret", "id:", "id :secret", "id:sec ret", "id:sécret"]) {
    const result = schema.parseServerEnv({ HF_CREDENTIALS: bad });
    assert.equal(result.issues.length, 1, bad);
    assert.equal(result.issues[0].variable, "HF_CREDENTIALS");
    assert.match(result.issues[0].message, /key_id:key_secret/);
    assert.equal(result.configured.higgsfield, false);
    assert.deepEqual(result.missing.higgsfield, [], "invalid is not missing");
  }
});

test("shapes are validated by prefix, length and protocol", () => {
  const cases = {
    PADDLE_ENV: "live",
    PADDLE_API_KEY: "sk_live_wrong",
    PADDLE_WEBHOOK_SECRET: "secret",
    NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "pdl_sdbx_apikey_x",
    PADDLE_PRICE_PLUS_MONTHLY: "pro_123",
    HF_WEBHOOK_SIGNING_SECRET: "abc",
    HF_WEBHOOK_SECRET: "short",
    CRON_SECRET: "x".repeat(31),
    AUTH_SECRET: "y".repeat(10),
    HF_WEBHOOK_BASE_URL: "http://hooks.example.com",
    APP_URL: "ftp://example.com",
    HF_API_BASE_URL: "not a url",
    MONGODB_URI: "postgres://localhost",
    HF_MAX_CONCURRENCY: "0",
    HF_EXPIRES_AFTER_SECONDS: "3599",
    SIGNUP_BONUS_CREDITS: "-5",
    CREDIT_MARKUP: "abc",
    EMAIL_FROM: "Artifix login@artifixstudio.com",
    R2_BUCKET: "Bad_Bucket",
  };
  const result = schema.parseServerEnv(cases);
  assert.deepEqual(result.issues.map((issue) => issue.variable).sort(), Object.keys(cases).sort());

  const ok = schema.parseServerEnv({ ...SECRETS, HF_WEBHOOK_SIGNING_SECRET: "whsec_abc", HF_EXPIRES_AFTER_SECONDS: "3600", EMAIL_FROM: "login@artifixstudio.com" });
  assert.deepEqual(ok.issues, []);
  assert.deepEqual(ok.unconfigured, []);
  assert.equal(ok.env.HF_EXPIRES_AFTER_SECONDS, 3600);
});

test("missing lists are grouped by feature", () => {
  const result = schema.parseServerEnv({ PADDLE_API_KEY: SECRETS.PADDLE_API_KEY, HF_WEBHOOK_BASE_URL: SECRETS.HF_WEBHOOK_BASE_URL });
  assert.deepEqual(result.missing.auth, ["AUTH_SECRET", "AUTH_RESEND_KEY"]);
  assert.deepEqual(result.missing.webhooks, ["HF_WEBHOOK_SECRET"]);
  assert.ok(!result.missing.paddle.includes("PADDLE_API_KEY"));
  assert.ok(result.missing.paddle.includes("PADDLE_PRICE_TOPUP_LARGE"));
  assert.equal(result.env.PADDLE_ENV, "sandbox", "sandbox unless set");
  assert.deepEqual(result.missing.cron, ["CRON_SECRET"]);
  const report = schema.describeEnvProblems(result);
  assert.match(report, /\[auth\]: AUTH_SECRET, AUTH_RESEND_KEY/);
  assert.match(report, /\.env\.example/);
  assert.equal(schema.describeEnvProblems(schema.parseServerEnv(SECRETS)), "");
});

test("development warns once with unconfigured features and keeps running", () => {
  const log = silent();
  const result = env.validateEnvAtBoot({ source: { MONGODB_URI: SECRETS.MONGODB_URI }, nodeEnv: "development", warn: log.warn });
  assert.equal(log.messages.length, 1);
  assert.match(log.messages[0], /auth \(AUTH_SECRET, AUTH_RESEND_KEY\)/);
  assert.doesNotMatch(log.messages[0], /database/);
  assert.equal(result.configured.database, true);

  const quiet = silent();
  env.validateEnvAtBoot({ source: SECRETS, nodeEnv: "development", warn: quiet.warn });
  assert.equal(quiet.messages.length, 0);
});

test("invalid values throw in every environment", () => {
  for (const nodeEnv of ["development", "production", "test"]) {
    assert.throws(
      () => env.validateEnvAtBoot({ source: { HF_CREDENTIALS: "nocolon" }, nodeEnv, warn: () => {} }),
      (error) => error instanceof env.ConfigError && /HF_CREDENTIALS/.test(error.message)
    );
  }
  assert.throws(
    () => env.validateEnvAtBoot({ source: { HF_CREDENTIALS: "nocolon", SKIP_ENV_VALIDATION: "1" }, nodeEnv: "production" }),
    env.ConfigError
  );
});

test("production throws on missing values of required features unless SKIP_ENV_VALIDATION=1", () => {
  const required = ["auth", "database", "cron"];
  assert.throws(
    () => env.validateEnvAtBoot({ source: { MONGODB_URI: SECRETS.MONGODB_URI }, nodeEnv: "production", requiredInProduction: required }),
    (error) => error instanceof env.ConfigError && /AUTH_SECRET/.test(error.message) && /CRON_SECRET/.test(error.message) && !/MONGODB_URI/.test(error.message) && !/PADDLE/.test(error.message)
  );
  const result = env.validateEnvAtBoot({ source: { SKIP_ENV_VALIDATION: "1" }, nodeEnv: "production", requiredInProduction: required, warn: () => assert.fail("no warning when skipped") });
  assert.equal(result.env.SKIP_ENV_VALIDATION, true);
  // Optional extras never block production.
  assert.doesNotThrow(() => env.validateEnvAtBoot({ source: SECRETS, nodeEnv: "production", requiredInProduction: required, warn: () => {} }));
});

test("a production boot needs auth, database, higgsfield, r2, cron and paddle, and empty webhooks only warn", () => {
  assert.deepEqual(schema.PRODUCTION_FEATURES, ["auth", "database", "higgsfield", "r2", "cron", "paddle"]);
  assert.throws(
    () => env.validateEnvAtBoot({ source: {}, nodeEnv: "production", warn: () => {} }),
    (error) =>
      /AUTH_SECRET, AUTH_RESEND_KEY/.test(error.message) &&
      /MONGODB_URI/.test(error.message) &&
      /HF_CREDENTIALS/.test(error.message) &&
      /R2_BUCKET/.test(error.message) &&
      /CRON_SECRET/.test(error.message) &&
      /PADDLE_API_KEY, PADDLE_WEBHOOK_SECRET, NEXT_PUBLIC_PADDLE_CLIENT_TOKEN, PADDLE_PRICE_STARTER_MONTHLY/.test(error.message) &&
      !/PADDLE_ENV/.test(error.message) &&
      !/HF_WEBHOOK/.test(error.message)
  );
  // PADDLE_ENV defaults to sandbox, so it is never required.
  const phase3 = Object.fromEntries(
    Object.keys(SECRETS)
      .filter((key) => !key.startsWith("HF_WEBHOOK_"))
      .map((key) => [key, SECRETS[key]])
  );
  const log = silent();
  const result = env.validateEnvAtBoot({ source: phase3, nodeEnv: "production", warn: log.warn });
  assert.equal(log.messages.length, 1);
  assert.match(log.messages[0], /webhooks \(HF_WEBHOOK_SECRET, HF_WEBHOOK_BASE_URL\)/);
  assert.match(log.messages[0], /APP_URL is unset, so links use https:\/\/artifixstudio\.com/);
  assert.equal(result.env.APP_URL, "https://artifixstudio.com");
  const noWebhooks = Object.fromEntries(Object.entries(SECRETS).filter(([key]) => !key.startsWith("HF_WEBHOOK_")));
  assert.doesNotThrow(() => env.validateEnvAtBoot({ source: noWebhooks, nodeEnv: "production", warn: () => {} }));
});

test("APP_URL never falls back to localhost in production", () => {
  assert.equal(schema.parseServerEnv({}, "production").env.APP_URL, "https://artifixstudio.com");
  assert.equal(schema.parseServerEnv({ NODE_ENV: "production" }).env.AUTH_URL, "https://artifixstudio.com");
  assert.equal(schema.parseServerEnv({}, "development").env.APP_URL, "http://localhost:3000");
  assert.equal(schema.parseServerEnv({ APP_URL: "https://staging.example.com/" }, "production").env.APP_URL, "https://staging.example.com");
  assert.equal(schema.parseServerEnv({}).appUrlDefaulted, true);
  assert.equal(schema.parseServerEnv({ APP_URL: "https://artifixstudio.com" }).appUrlDefaulted, false);
});

test("HF_API_BASE_URL and HF_WEBHOOK_BASE_URL are https, with plain http only for loopback mocks outside production", () => {
  for (const key of ["HF_API_BASE_URL", "HF_WEBHOOK_BASE_URL"]) {
    for (const value of ["http://api.higgsfield.ai", "http://10.0.0.5:8080", "ftp://api.higgsfield.ai"]) {
      assert.deepEqual(schema.parseServerEnv({ [key]: value }).issues.map((issue) => issue.variable), [key], value);
    }
    for (const value of ["https://api.higgsfield.ai/", "http://localhost:4010", "http://127.0.0.1:4010", "http://[::1]:4010"]) {
      assert.deepEqual(schema.parseServerEnv({ [key]: value }, "development").issues, [], value);
    }
    for (const value of ["http://localhost:4010", "http://127.0.0.1:3105"]) {
      const result = schema.parseServerEnv({ [key]: value }, "production");
      assert.deepEqual(result.issues, [{ variable: key, message: "must be an https:// URL in production" }], value);
    }
    assert.deepEqual(schema.parseServerEnv({ [key]: "https://example.com" }, "production").issues, []);
  }
  // An invalid production value falls back to the default (or unset).
  assert.equal(schema.parseServerEnv({ HF_API_BASE_URL: "http://localhost:4010" }, "production").env.HF_API_BASE_URL, "https://api.higgsfield.ai");
  assert.equal(schema.parseServerEnv({ HF_WEBHOOK_BASE_URL: "http://localhost:3105" }, "production").env.HF_WEBHOOK_BASE_URL, undefined);
});

test("MONGODB_URI needs a host after its userinfo, so a hostless URI never reaches the driver", () => {
  for (const value of ["mongodb://user:hunter2@/db", "mongodb://user:hunter2@", "mongodb+srv://user:hunter2@/x", "mongodb://", "mongodb://user:hun/ter2@host/db", "mongodb://a@b@c/db"]) {
    const result = schema.parseServerEnv({ MONGODB_URI: value });
    assert.deepEqual(result.issues.map((issue) => issue.variable), ["MONGODB_URI"], value);
    assert.ok(!JSON.stringify(result.issues).includes("hunter2"));
  }
  for (const value of [SECRETS.MONGODB_URI, "mongodb://localhost:27017", "mongodb://127.0.0.1:62345/?replicaSet=testset", "mongodb://u:p%40ss@h1:27017,h2:27017/db?authSource=admin"]) {
    assert.deepEqual(schema.parseServerEnv({ MONGODB_URI: value }).issues, [], value);
  }
});

test("secret values never appear in messages", () => {
  const broken = Object.fromEntries(Object.entries(SECRETS).map(([key, value]) => [key, `${value} é bad`]));
  const result = schema.parseServerEnv(broken);
  assert.ok(result.issues.length >= schema.SECRET_KEYS.length);
  const report = schema.describeEnvProblems(result);
  let thrown = "";
  try { env.validateEnvAtBoot({ source: broken, nodeEnv: "production" }); } catch (error) { thrown = error.message; }
  assert.ok(thrown.length > 0);
  for (const text of [report, thrown, JSON.stringify(result.issues)]) {
    for (const fragment of SECRET_FRAGMENTS) assert.ok(!text.includes(fragment), `leaked ${fragment}`);
  }
});

test("requireEnv and isFeatureConfigured read process.env", () => {
  const saved = { ...process.env };
  try {
    delete process.env.MONGODB_URI;
    delete process.env.HF_CREDENTIALS;
    env.resetEnvCache();
    assert.throws(() => env.requireEnv("MONGODB_URI", "HF_CREDENTIALS"), (error) =>
      error instanceof env.ConfigError && error.message === "Missing MONGODB_URI, HF_CREDENTIALS. Set them in .env.local (see .env.example).");
    assert.equal(env.isFeatureConfigured("database"), false);

    process.env.MONGODB_URI = SECRETS.MONGODB_URI;
    process.env.HF_CREDENTIALS = "broken";
    env.resetEnvCache();
    assert.deepEqual(env.requireEnv("MONGODB_URI", "MONGODB_DB"), { MONGODB_URI: SECRETS.MONGODB_URI, MONGODB_DB: "artifix-studio" });
    assert.equal(env.isFeatureConfigured("database"), true);
    assert.throws(() => env.requireEnv("HF_CREDENTIALS"), (error) => /Invalid HF_CREDENTIALS/.test(error.message) && !error.message.includes("broken"));
    assert.equal(env.getEnv().AUTH_URL, env.getEnv().APP_URL);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    env.resetEnvCache();
  }
});

test("r2 works with any S3-compatible store: R2_ENDPOINT stands in for R2_ACCOUNT_ID (13.48)", () => {
  const store = {
    R2_ACCESS_KEY_ID: "key-id-1234",
    R2_SECRET_ACCESS_KEY: "secret-1234567890",
    R2_BUCKET: "artifix-media",
    R2_PUBLIC_BASE_URL: "https://f004.backblazeb2.com/file/artifix-media",
  };
  assert.equal(schema.parseServerEnv(store).configured.r2, false);
  const b2 = schema.parseServerEnv({ ...store, R2_ENDPOINT: "https://s3.us-west-004.backblazeb2.com", R2_REGION: "us-west-004" });
  assert.equal(b2.configured.r2, true);
  assert.deepEqual(b2.missing.r2, []);
  assert.equal(schema.parseServerEnv({ ...store, R2_ACCOUNT_ID: "abc123" }).configured.r2, true);
  const prod = schema.parseServerEnv({ ...store, R2_ENDPOINT: "http://s3.example.com" }, "production");
  assert.ok(prod.issues.some((i) => i.variable === "R2_ENDPOINT"));
  assert.equal(prod.configured.r2, false);
});
