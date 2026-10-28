import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

// Site chrome (Phase 6 shell): the nav model, active matching, the mega-menu
// content generated from the catalog, the footer columns, and that every
// same-origin link in the chrome resolves to a route (or to a page another
// Phase 6 agent is building, listed below).
const root = new URL("../", import.meta.url)
const path = (relative) => fileURLToPath(new URL(relative, root))
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), root).href : specifier
    try {
      return nextResolve(target, context)
    } catch (error) {
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT") return nextResolve(`${target}/index.ts`, context)
      if (error.code === "ERR_MODULE_NOT_FOUND") return nextResolve(`${target}.ts`, context)
      throw error
    }
  },
})

const nav = await import("../lib/site/nav.ts")
const menus = await import("../lib/site/nav-menus.ts")
const explore = await import("../lib/site/explore.ts")
const { MODELS, entryTabs } = await import("../generation/catalog/index.ts")

// Pages other Phase 6 agents build; trim this list as they land.
const PENDING_ROUTES = new Set(["/pricing", "/account", "/account/billing"])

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

test("the top nav lists our nine items in the brief's order", () => {
  assert.deepEqual(
    nav.NAV_ITEMS.map((item) => [item.label, item.href]),
    [
      ["Explore", "/"],
      ["Image", "/image"],
      ["Video", "/video"],
      ["Audio", "/audio"],
      ["Effects", "/effects"],
      ["Studios", "/studios"],
      ["Cast", "/cast"],
      ["Community", "/community"],
      ["Pricing", "/pricing"],
    ]
  )
  assert.deepEqual(
    nav.NAV_ITEMS.filter((item) => item.menu).map((item) => item.menu),
    ["image", "video"]
  )
  for (const item of nav.NAV_ITEMS) assert.doesNotMatch(`${item.label} ${item.description}`, /higgsfield/i)
})

test("active matching: exact home, prefixes below, query and trailing slash ignored", () => {
  const cases = [
    ["/", "explore"],
    ["", "explore"],
    ["/?ref=x", "explore"],
    ["/image", "image"],
    ["/image/", "image"],
    ["/image?model=soul-2", "image"],
    ["/video", "video"],
    ["/audio", "audio"],
    ["/effects", "effects"],
    ["/effects/neon-glow", "effects"],
    ["/studios", "studios"],
    ["/studios/recast", "studios"],
    ["/cast/1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c11", "cast"],
    ["/films", "cast"],
    ["/community", "community"],
    ["/g/1f0c7a52-2b1d-4c1e-9d55-3f1b5f0a2c11", "community"],
    ["/pricing", "pricing"],
    ["/videos", null],
    ["/imagery", null],
    ["/account", null],
    ["/account/billing", null],
    ["/assets", null],
    ["/legal/terms", null],
    ["/login", null],
  ]
  for (const [path, expected] of cases) assert.equal(nav.activeNavItem(path), expected, path)
  assert.equal(nav.matchesPath("/", "/"), true)
  assert.equal(nav.matchesPath("/image", "/"), false)
  assert.equal(nav.normalizePath("video//"), "/video")
})

test("footer: Product, Company and Legal columns with our links only", () => {
  const columns = nav.footerColumns("support@artifix.ai")
  assert.deepEqual(
    columns.map((c) => c.title),
    ["Product", "Company", "Legal"]
  )
  assert.deepEqual(
    columns[0].links.map((l) => l.label),
    ["Image", "Video", "Audio", "Effects", "Studios", "Cast", "Community", "Pricing"]
  )
  assert.ok(columns[1].links.some((l) => l.kind === "mail" && l.address === "support@artifix.ai"))
  assert.ok(columns[1].links.some((l) => l.kind === "link" && l.href === "/developers"))
  assert.deepEqual(
    columns[2].links.map((l) => (l.kind === "link" ? l.href : l.kind)),
    ["/legal/terms", "/legal/privacy", "/legal/acceptable-use", "cookie-settings"]
  )
  assert.deepEqual(
    nav.ACCOUNT_LINKS.map((l) => l.href),
    ["/assets", "/link-pages", "/account", "/account/billing", "/account/api-keys"]
  )
})

test("mega-menus list catalog models of their surface, badged first, capped", () => {
  const built = menus.buildNavMenus()
  for (const surface of ["image", "video"]) {
    const menu = built[surface]
    assert.equal(menu.surface, surface)
    assert.ok(menu.models.length > 0 && menu.models.length <= menus.MENU_MODEL_LIMIT)
    assert.equal(menu.modelCount, MODELS.filter((m) => m.surface === surface).length)
    for (const row of menu.models) {
      const model = MODELS.find((m) => m.id === row.id)
      assert.ok(model, `${row.id} is a public catalog model`)
      assert.equal(model.surface, surface)
      assert.ok(entryTabs(model).includes("create"))
      assert.equal(row.href, `/${surface}?model=${encodeURIComponent(row.id)}`)
      assert.equal(row.title, model.label)
      if (model.icon) assert.deepEqual(row.icon, { kind: "model", src: `/model-icons/${model.icon}.svg` })
      assert.ok(!row.icon.src || existsSync(path(`public${row.icon.src}`)), `${row.icon.src} exists`)
    }
    // Every badged create entry fits under the cap, so all of them are listed.
    const badged = MODELS.filter(
      (m) => m.surface === surface && entryTabs(m).includes("create") && menus.modelBadge(m)
    )
    for (const model of badged.slice(0, menus.MENU_MODEL_LIMIT))
      assert.ok(menu.models.some((row) => row.id === model.id), `${model.id} listed`)
    assert.equal(menu.features.at(-1).href, "/effects")
  }
  const video = built.video.features.map((row) => row.id)
  assert.deepEqual(video, ["create-video", "edit-video", "motion-control", "effects"])
  const edit = built.video.features[1].href.split("model=")[1]
  assert.ok(entryTabs(MODELS.find((m) => m.id === edit)).includes("edit"))
  const motion = built.video.features[2].href.split("model=")[1]
  assert.ok(entryTabs(MODELS.find((m) => m.id === motion)).includes("motion"))
})

test("menuModels prefers badged entries, then one per provider", () => {
  const fake = (id, provider, badges = []) => ({ id, provider, badges, surface: "video", tabs: ["create"], label: id })
  const pool = [fake("a1", "A"), fake("a2", "A"), fake("a3", "A", ["TOP"]), fake("b1", "B"), fake("c1", "C", ["NEW"])]
  assert.deepEqual(
    menus.menuModels("video", pool, 3).map((m) => m.id),
    ["a3", "b1", "c1"]
  )
  assert.deepEqual(
    menus.menuModels("video", pool, 4).map((m) => m.id),
    ["a1", "a3", "b1", "c1"]
  )
})

test("Explore features catalog models and the audio page links sound-capable video models", () => {
  const featured = explore.featuredModels()
  assert.ok(featured.length >= 6)
  for (const card of featured) {
    const model = MODELS.find((m) => m.id === card.id)
    assert.ok(model)
    assert.equal(card.description, model.description)
    assert.equal(card.href, `/${model.surface}?model=${encodeURIComponent(model.id)}`)
  }
  assert.deepEqual(explore.featuredModels(["no-such-model", "kling-3"]).map((c) => c.id), ["kling-3"])
  const sound = explore.soundModelLinks()
  assert.ok(sound.length >= 4)
  for (const link of sound) {
    const model = MODELS.find((m) => m.id === link.id)
    assert.equal(model.surface, "video")
    assert.ok(link.href.startsWith("/video?model="))
  }
})

test("every same-origin link in the site chrome resolves to a route", () => {
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(path(dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(rel)
      else if (/\.(tsx?|mjs)$/.test(entry.name)) files.push(rel)
    }
  }
  walk("components/site")
  walk("lib/site")
  const hrefs = new Set(nav.NAV_ITEMS.map((item) => item.href))
  for (const file of files) {
    const source = readFileSync(path(file), "utf8")
    for (const [, href] of source.matchAll(/href[=:]\s*["'](\/[^"'`]*)["']/g)) hrefs.add(href)
  }
  for (const href of ["/", "/image", "/video", "/audio", "/legal/terms", "/legal/privacy", "/legal/acceptable-use"])
    assert.ok(routeExists(href), `${href} has an app route`)
  for (const href of hrefs) {
    const pathname = href.split(/[?#]/)[0]
    assert.ok(routeExists(href) || PENDING_ROUTES.has(pathname), `${href} has no app route`)
  }
})
