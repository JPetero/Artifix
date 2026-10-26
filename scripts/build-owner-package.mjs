#!/usr/bin/env node
/**
 * Builds the owner package (decisions 13.64, 13.65): the Artifix app as
 * tracked in git (no .env files, no .data, no reference screenshots),
 * encrypted for the owner only.
 *
 *   pnpm owner:package --owner you@example.com            (authenticator)
 *   pnpm owner:package --owner you@example.com --password (offline password)
 *
 * Authenticator mode (default): a random package id; the key is derived
 * from OWNER_PACKAGE_SECRET (.env.local, the same value as on Vercel) and
 * the owner email. Installing asks for the owner's Google Authenticator
 * code, which the site at APP_URL (or --url) checks before it releases
 * the key. Password mode asks for a password twice instead.
 * Writes dist/owner/ArtifixOwner.pkg and dist/owner/install.mjs.
 */
import { execFileSync } from "node:child_process"
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { randomBytes } from "node:crypto"

import {
  ask,
  derivePackageKey,
  encryptPackage,
  packArchive,
  sealWithKey,
  SELF,
} from "./owner-install.mjs"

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

const passwordMode = args.includes("--password")
const urlAt = args.indexOf("--url")
const siteUrl = (urlAt >= 0 ? args[urlAt + 1] : process.env.APP_URL)?.replace(/\/+$/, "")
const secret = process.env.OWNER_PACKAGE_SECRET
let password = process.env.ARTIFIX_PACKAGE_PASSWORD
if (passwordMode) {
  if (!password) {
    password = await ask("Package password (12+ characters): ", true)
    const again = await ask("Repeat the password: ", true)
    if (again !== password) {
      console.error("The passwords differ.")
      process.exit(1)
    }
  }
} else {
  if (!secret || secret.length < 32) {
    console.error("Set OWNER_PACKAGE_SECRET (32+ characters, the same value as on Vercel) in .env.local, or pass --password.")
    process.exit(1)
  }
  if (!siteUrl || !/^https?:\/\//.test(siteUrl)) {
    console.error("Set APP_URL (your live site, e.g. https://artifix.example) in .env.local or pass --url.")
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
const archive = packArchive(meta, files)
const packageId = randomBytes(16).toString("hex")
const encrypted = passwordMode
  ? await encryptPackage(archive, password)
  : sealWithKey(archive, derivePackageKey(secret, packageId, owner), { packageId, url: siteUrl })
await mkdir(outDir, { recursive: true })
await writeFile(join(outDir, "ArtifixOwner.pkg"), encrypted)
await copyFile(SELF, join(outDir, "install.mjs"))
console.log(
  `${join(outDir, "ArtifixOwner.pkg")}: ${files.length} files, ${(encrypted.length / 1e6).toFixed(1)} MB, owner ${owner}, commit ${commit}`
)
console.log(
  passwordMode
    ? "Install on your PC: node install.mjs ArtifixOwner.pkg (asks the password)"
    : `Install on your PC: node install.mjs ArtifixOwner.pkg (asks your Google Authenticator code; ${siteUrl} must be deployed with the same OWNER_PACKAGE_SECRET)`
)
