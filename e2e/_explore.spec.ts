import { test } from "@playwright/test"
import { signIn, uniqueEmail } from "./helpers/auth"
import { db, userByEmail } from "./helpers/db"

test("explore", async ({ page }) => {
  const email = uniqueEmail("explore")
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE", m.text().slice(0, 300)) })
  await signIn(page, email, "/assets")
  await page.getByRole("button", { name: "New project" }).click()
  await page.getByRole("textbox", { name: "Project name" }).fill("Trip")
  await page.getByRole("button", { name: "Create" }).click()
  await page.waitForTimeout(2500)
  const user = await userByEmail(email)
  console.log("PROJECTS", JSON.stringify(await (await db()).collection("projects").find({ userId: user!._id.toHexString() }).toArray()))
  console.log("URL", page.url())
  console.log((await page.locator("body").ariaSnapshot()).slice(0, 3000))
})
