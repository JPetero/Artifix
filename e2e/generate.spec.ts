import { expect, test } from "@playwright/test"

import { signIn, uniqueEmail } from "./helpers/auth"
import { credits, ledgerOf, setCredits } from "./helpers/db"
import {
  chooseModel,
  generateButton,
  promptAndGenerate,
  runFor,
  selectOption,
} from "./helpers/studio"
import { E2E } from "./stack/config"

/**
 * Brief §12 scenario 1: sign up by magic link (with the sign-up bonus), an
 * image from a prompt only, a video from start and end frames and one from
 * references, switching surface and model, and a setting in the dialog
 * that changes the cost.
 */

test("@mock sign up by magic link: the bonus lands, an image from a prompt only", async ({
  page,
}) => {
  const email = uniqueEmail("signup")
  await signIn(page, email, "/image")
  await expect(
    page.getByRole("link", { name: `${E2E.signupBonus} credits. Open account` })
  ).toBeVisible()
  expect((await ledgerOf(email)).map((e) => [e.reason, e.delta])).toEqual([
    ["signup_bonus", E2E.signupBonus],
  ])

  const prompt = "A red fox in fresh snow, morning light"
  await promptAndGenerate(page, prompt)
  await expect(page.getByRole("img", { name: prompt })).toBeVisible()
  const run = await runFor(email, prompt)
  expect(run.status).toBe("completed")
  expect(run.outputs[0]?.url).toContain("/media/u/")
  expect(run.cost).toBeGreaterThan(0)
  expect(await credits(email)).toBe(E2E.signupBonus - run.cost!)
  // It survives a reload, served from our storage.
  await page.reload()
  await expect(page.getByRole("img", { name: prompt })).toBeVisible()
})

test("@mock switch surface and model; a setting in the dialog updates the cost", async ({
  page,
}) => {
  const email = uniqueEmail("settings")
  await signIn(page, email, "/image")
  await setCredits(email, 5000)
  await page.reload()
  // Soul 2.0 (the default): one image, then a batch of four in the dialog.
  const before = await generateButton(page).textContent()
  await page.getByRole("textbox", { name: /^Prompt/ }).fill("A lighthouse")
  // The price shows once the pricing rules have loaded.
  const priceNow = async () =>
    Number((await generateButton(page).textContent())!.replace(/\D/g, ""))
  await expect.poll(priceNow).toBeGreaterThan(0)
  const single = await priceNow()
  await page.getByRole("button", { name: /^Settings/ }).click()
  const dialog = page.getByRole("dialog", { name: /settings$/ })
  await selectOption(page, "Batch size", /^4 images/)
  await dialog.getByRole("button", { name: "Close" }).click()
  // Four images cost more than one (priced per image, rounded up once).
  await expect
    .poll(async () =>
      Number((await generateButton(page).textContent())!.replace(/\D/g, ""))
    )
    .toBeGreaterThan(single)
  expect(before).not.toBeNull()

  // Another model on the same surface.
  await chooseModel(page, "Z-Image Turbo")
  await expect(page).toHaveURL(/model=z-image-turbo/)
  // Another surface, through the main navigation.
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Video" })
    .click()
  await expect(
    page.getByRole("heading", { name: "Video generator" })
  ).toBeVisible()
  await chooseModel(page, "Kling 3.0")
  await expect(page).toHaveURL(/model=kling-3/)
})

test("@mock a video from start and end frames, and one from references", async ({
  page,
}) => {
  const email = uniqueEmail("video")
  await signIn(page, email, "/image")
  await setCredits(email, 5000)
  await page.reload()
  const frame = "A quiet harbor at dawn"
  const lastFrame = "The same harbor in full sun"
  for (const prompt of [frame, lastFrame]) {
    await promptAndGenerate(page, prompt)
    await expect(page.getByRole("img", { name: prompt })).toBeVisible()
    await expect(generateButton(page)).toBeEnabled()
  }

  // Start and end frames (Seedance 2.5, Text / Frames).
  await page.goto("/video")
  // A frame already in use is not offered again, so each end gets its own image.
  for (const [which, image] of [
    ["start", frame],
    ["end", lastFrame],
  ]) {
    await page.getByRole("button", { name: `Add ${which} frame` }).click()
    const library = page.getByRole("dialog", { name: "Asset library" })
    await library.getByRole("tab", { name: "Images" }).click()
    await library.getByRole("button", { name: `Use ${image}` }).click()
    await expect(library).toBeHidden()
    await expect(
      page.getByRole("button", { name: `Replace ${which} frame` })
    ).toBeVisible()
  }
  const framed = "The boats drift as the sun rises"
  await promptAndGenerate(page, framed)
  const video = await runFor(email, framed)
  expect(video.status).toBe("completed")
  expect(video.modelId).toBe("seedance-2.5")
  expect(video.outputs[0]?.kind).toBe("video")
  const roles = (video as unknown as { media: { role: string }[] }).media
    .map((m) => m.role)
    .sort()
  expect(roles).toEqual(["end", "start"])
  await expect(page.locator("video").first()).toBeVisible()

  // References (Seedance 2.5, References).
  await page.goto("/video")
  await page.getByRole("tab", { name: "References" }).click()
  // The panel keeps its media across pages: start from no references.
  const attached = page.getByRole("list", { name: "Attached references" })
  for (const remove of await attached
    .getByRole("button", { name: /^Remove / })
    .all())
    await remove.click()
  await page.getByRole("button", { name: "Add references" }).click()
  const library = page.getByRole("dialog", { name: "Asset library" })
  await library.getByRole("tab", { name: "Images" }).click()
  // References take several at once: select, then add.
  await library.getByRole("button", { name: `Select ${frame}` }).click()
  await library.getByRole("button", { name: "Add 1" }).click()
  await expect(library).toBeHidden()
  await expect(attached.getByRole("listitem")).toHaveCount(1)
  const referenced = "The harbor, now at night, lanterns glowing"
  await promptAndGenerate(page, referenced)
  const fromReferences = await runFor(email, referenced)
  expect(fromReferences.status).toBe("completed")
  expect(
    (fromReferences as unknown as { modelPath: string }).modelPath
  ).toContain("reference-to-video")
})
