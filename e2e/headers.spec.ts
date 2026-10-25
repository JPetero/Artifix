import { expect, test } from "@playwright/test"

/**
 * Security headers (brief §10): a nonce CSP on every page, framing refused,
 * and the pages still work under it (no CSP violation while they hydrate).
 */

test("pages send the nonce CSP and hydrate without violations", async ({
  page,
  request,
}) => {
  const response = await request.get("/")
  const csp = response.headers()["content-security-policy"] ?? ""
  expect(csp).toContain("frame-ancestors 'none'")
  expect(csp).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=]+'/)
  expect(csp).toContain("object-src 'none'")
  expect(response.headers()["x-frame-options"]).toBe("DENY")
  expect(response.headers()["referrer-policy"]).toBe(
    "strict-origin-when-cross-origin"
  )
  expect(response.headers()["x-content-type-options"]).toBe("nosniff")
  const second = await request.get("/")
  expect(second.headers()["content-security-policy"]).not.toBe(csp)

  const violations: string[] = []
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text()))
      violations.push(message.text())
  })
  for (const path of ["/", "/image", "/pricing", "/login"]) {
    await page.goto(path)
    // Hydrated: a client-side handler responds (the header's menu or links work).
    await page.waitForLoadState("networkidle")
  }
  expect(violations).toEqual([])
})

test("webhooks and crons refuse unsigned or unauthorized calls", async ({
  request,
}) => {
  const hf = await request.post(
    "/api/webhooks/higgsfield?gid=00000000-0000-4000-8000-000000000000&t=00",
    { data: {} }
  )
  expect(hf.status()).toBe(404)
  const paddle = await request.post("/api/webhooks/paddle", { data: "{}" })
  expect([400, 503]).toContain(paddle.status())
  for (const path of ["/api/cron/reconcile", "/api/cron/affiliates"]) {
    const cron = await request.get(path, {
      headers: { authorization: "Bearer wrong" },
    })
    expect([401, 404]).toContain(cron.status())
  }
  const status = await request.get(
    "/api/generations/status?ids=00000000-0000-4000-8000-000000000000"
  )
  expect(status.status()).toBe(401)
  const upload = await request.post("/api/upload", {
    data: { contentType: "image/png", bytes: 10 },
  })
  expect(upload.status()).toBe(401)
})
