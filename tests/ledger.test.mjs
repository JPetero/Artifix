import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, beforeEach, test } from "node:test";

// The credit ledger core (lib/billing/ledger.ts) on a real replica set, since
// every entry is written in a transaction: idempotency, concurrency, never
// below zero, balanceAfter.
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

const SLOW = { timeout: 10 * 60 * 1000 };
let replSet;
let skip = false;
let ledger;
let collections;
let ObjectId;

before(async () => {
  try {
    const { MongoMemoryReplSet } = await import("mongodb-memory-server");
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  } catch (error) {
    skip = `MongoDB binary unavailable (${error instanceof Error ? error.message : String(error)})`;
    console.warn(`ledger tests skipped: ${skip}`);
    return;
  }
  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB = "artifix-test-ledger";
  (await import("../lib/env.ts")).resetEnvCache();
  ({ ObjectId } = await import("mongodb"));
  ledger = await import("../lib/billing/ledger.ts");
  const { getDb } = await import("../lib/db/mongo.ts");
  const { ensureIndexes } = await import("../lib/db/indexes.ts");
  await ensureIndexes(await getDb());
  collections = await (await import("../lib/db/collections.ts")).getCollections();
}, SLOW);

after(async () => {
  if (!skip) await (await import("../lib/db/mongo.ts")).closeMongoClient();
  await replSet?.stop();
});

beforeEach(async () => {
  if (skip) return;
  await collections.users.deleteMany({});
  await collections.creditLedger.deleteMany({});
});

function needsMongo(t) {
  if (skip) { t.skip(skip); return false; }
  return true;
}

async function newUser(credits = { subscription: 0, topup: 0 }) {
  const _id = new ObjectId();
  await collections.users.insertOne({
    _id, email: `${_id.toHexString()}@example.com`, emailVerified: null,
    role: "user", credits, plan: "free", createdAt: new Date(),
  });
  return _id.toHexString();
}

const grant = (userId, refId, delta = 10, bucket = "topup") => ({
  userId, delta, bucket, reason: "topup_purchase", refType: "paddle_transaction", refId,
});

test("a grant appends one entry, moves the bucket and records balanceAfter", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const userId = await newUser({ subscription: 3, topup: 5 });
  const { entry, created } = await ledger.applyLedgerEntry({ ...grant(userId, "cs_1", 10), note: "Pack" });
  assert.equal(created, true);
  assert.equal(entry.balanceAfter, 15);
  assert.equal(entry.note, "Pack");
  assert.ok(entry.createdAt instanceof Date);
  assert.deepEqual(await ledger.getBalance(userId), { subscription: 3, topup: 15, total: 18 });
  assert.equal(await collections.creditLedger.countDocuments({ userId }), 1);
});

test("repeating {reason, refType, refId} is a no-op returning the first entry", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const userId = await newUser();
  const first = await ledger.applyLedgerEntry(grant(userId, "cs_dup", 7));
  const second = await ledger.applyLedgerEntry(grant(userId, "cs_dup", 7));
  assert.equal(second.created, false);
  assert.equal(String(second.entry._id), String(first.entry._id));
  assert.equal((await ledger.getBalance(userId)).topup, 7);
  // Same key, different values: a bug in the caller, refused loudly.
  await assert.rejects(() => ledger.applyLedgerEntry(grant(userId, "cs_dup", 8)), { code: "IDEMPOTENCY_CONFLICT" });
});

test("parallel duplicate grants produce exactly one entry and one balance change", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const userId = await newUser();
  const results = await Promise.all(Array.from({ length: 12 }, () => ledger.applyLedgerEntry(grant(userId, "cs_race", 5))));
  assert.equal(results.filter((r) => r.created).length, 1);
  assert.equal(new Set(results.map((r) => String(r.entry._id))).size, 1);
  assert.equal(await collections.creditLedger.countDocuments({ refId: "cs_race" }), 1);
  assert.deepEqual(await ledger.getBalance(userId), { subscription: 0, topup: 5, total: 5 });
});

test("a debit never takes a bucket below zero, even under concurrency", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const userId = await newUser({ subscription: 0, topup: 10 });
  const debit = (refId, delta) => ({ userId, delta, bucket: "topup", reason: "generation_debit", refType: "generation", refId });

  await assert.rejects(() => ledger.applyLedgerEntry(debit("g-too-big", -11)), { name: "LedgerError", code: "INSUFFICIENT_CREDITS" });
  assert.equal(await collections.creditLedger.countDocuments({ refId: "g-too-big" }), 0, "a refused debit writes nothing");

  // Six parallel debits of 3 against 10 credits: at most three succeed.
  const settled = await Promise.allSettled(Array.from({ length: 6 }, (_, n) => ledger.applyLedgerEntry(debit(`g-${n}`, -3))));
  const ok = settled.filter((r) => r.status === "fulfilled");
  const refused = settled.filter((r) => r.status === "rejected");
  assert.equal(ok.length, 3);
  assert.ok(refused.every((r) => r.reason.code === "INSUFFICIENT_CREDITS"));
  const balance = await ledger.getBalance(userId);
  assert.equal(balance.topup, 1);
  const entries = await collections.creditLedger.find({ userId, reason: "generation_debit" }).toArray();
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((e) => e.balanceAfter).sort((a, b) => a - b), [1, 4, 7]);

  // Exactly the remaining balance is allowed; then the bucket sits at 0.
  await ledger.applyLedgerEntry(debit("g-last", -1));
  assert.equal((await ledger.getBalance(userId)).topup, 0);
  // Buckets are separate: the subscription bucket has nothing to give.
  await assert.rejects(
    () => ledger.applyLedgerEntry({ ...debit("g-sub", -1), bucket: "subscription" }),
    { code: "INSUFFICIENT_CREDITS" }
  );
});

test("unknown users and malformed entries are refused before any write", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const ghost = new ObjectId().toHexString();
  await assert.rejects(() => ledger.applyLedgerEntry(grant(ghost, "cs_ghost")), { code: "USER_NOT_FOUND" });
  const userId = await newUser();
  await assert.rejects(() => ledger.applyLedgerEntry(grant("not-an-id", "x")), { code: "INVALID_ENTRY" });
  await assert.rejects(() => ledger.applyLedgerEntry(grant(userId, "x", 0)), { code: "INVALID_ENTRY" });
  await assert.rejects(() => ledger.applyLedgerEntry(grant(userId, "x", 1.5)), { code: "INVALID_ENTRY" });
  await assert.rejects(() => ledger.applyLedgerEntry({ ...grant(userId, "x"), bucket: "gold" }), { code: "INVALID_ENTRY" });
  await assert.rejects(() => ledger.applyLedgerEntry({ ...grant(userId, "x"), reason: "gift" }), { code: "INVALID_ENTRY" });
  await assert.rejects(() => ledger.applyLedgerEntry({ ...grant(userId, "x"), refId: "" }), { code: "INVALID_ENTRY" });
  assert.equal(await collections.creditLedger.countDocuments({}), 0);
  assert.equal(await ledger.getBalance(ghost), null);
  assert.equal(await ledger.getBalance("nope"), null);
});

test("a caller's transaction session is joined and committed by the caller", SLOW, async (t) => {
  if (!needsMongo(t)) return;
  const userId = await newUser();
  const { getMongoClient } = await import("../lib/db/mongo.ts");
  const session = (await getMongoClient()).startSession();
  try {
    await session.withTransaction(async () => {
      await ledger.applyLedgerEntry(grant(userId, "cs_tx", 4), { session });
      // Not visible outside the transaction until it commits.
      assert.equal(await collections.creditLedger.countDocuments({ refId: "cs_tx" }), 0);
    });
  } finally {
    await session.endSession();
  }
  assert.equal(await collections.creditLedger.countDocuments({ refId: "cs_tx" }), 1);
  assert.equal((await ledger.getBalance(userId)).topup, 4);

  // An aborted caller transaction leaves nothing behind.
  const aborted = (await getMongoClient()).startSession();
  try {
    await assert.rejects(() => aborted.withTransaction(async () => {
      await ledger.applyLedgerEntry(grant(userId, "cs_abort", 4), { session: aborted });
      throw new Error("caller failed");
    }), /caller failed/);
  } finally {
    await aborted.endSession();
  }
  assert.equal(await collections.creditLedger.countDocuments({ refId: "cs_abort" }), 0);
  assert.equal((await ledger.getBalance(userId)).topup, 4);
});
