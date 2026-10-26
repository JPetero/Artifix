/**
 * `pnpm owner:secret` (decision 13.67): creates OWNER_PACKAGE_SECRET once
 * and puts the same value in .env.local and in Vercel Production, without
 * ever printing it. Run it yourself on your PC (Vercel CLI signed in). If
 * .env.local already has a secret, that value is reused, so the two places
 * always match. Afterwards, redeploy production.
 */
import { spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const envFile = `${root}.env.local`
const NAME = "OWNER_PACKAGE_SECRET"
const VERCEL = ["--yes", "vercel@65.2.0"]

const current = existsSync(envFile) ? readFileSync(envFile, "utf8") : ""
const found = current.match(new RegExp(`^${NAME}=(.+)$`, "m"))?.[1]?.trim()
const secret = found || randomBytes(36).toString("base64url")
if (found) console.log("1/2  .env.local already has the owner secret: reusing it.")
else {
  appendFileSync(
    envFile,
    `${current.endsWith("\n") || !current ? "" : "\n"}\n# Owner package (decision 13.67): the same value as on Vercel Production. Never share it.\n${NAME}=${secret}\n`
  )
  console.log("1/2  Saved a new owner secret in .env.local.")
}

const npx = process.platform === "win32" ? "npx.cmd" : "npx"
const vercel = (args, input) =>
  spawnSync(npx, [...VERCEL, ...args], {
    cwd: root,
    input,
    encoding: "utf8",
    shell: process.platform === "win32",
  })

// Replace any older value so Vercel matches .env.local exactly.
vercel(["env", "rm", NAME, "production", "--yes"])
const added = vercel(["env", "add", NAME, "production"], secret)
const output = `${added.stdout ?? ""}${added.stderr ?? ""}`.split(secret).join("…")
if (added.status === 0) {
  console.log("2/2  Saved the same secret in Vercel Production.")
  console.log("\nDone. Tell Claude \"done\": it redeploys the site and builds your owner package.")
} else {
  console.log("2/2  Vercel did not accept it:")
  console.log(output.trim().split("\n").slice(-4).join("\n"))
  console.log("\nIf it says you are not signed in, run: npx --yes vercel@65.2.0 login, then run this again.")
  process.exitCode = 1
}
