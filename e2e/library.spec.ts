import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"

import { signIn, uniqueEmail } from "./helpers/auth"
import { db, userByEmail } from "./helpers/db"
import { E2E } from "./stack/config"

/**
 * Brief §12 scenarios 7–8: an empty library, a full one (320 items) that
 * keeps its loaded media through a fast scroll, a project created, renamed
 * and deleted, and the 390-px phone layout (no sideways scroll, Generate in
 * reach).
 */

test("@mock an empty library, then 320 items: a fast scroll loads every page and keeps the loaded media", async ({
  page,
}) => {
  const email = uniqueEmail("library")
  await signIn(page, email, "/assets")
  await expect(
    page.getByRole("heading", { name: "No generations yet" })
  ).toBeVisible()

  const userId = (await userByEmail(email))!._id.toHexString()
  const now = Date.now()
  const docs = Array.from({ length: 320 }, (_, i) => {
    const n = String(i + 1).padStart(3, "0")
    const at = new Date(now - (320 - i) * 60_000)
    return {
      _id: randomUUID(),
      userId,
      surface: "image",
      modelId: "z-image-turbo",
      modelPath: "z-image/turbo",
      prompt: `Library item ${n}`,
      settings: {},
      media: [],
      status: "completed",
      cost: 1,
      outputs: [
        {
          kind: "image",
          url: `${E2E.appUrl}/icon.svg`,
          contentType: "image/svg+xml",
          width: 64,
          height: 64,
        },
      ],
      isPublic: false,
      createdAt: at,
      updatedAt: at,
      finishedAt: at,
    }
  })
  await (await db()).collection("generations").insertMany(docs as never[])
  await page.reload()
  const newest = page.getByRole("img", { name: "Library item 320" })
  await expect(newest).toBeVisible()

  // Scroll hard to the end: every page loads, down to the oldest item.
  const oldest = page.getByRole("button", {
    name: "Open generation: Library item 001",
  })
  // Keep scrolling while pages load, until the oldest tile is on screen.
  await page.mouse.move(800, 600)
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, 4000)
        return oldest.isVisible()
      },
      { timeout: 120_000, intervals: [200] }
    )
    .toBe(true)
  // Back at the top, the first tiles' images are still loaded.
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, -6000)
        return newest.isVisible()
      },
      { timeout: 60_000, intervals: [200] }
    )
    .toBe(true)
  await expect
    .poll(() =>
      newest.evaluate(
        (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
      )
    )
    .toBe(true)
})

test("@mock a project: create, rename and delete", async ({ page }) => {
  const email = uniqueEmail("projects")
  await signIn(page, email, "/assets")
  await page.getByRole("button", { name: "New project" }).click()
  await page.getByRole("textbox", { name: "Project name" }).fill("Trip")
  await page.getByRole("button", { name: "Create" }).click()
  await expect(
    page.getByRole("button", { name: "Trip", exact: true })
  ).toBeVisible()
  const userId = (await userByEmail(email))!._id.toHexString()
  const projects = () =>
    db().then((d) => d.collection("projects").find({ userId }).toArray())
  await expect
    .poll(async () => (await projects()).map((p) => p.name))
    .toEqual(["Trip"])

  // The row's actions show on hover, as on the live site.
  await page.getByRole("button", { name: "Trip", exact: true }).hover()
  await page.getByRole("button", { name: "Actions for Trip" }).click()
  await page.getByRole("menuitem", { name: "Rename" }).click()
  const rename = page.getByRole("dialog", { name: "Rename project" })
  await rename.getByRole("textbox", { name: "Project name" }).fill("Road trip")
  await rename.getByRole("button", { name: "Rename" }).click()
  await expect(
    page.getByRole("button", { name: "Road trip", exact: true })
  ).toBeVisible()
  await expect
    .poll(async () => (await projects()).map((p) => p.name))
    .toEqual(["Road trip"])

  await page.getByRole("button", { name: "Road trip", exact: true }).hover()
  await page.getByRole("button", { name: "Actions for Road trip" }).click()
  await page.getByRole("menuitem", { name: "Delete" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click()
  await expect(page.getByText("No projects yet.")).toBeVisible()
  await expect.poll(async () => (await projects()).length).toBe(0)
})

test.describe("phone, 390 px", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })

  test("no sideways scroll, and Generate stays reachable (signed out and in)", async ({
    page,
  }) => {
    for (const path of ["/", "/image", "/video", "/pricing"]) {
      await page.goto(path)
      await page.waitForLoadState("networkidle")
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      expect(overflow, path).toBeLessThanOrEqual(0)
    }
    await page.goto("/image")
    const generate = page.getByRole("button", { name: /^Generate/ })
    await expect(generate).toBeInViewport()
  })

  test("@mock signed in: the composer's Generate bar is in view and works", async ({
    page,
  }) => {
    const email = uniqueEmail("phone")
    await signIn(page, email, "/image")
    const generate = page.getByRole("button", { name: /^Generate/ })
    await expect(generate).toBeInViewport()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
    ).toBeLessThanOrEqual(0)
    await page
      .getByRole("textbox", { name: /^Prompt/ })
      .fill("A phone-sized fox")
    await generate.click()
    await expect(
      page.getByRole("img", { name: "A phone-sized fox" })
    ).toBeVisible()
  })
})
