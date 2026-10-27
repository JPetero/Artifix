import assert from "node:assert/strict"
import { test } from "node:test"

// Decision 13.71: ComfyUI restore points, the package diff and naming.

const rp = await import("../scripts/engine/restore-points.mjs")

test("pip freeze parsing and the changes that bring a restore point back", () => {
  const current = rp.parseFreeze("torch==2.13.0\nNumPy==2.1.0\nkornia==0.8.0\n# comment\n-e git+https://x#egg=y\n")
  const target = rp.parseFreeze("torch==2.13.0\nnumpy==1.26.4\nopencv-python==4.10.0.84\n")
  assert.deepEqual([...current.entries()], [["torch", "2.13.0"], ["numpy", "2.1.0"], ["kornia", "0.8.0"]])
  assert.deepEqual(rp.packageChanges(current, target), {
    install: ["numpy==1.26.4", "opencv-python==4.10.0.84"],
    remove: ["kornia"],
  })
  assert.deepEqual(rp.packageChanges(target, target), { install: [], remove: [] })
})

test("restore point ids sort by time; the studio's nodes are required", () => {
  assert.equal(rp.snapshotId(new Date("2026-10-27T16:05:09.123Z")), "2026-10-27_16-05-09")
  assert.ok(rp.snapshotId(new Date("2026-10-27T09:00:00Z")) < rp.snapshotId(new Date("2026-10-27T10:00:00Z")))
  for (const node of ["ArtifixUpscaleFrames", "VHS_VideoCombine", "WanImageToVideo"]) assert.ok(rp.REQUIRED_NODES.includes(node))
  assert.ok(rp.KEEP >= 5)
})
