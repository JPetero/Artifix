import assert from "node:assert/strict";
import { test } from "node:test";

import { registerTsResolver } from "./catalog-harness.mjs";

// generation/poll.ts: the browser polls GET /api/generations/status (never a
// server action), batched by id every 3–4 s, settles only on terminal
// statuses, rejects ids that are gone, and backs off on errors without
// failing any run (decision 13.5).
registerTsResolver();
const poll = await import("../generation/poll.ts");

const A = "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f";
const B = "0b5c1f0e-7a1d-4e2b-8c3d-9e0f1a2b3c4d";
const item = (id, status, outputs = []) => ({ id, status, outputs, error: null });

async function flush() {
  for (let n = 0; n < 10; n++) await Promise.resolve();
}

test("one batched GET per tick; terminal items resolve, running ones keep polling, gone ones reject", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => poll.stopWatching());
  const answers = [
    { items: [item(A, "queued"), item(B, "in_progress")], notFound: [] },
    { items: [item(A, "completed", [{ kind: "image", url: "https://media.example.com/u/x/0.png" }])], notFound: [B] },
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(answers.shift(), { status: 200 }));
  const a = poll.watchGeneration(A);
  const b = poll.watchGeneration(B);
  assert.equal(poll.watchGeneration(A), a, "one watch per id");
  const settledB = b.catch((error) => error);

  t.mock.timers.tick(4000);
  await flush();
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${poll.STATUS_ROUTE}?ids=${A},${B}`);
  assert.equal(init.cache, "no-store");

  t.mock.timers.tick(4000);
  await flush();
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(await a, item(A, "completed", [{ kind: "image", url: "https://media.example.com/u/x/0.png" }]));
  assert.equal((await settledB).message, poll.NOT_FOUND);

  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(fetch.mock.callCount(), 2, "idle once nothing is watched");
});

test("errors back off and never fail a run; a 404 for every id rejects them", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => poll.stopWatching());
  let mode = "down";
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    if (mode === "down") throw new TypeError("fetch failed");
    if (mode === "busy") return Response.json({ error: "slow down" }, { status: 429 });
    return Response.json({ error: "Generation not found.", items: [], notFound: [A] }, { status: 404 });
  });
  let settled = false;
  const watch = poll.watchGeneration(A).catch((error) => { settled = true; return error; });

  t.mock.timers.tick(4000);
  await flush();
  assert.equal(fetch.mock.callCount(), 1);
  // Backoff: the next round waits 6 s (3 s × 2), not 3–4 s.
  t.mock.timers.tick(4000);
  await flush();
  assert.equal(fetch.mock.callCount(), 1);
  mode = "busy";
  t.mock.timers.tick(2000);
  await flush();
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(settled, false, "a run is never failed by the poller's own trouble");

  mode = "gone";
  t.mock.timers.tick(12_000);
  await flush();
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal((await watch).message, poll.NOT_FOUND);
});

// Review minor 7 (decision 13.26): an expired session never fails a tile;
// polling backs off and the watch settles once the session is back.
test("a 401 backs off and keeps the watch; it settles once the session is back", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => poll.stopWatching());
  let signedIn = false;
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    signedIn
      ? Response.json({ items: [item(A, "completed", [{ kind: "image", url: "https://media.example.com/u/x/0.png" }])], notFound: [] })
      : Response.json({ error: "Sign in to generate." }, { status: 401 }));
  let settled = false;
  const watch = poll.watchGeneration(A).then((value) => { settled = true; return value; });
  t.mock.timers.tick(4000);
  await flush();
  assert.equal(fetch.mock.callCount(), 1);
  // Backed off: 6 s, then 12 s, never failing the run.
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(fetch.mock.callCount(), 1);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(settled, false, "no terminal state from the browser");
  signedIn = true;
  t.mock.timers.tick(12_000);
  await flush();
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal((await watch).status, "completed");
});
