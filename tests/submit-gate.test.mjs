import assert from "node:assert/strict";
import { test } from "node:test";

import { registerTsResolver } from "./catalog-harness.mjs";

// lib/studio/submit-gate.ts: useRuns sends one submit at a time, so a
// double-click on Generate (or a second press while the first submit is
// still being sent, which can take up to a minute with Higgsfield retries)
// never creates a second generation. Found in the Phase 3 end-to-end run:
// before the gate, a double-click created two generation documents.
registerTsResolver();
const { createSubmitGate } = await import("../lib/studio/submit-gate.ts");

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("a press while a submit is in flight resolves to null without running", async () => {
  const gate = createSubmitGate();
  const first = deferred();
  let calls = 0;
  const task = () => {
    calls++;
    return first.promise;
  };
  const a = gate.run(task);
  const b = gate.run(task);
  assert.equal(gate.busy, true);
  assert.equal(await b, null, "the second press is ignored");
  assert.equal(calls, 1, "the server is called once");
  first.resolve("run-1");
  assert.equal(await a, "run-1");
  assert.equal(gate.busy, false);
});

test("the gate opens again after a submit settles, resolved or rejected", async () => {
  const gate = createSubmitGate();
  assert.equal(await gate.run(async () => "one"), "one");
  assert.equal(await gate.run(async () => "two"), "two");
  await assert.rejects(
    gate.run(async () => {
      throw new Error("refused");
    }),
    /refused/
  );
  assert.equal(gate.busy, false, "a failure releases the gate");
  assert.equal(await gate.run(async () => "three"), "three");
});

test("two gates (two tabs) do not block each other", async () => {
  const one = createSubmitGate();
  const two = createSubmitGate();
  const pending = deferred();
  const a = one.run(() => pending.promise);
  assert.equal(await two.run(async () => "other tab"), "other tab");
  pending.resolve("first tab");
  assert.equal(await a, "first tab");
});

test("useRuns sends every submit through the gate and exposes `submitting`", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../lib/studio/use-runs.ts", import.meta.url), "utf8");
  assert.match(source, /useState\(createSubmitGate\)/);
  assert.match(source, /gate\.run\(async \(\) => \{[\s\S]*submitGeneration\(/);
  // The generator (decision 13.7) holds Generate while a submit is being sent.
  const layout = await readFile(new URL("../layouts/generator.tsx", import.meta.url), "utf8");
  assert.match(layout, /submitting: runs\.submitting/);
});
