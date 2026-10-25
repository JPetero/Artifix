import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

// Every same-origin link in the auth and legal components resolves to an app
// route, so the sign-in consent never points at a 404 (brief §9, decision 13.18).
const root = new URL("../", import.meta.url)
const path = (relative) => fileURLToPath(new URL(relative, root))

// Route groups such as app/(marketing) and app/(app) add no URL segment.
const routeRoots = [
  "app",
  ...readdirSync(path("app"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\(.+\)$/.test(entry.name))
    .map((entry) => `app/${entry.name}`),
]

function routeExists(href) {
  const pathname = href.split(/[?#]/)[0].replace(/\/$/, "")
  return routeRoots.some((dir) => existsSync(path(`${dir}${pathname}/page.tsx`)))
}

test("auth and legal links resolve to app routes", () => {
  const files = ["components/auth", "components/legal"].flatMap((dir) =>
    readdirSync(path(dir))
      .filter((file) => file.endsWith(".tsx"))
      .map((file) => `${dir}/${file}`)
  )
  const hrefs = new Set()
  for (const file of files) {
    const source = readFileSync(path(file), "utf8")
    for (const [, href] of source.matchAll(/href[=:]\s*["'](\/[^"']*)["']/g)) hrefs.add(href)
  }
  for (const href of ["/legal/terms", "/legal/privacy", "/legal/acceptable-use"]) assert.ok(hrefs.has(href), href)
  for (const href of hrefs) assert.ok(routeExists(href), `${href} has no app route`)
})
