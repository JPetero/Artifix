import assert from "node:assert/strict"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.126: timeline keyboard shortcuts.

registerTsResolver()
const sc = await import("../lib/films/shortcuts.ts")

test("keys map to actions; fields and modifier combos are left alone", () => {
  const cases = [
    [{ key: " " }, "play"], [{ key: "K" }, "play"], [{ key: "s" }, "split"], [{ key: "f" }, "freeze"],
    [{ key: "c" }, "caption"], [{ key: "Delete" }, "delete"], [{ key: "Backspace" }, "delete"],
    [{ key: "ArrowLeft" }, "back-frame"], [{ key: "ArrowLeft", shiftKey: true }, "back-second"],
    [{ key: "ArrowRight" }, "forward-frame"], [{ key: "ArrowRight", shiftKey: true }, "forward-second"],
    [{ key: "Home" }, "start"], [{ key: "End" }, "end"], [{ key: "?" }, "help"],
    [{ key: "s", inField: true }, null], [{ key: "s", ctrlKey: true }, null], [{ key: "z", metaKey: true }, null],
    [{ key: " ", altKey: true }, null], [{ key: "x" }, null],
  ]
  for (const [event, action] of cases) assert.equal(sc.shortcutFor(event), action, JSON.stringify(event))
})

test("seek shortcuts stay inside the film", () => {
  assert.equal(sc.seekTarget("start", 5, 10), 0)
  assert.equal(sc.seekTarget("end", 5, 10), 10 - sc.FRAME_SECONDS)
  assert.equal(sc.seekTarget("back-second", 0.4, 10), 0)
  assert.equal(sc.seekTarget("forward-second", 9.8, 10), 10 - sc.FRAME_SECONDS)
  assert.ok(Math.abs(sc.seekTarget("forward-frame", 1, 10) - (1 + 1 / 30)) < 1e-9)
  assert.equal(sc.seekTarget("split", 1, 10), null)
})

test("the shortcuts list covers every action once", () => {
  const actions = sc.SHORTCUTS.map((s) => s.action)
  assert.equal(new Set(actions).size, actions.length)
  for (const action of ["play", "split", "freeze", "caption", "delete", "back-frame", "forward-frame", "back-second", "forward-second", "start", "end", "help"])
    assert.ok(actions.includes(action), action)
})
