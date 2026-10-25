import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"

import { signIn, uniqueEmail } from "./helpers/auth"
import { db, setCredits, userByEmail } from "./helpers/db"
import { callAction, promptAndGenerate, runFor } from "./helpers/studio"

/**
 * Brief §12 scenario 6: user A cannot read, publish or delete user B's
 * generation, project or upload through any route: pages and route
 * handlers answer 404 (or "not found"), server actions answer "not found",
 * and B's data is unchanged afterwards.
 */

test("@mock user A can't read, publish, move or delete user B's generation, project or upload", async ({
  browser,
}) => {
  const bob = uniqueEmail("bob")
  const bobPage = await (await browser.newContext()).newPage()
  await signIn(bobPage, bob, "/image")
  await setCredits(bob, 100)
  await bobPage.reload()
  const prompt = "Bob's private lighthouse"
  await promptAndGenerate(bobPage, prompt)
  const run = await runFor(bob, prompt)
  expect(run.status).toBe("completed")
  const bobId = (await userByEmail(bob))!._id.toHexString()
  const database = await db()
  const projectId = randomUUID()
  const uploadId = randomUUID()
  await database.collection("projects").insertOne({
    _id: projectId as never,
    userId: bobId,
    name: "Bob's project",
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  await database.collection("uploads").insertOne({
    _id: uploadId as never,
    userId: bobId,
    kind: "image",
    publicUrl: `http://localhost:3310/media/u/${bobId}/uploads/${uploadId}.png`,
    key: `u/${bobId}/uploads/${uploadId}.png`,
    contentType: "image/png",
    bytes: 10,
    status: "complete",
    createdAt: new Date(),
  })

  const alice = uniqueEmail("alice")
  const page = await (await browser.newContext()).newPage()
  await signIn(page, alice, "/image")
  // Compile the pages whose actions are called below.
  for (const path of ["/assets", "/community", "/image"]) await page.goto(path)

  // Pages and route handlers.
  expect((await page.goto(`/g/${run._id}`))?.status()).toBe(404)
  expect((await page.goto(`/projects/${projectId}`))?.status()).toBe(404)
  const status = await page.request.get(
    `/api/generations/status?ids=${run._id}`
  )
  expect(status.status()).toBe(404)
  expect(JSON.stringify(await status.json())).not.toContain(prompt)

  // Server actions, called as the browser calls them, with Alice's session.
  const answers = {
    deleteGeneration: await callAction(page.request, "deleteGeneration", [
      run._id,
    ]),
    deleteGenerations: await callAction(page.request, "deleteGenerations", [
      { ids: [run._id] },
    ]),
    publishGeneration: await callAction(page.request, "publishGeneration", [
      { id: run._id },
    ]),
    publishGenerations: await callAction(page.request, "publishGenerations", [
      { ids: [run._id] },
    ]),
    moveToProject: await callAction(page.request, "moveToProject", [
      { ids: [run._id], projectId: null },
    ]),
    renameProject: await callAction(page.request, "renameProject", [
      { id: projectId, name: "Mine now" },
    ]),
    deleteProject: await callAction(page.request, "deleteProject", [projectId]),
    deleteUpload: await callAction(page.request, "deleteUpload", [
      { id: uploadId },
    ]),
    cancelGeneration: await callAction(page.request, "cancelGeneration", [
      { id: run._id },
    ]),
  }
  for (const [name, text] of Object.entries(answers)) {
    expect(text, name).not.toContain(prompt)
    expect(text, name).toMatch(/not found|"failed":\["/i)
  }
  const lists = [
    await callAction(page.request, "listLibraryGenerations", [{ projectId }]),
    await callAction(page.request, "listGenerations", [{}]),
    await callAction(page.request, "listLibraryUploads", []),
  ]
  for (const text of lists) {
    expect(text).not.toContain(prompt)
    expect(text).not.toContain(uploadId)
  }

  // Bob's data is untouched.
  const after = await database
    .collection("generations")
    .findOne({ _id: run._id as never })
  expect(after?.deletedAt).toBeUndefined()
  expect(after?.isPublic).toBe(false)
  expect(
    (await database.collection("projects").findOne({ _id: projectId as never }))
      ?.name
  ).toBe("Bob's project")
  expect(
    await database
      .collection("uploads")
      .countDocuments({ _id: uploadId as never })
  ).toBe(1)
  // And Bob still sees his run.
  await bobPage.goto("/assets")
  await expect(bobPage.getByRole("img", { name: prompt })).toBeVisible()
})
