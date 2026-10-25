import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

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
const { MongoClient } = await import("mongodb");
const { MongoMemoryReplSet } = await import("mongodb-memory-server");
const { INDEX_SPECS, IndexConflictError, ensureIndexes } = await import("../lib/db/indexes.ts");
const { COLLECTION_NAMES } = await import("../lib/db/names.ts");
const schemas = await import("../lib/db/schemas.ts");
const { redactConnectionString } = await import("../lib/db/redact.ts");

const run = promisify(execFile);
const cwd = fileURLToPath(root);
const script = ["--conditions=react-server", "scripts/db-init.ts"];
// The first run downloads a MongoDB binary (fastdl.mongodb.org); allow for a slow link.
const SLOW = { timeout: 10 * 60 * 1000 };

let replSet;
let client;
let skip = false;

before(async () => {
  try {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
    client = await new MongoClient(replSet.getUri()).connect();
  } catch (error) {
    skip = `MongoDB binary unavailable (download or start failed: ${error instanceof Error ? error.message : String(error)})`;
    console.warn(`db-init tests skipped: ${skip}`);
  }
}, SLOW);

after(async () => {
  await client?.close();
  await replSet?.stop();
});

function needsMongo(t) {
  if (skip) { t.skip(skip); return false; }
  return true;
}

function generation(overrides = {}) {
  const now = new Date();
  return {
    _id: crypto.randomUUID(), userId: "u1", surface: "image", modelId: "m", modelPath: "a/b", prompt: "p",
    settings: {}, media: [], status: "pending_submit", cost: 1, outputs: [], isPublic: false,
    createdAt: now, updatedAt: now, ...overrides,
  };
}

test("ensureIndexes creates every collection and index spec, then nothing on a second run", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const db = client.db("artifix-test-ensure");
  const first = await ensureIndexes(db);
  assert.equal(first.created.length, INDEX_SPECS.length);
  assert.deepEqual(first.existing, []);

  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((info) => info.name).sort();
  assert.deepEqual(names, Object.values(COLLECTION_NAMES).sort());

  for (const spec of INDEX_SPECS) {
    const index = (await db.collection(spec.collection).listIndexes().toArray()).find((item) => item.name === spec.name);
    assert.ok(index, `${spec.collection}.${spec.name}`);
    assert.deepEqual({ ...index.key }, spec.key);
    assert.equal(Boolean(index.unique), Boolean(spec.unique), spec.name);
    assert.equal(Boolean(index.sparse), Boolean(spec.sparse), spec.name);
    assert.equal(index.expireAfterSeconds, spec.expireAfterSeconds, spec.name);
  }

  const second = await ensureIndexes(db);
  assert.deepEqual(second.created, []);
  assert.equal(second.existing.length, INDEX_SPECS.length);
});

test("unique indexes reject duplicate ledger triples and hfRequestIds", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const db = client.db("artifix-test-unique");
  await ensureIndexes(db);

  const ledger = db.collection(COLLECTION_NAMES.creditLedger);
  const entry = { userId: "u1", delta: -10, bucket: "subscription", reason: "generation_debit", refType: "generation", refId: "g1", balanceAfter: 90, createdAt: new Date() };
  assert.equal(schemas.creditLedgerSchema.safeParse(entry).success, true);
  await ledger.insertOne({ ...entry });
  await assert.rejects(ledger.insertOne({ ...entry, delta: -5 }), { code: 11000 });
  // The refund for the same generation is a different reason, so it is allowed once.
  await ledger.insertOne({ ...entry, delta: 10, reason: "generation_refund", balanceAfter: 100 });
  await assert.rejects(ledger.insertOne({ ...entry, delta: 10, reason: "generation_refund", balanceAfter: 110 }), { code: 11000 });

  const generations = db.collection(COLLECTION_NAMES.generations);
  await generations.insertOne(generation({ hfRequestId: "req-1" }));
  await assert.rejects(generations.insertOne(generation({ hfRequestId: "req-1" })), { code: 11000 });
  // Sparse: any number of generations may still lack a request id.
  await generations.insertMany([generation(), generation()]);

  const events = db.collection(COLLECTION_NAMES.hfWebhookEvents);
  await events.insertOne({ requestId: "req-1", status: "completed", receivedAt: new Date() });
  await assert.rejects(events.insertOne({ requestId: "req-1", status: "completed", receivedAt: new Date() }), { code: 11000 });
});

test("a same-name index with a different key is a conflict, not a silent drop", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const db = client.db("artifix-test-conflict");
  await db.collection(COLLECTION_NAMES.reports).createIndex({ reporterId: 1 }, { name: "generation" });
  await assert.rejects(ensureIndexes(db), IndexConflictError);
});

test("db-init script prints a summary against a live server and is idempotent", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const env = { ...process.env, MONGODB_URI: replSet.getUri(), MONGODB_DB: "artifix-test-script", NODE_ENV: "development" };
  const first = await run(process.execPath, script, { cwd, env });
  assert.match(first.stdout, new RegExp(`created ${INDEX_SPECS.length} index`));
  const second = await run(process.execPath, script, { cwd, env });
  assert.match(second.stdout, /created 0 index/);
  assert.match(second.stdout, new RegExp(`${INDEX_SPECS.length} already existed`));
});

test("db-init script exits non-zero with a clear message when MONGODB_URI is unset", async () => {
  const env = { ...process.env, NODE_ENV: "development" };
  delete env.MONGODB_URI;
  await assert.rejects(run(process.execPath, script, { cwd, env }), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /db:init: Missing MONGODB_URI\. Set it in \.env\.local \(see \.env\.example\)\./);
    return true;
  });
});

test("db-init never prints a hostless URI's password", async () => {
  const uri = "mongodb://user:hunter2@/db";
  const env = { ...process.env, NODE_ENV: "development", MONGODB_URI: uri };
  await assert.rejects(run(process.execPath, script, { cwd, env }), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /db:init: Invalid MONGODB_URI\./);
    assert.ok(!`${error.stdout}${error.stderr}`.includes("hunter2"));
    return true;
  });
});

test("driver messages are redacted before db-init prints them", async () => {
  const { MongoClient } = await import("mongodb");
  // The driver's own parse error quotes the whole URI, password included.
  for (const uri of ["mongodb://user:hunter2@/db", "mongodb+srv://user:hunter2@/x"]) {
    let message = "";
    try { new MongoClient(uri); } catch (error) { message = error.message; }
    assert.ok(message.includes("hunter2"), "precondition: the driver echoes the URI");
    const safe = redactConnectionString(message, uri);
    assert.ok(!safe.includes("hunter2"), safe);
    assert.ok(!redactConnectionString(message).includes("hunter2"), "masked even without the exact URI");
  }
  assert.equal(redactConnectionString("connect ECONNREFUSED 127.0.0.1:27017"), "connect ECONNREFUSED 127.0.0.1:27017");
  assert.equal(redactConnectionString("bad mongodb://a:b@h/x?password=zz&w=1"), "bad mongodb://***@h/x?password=***&w=1");
});

test("schemas accept a well-formed generation and reject a bad id or status", () => {
  assert.equal(schemas.generationSchema.safeParse(generation()).success, true);
  assert.equal(schemas.generationSchema.safeParse(generation({ _id: "not-a-uuid" })).success, false);
  assert.equal(schemas.generationSchema.safeParse(generation({ _id: crypto.randomUUID().toUpperCase() })).success, false);
  assert.equal(schemas.generationSchema.safeParse(generation({ status: "running" })).success, false);
  assert.equal(schemas.creditLedgerSchema.safeParse({ userId: "u", delta: 0, bucket: "topup", reason: "admin_adjust", refType: "admin", refId: "x", balanceAfter: 0, createdAt: new Date() }).success, false);
  assert.equal(schemas.projectSchema.parse({ _id: crypto.randomUUID(), userId: "u", name: "  Trip  ", createdAt: new Date(), updatedAt: new Date() }).name, "Trip");
  assert.deepEqual([...schemas.TERMINAL_STATUSES].filter(schemas.isTerminalStatus), ["completed", "failed", "nsfw", "canceled"]);
  assert.equal(schemas.isTerminalStatus("queued"), false);
  const rule = schemas.pricingRuleSchema.parse({ type: "seedance_tokens", rates: [{ usd: 0.0214 }] });
  assert.deepEqual(rule, { type: "seedance_tokens", rates: [{ when: {}, usd: 0.0214 }], durationSetting: "duration", fps: 24, divisor: 1024, inputRoles: ["source", "video"] });
});
