#!/usr/bin/env node
/**
 * Builds the owner package (decision 13.61): the Artifix app as tracked in
 * git (no .env files, no .data, no reference screenshots), encrypted with a
 * password, for the owner only.
 *
 *   node scripts/build-owner-package.mjs --owner you@example.com
 *
 * Asks for the password twice (or reads ARTIFIX_PACKAGE_PASSWORD) and
 * writes dist/owner/ArtifixOwner.pkg and dist/owner/install.mjs. Keep the
 * password somewhere safe: without it the package cannot be opened.
 */
import { execFileSync } from "node:child_process"
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { ask, encryptPackage, packArchive, SELF } from "./owner-install.mjs"

// Tracked files only (.env.local and .data are never tracked); the
// reference screenshots and research notes are not needed to run the app.
const EXCLUDE = [
  /^docs\/screens\//,
  /^docs\/research\//,
  /(^|\/)\.env(?!\.example$)(\..*)?$/,
]

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")
const args = process.argv.slice(2)
const ownerAt = args.indexOf("--owner")
const owner = ownerAt >= 0 ? args[ownerAt + 1] : undefined
if (!owner || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner)) {
  console.error("Usage: node scripts/build-owner-package.mjs --owner <your admin email>")
  process.exit(1)
}
const outAt = args.indexOf("--out")
const outDir = outAt >= 0 ? args[outAt + 1] : join(root, "dist", "owner")

let password = process.env.ARTIFIX_PACKAGE_PASSWORD
if (!password) {
  password = await ask("Package password (12+ characters): ", true)
  const again = await ask("Repeat the password: ", true)
  if (again !== password) {
    console.error("The passwords differ.")
    process.exit(1)
  }
}

const paths = execFileSync("git", ["ls-files", "-z"], { cwd: root })
  .toString("utf8")
  .split("\0")
  .filter((p) => p && !EXCLUDE.some((re) => re.test(p)))
const files = []
for (const path of paths) {
  const full = join(root, path)
  const info = await stat(full).catch(() => null)
  if (!info?.isFile()) continue
  files.push({ path, data: await readFile(full), mode: info.mode & 0o777 })
}
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root })
  .toString()
  .trim()
const meta = { owner, createdAt: new Date().toISOString(), commit, files: files.length }
const encrypted = await encryptPackage(packArchive(meta, files), password)
await mkdir(outDir, { recursive: true })
await writeFile(join(outDir, "ArtifixOwner.pkg"), encrypted)
await copyFile(SELF, join(outDir, "install.mjs"))
console.log(
  `${join(outDir, "ArtifixOwner.pkg")}: ${files.length} files, ${(encrypted.length / 1e6).toFixed(1)} MB, owner ${owner}, commit ${commit}`
)
console.log(`Install on your PC: node install.mjs ArtifixOwner.pkg`)
