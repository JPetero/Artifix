#!/usr/bin/env node
/**
 * Artifix owner package installer (decisions 13.61, 13.62). Standalone:
 * copy it with ArtifixOwner.pkg anywhere and run
 *
 *   node install.mjs ArtifixOwner.pkg [--dir C:\ArtifixStudio\app] [--update]
 *
 * It asks for the owner email and the 6-digit Google Authenticator code
 * (the same authenticator as the admin sign-in); the Artifix site checks
 * the code and releases this package's key (POST /api/owner-package/unlock).
 * Older password packages ask for the password instead. It then decrypts
 * and checks the package (AES-256-GCM: a wrong key or a changed byte
 * fails), unpacks the Artifix app, and writes the owner lock
 * (.data/local-gpu/owner.lock: owner email + a hash of this PC's machine
 * id), so Local GPU mode then works only for that account on this PC.
 * --update installs a newer package over an existing install and keeps
 * .env.local and .data (jobs, LoRA library, presets, the lock).
 *
 * ARTIFIX_OWNER_EMAIL, ARTIFIX_OWNER_CODE (or ARTIFIX_PACKAGE_PASSWORD)
 * skip the questions (for scripted runs and tests).
 */
import { execFile } from "node:child_process"
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt as scryptCb,
} from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, join, normalize, resolve, sep } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath, pathToFileURL } from "node:url"
import { gunzipSync, gzipSync } from "node:zlib"

export const MAGIC = Buffer.from("ARTIFIXPKG\u0001", "latin1") // 11 bytes, password
export const MAGIC2 = Buffer.from("ARTIFIXPKG\u0002", "latin1") // authenticator
const LOG2_N = 17 // scrypt N = 131072: ~0.3 s per guess on a fast PC
const MIN_PASSWORD = 12

function deriveKey(password, salt, log2n) {
  return new Promise((done, fail) =>
    scryptCb(
      password.normalize("NFKC"),
      salt,
      32,
      { N: 2 ** log2n, r: 8, p: 1, maxmem: 512 * 1024 * 1024 },
      (error, key) => (error ? fail(error) : done(key))
    )
  )
}

/** files: [{ path, data: Buffer, mode }] + meta → one archive buffer. */
export function packArchive(meta, files) {
  const index = files.map((f) => ({
    path: f.path,
    size: f.data.length,
    mode: f.mode ?? 0o644,
  }))
  const header = Buffer.from(JSON.stringify({ meta, files: index }), "utf8")
  const length = Buffer.alloc(4)
  length.writeUInt32BE(header.length)
  return gzipSync(Buffer.concat([length, header, ...files.map((f) => f.data)]), {
    level: 9,
  })
}

export function unpackArchive(buffer) {
  const raw = gunzipSync(buffer)
  const length = raw.readUInt32BE(0)
  const { meta, files } = JSON.parse(raw.subarray(4, 4 + length).toString("utf8"))
  let offset = 4 + length
  return {
    meta,
    files: files.map((f) => {
      const data = raw.subarray(offset, offset + f.size)
      offset += f.size
      if (data.length !== f.size) throw new Error("Package is truncated.")
      return { ...f, data }
    }),
  }
}

export async function encryptPackage(plain, password, log2n = LOG2_N) {
  if (password.length < MIN_PASSWORD)
    throw new Error(`Use a password of at least ${MIN_PASSWORD} characters.`)
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const params = Buffer.from([log2n])
  const key = await deriveKey(password, salt, log2n)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(Buffer.concat([MAGIC, params, salt]))
  const body = Buffer.concat([cipher.update(plain), cipher.final()])
  return Buffer.concat([MAGIC, params, salt, iv, cipher.getAuthTag(), body])
}

export async function decryptPackage(file, password) {
  if (file.length < MAGIC.length + 45 || !file.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error("Not an Artifix owner package.")
  let at = MAGIC.length
  const log2n = file[at]
  at += 1
  if (log2n < 14 || log2n > 20) throw new Error("Not an Artifix owner package.")
  const salt = file.subarray(at, (at += 16))
  const iv = file.subarray(at, (at += 12))
  const tag = file.subarray(at, (at += 16))
  const key = await deriveKey(password, salt, log2n)
  const decipher = createDecipheriv("aes-256-gcm", key, iv)
  decipher.setAAD(Buffer.concat([MAGIC, Buffer.from([log2n]), salt]))
  decipher.setAuthTag(tag)
  try {
    return Buffer.concat([decipher.update(file.subarray(at)), decipher.final()])
  } catch {
    throw new Error("Wrong password, or the package file is damaged.")
  }
}

/** Must match lib/owner-package/key.ts (the site derives the same key). */
export function derivePackageKey(secret, packageId, ownerEmail) {
  return createHmac("sha256", secret)
    .update(`artifix-owner-package-v2:${packageId}:${ownerEmail.trim().toLowerCase()}`)
    .digest()
}

/** v2: MAGIC2 | id (16) | url length (2) | url | iv (12) | tag (16) | body. */
export function sealWithKey(plain, key, { packageId, url }) {
  const id = Buffer.from(packageId, "hex")
  if (id.length !== 16) throw new Error("Invalid package id.")
  const urlBytes = Buffer.from(url.replace(/\/+$/, ""), "utf8")
  const urlLength = Buffer.alloc(2)
  urlLength.writeUInt16BE(urlBytes.length)
  const head = Buffer.concat([MAGIC2, id, urlLength, urlBytes])
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(head)
  const body = Buffer.concat([cipher.update(plain), cipher.final()])
  return Buffer.concat([head, iv, cipher.getAuthTag(), body])
}

/** The unencrypted header: which kind, and for v2 the id and unlock URL. */
export function readHeader(file) {
  if (file.subarray(0, MAGIC.length).equals(MAGIC)) return { version: 1 }
  if (!file.subarray(0, MAGIC2.length).equals(MAGIC2) || file.length < MAGIC2.length + 46)
    throw new Error("Not an Artifix owner package.")
  let at = MAGIC2.length
  const packageId = file.subarray(at, (at += 16)).toString("hex")
  const urlLength = file.readUInt16BE(at)
  at += 2
  const url = file.subarray(at, (at += urlLength)).toString("utf8")
  return { version: 2, packageId, url, headLength: at }
}

export function openWithKey(file, key) {
  const { version, headLength } = readHeader(file)
  if (version !== 2) throw new Error("This package opens with a password.")
  const iv = file.subarray(headLength, headLength + 12)
  const tag = file.subarray(headLength + 12, headLength + 28)
  const decipher = createDecipheriv("aes-256-gcm", key, iv)
  decipher.setAAD(file.subarray(0, headLength))
  decipher.setAuthTag(tag)
  try {
    return Buffer.concat([decipher.update(file.subarray(headLength + 28)), decipher.final()])
  } catch {
    throw new Error("The package key does not open this file (damaged, or another owner's package).")
  }
}

/** Asks the Artifix site for the key; the site checks the authenticator code. */
export async function requestKey({ url, packageId, email, code, fetchImpl = fetch }) {
  let response
  try {
    response = await fetchImpl(`${url}/api/owner-package/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packageId, email, code }),
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw new Error(`Cannot reach ${url} to check the code. Check the internet connection and try again.`)
  }
  const body = await response.json().catch(() => null)
  if (!response.ok || typeof body?.key !== "string")
    throw new Error(body?.error ?? `The site answered ${response.status}.`)
  const key = Buffer.from(body.key, "base64")
  if (key.length !== 32) throw new Error("The site returned an invalid key.")
  return key
}

/** Must match lib/local-gpu/owner-lock.ts. */
export function hashMachine(raw) {
  return createHash("sha256")
    .update(`artifix-owner-lock:${raw.trim().toLowerCase()}`)
    .digest("hex")
}

function run(file, args) {
  return new Promise((done) =>
    execFile(file, args, { timeout: 4000, windowsHide: true }, (error, out) =>
      done(error ? "" : String(out))
    )
  )
}

export async function rawMachineId(platform = process.platform) {
  if (platform === "win32") {
    const out = await run("reg", ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"])
    return /MachineGuid\s+REG_SZ\s+([\w-]+)/i.exec(out)?.[1] ?? null
  }
  if (platform === "darwin") {
    const out = await run("ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"])
    return /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(out)?.[1] ?? null
  }
  for (const file of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
    const id = await readFile(file, "utf8").catch(() => "")
    if (id.trim()) return id.trim()
  }
  return null
}

/** A path inside `root` for an archive entry, or an error for anything else. */
export function safeTarget(root, path) {
  if (!path || isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.includes("\0"))
    throw new Error(`Refusing unsafe path in package: ${path}`)
  const target = resolve(root, normalize(path))
  if (!target.startsWith(resolve(root) + sep))
    throw new Error(`Refusing unsafe path in package: ${path}`)
  return target
}

const KEEP_ON_UPDATE = [".env.local", ".data"]

export async function installPackage({ pkg, dir, password, code, ownerEmail, update = false, machineRaw, unlockUrl, fetchImpl }) {
  const file = await readFile(pkg)
  const header = readHeader(file)
  let plain
  if (header.version === 2) {
    if (!code) throw new Error("Enter the 6-digit code from your authenticator app.")
    const key = await requestKey({
      url: (unlockUrl ?? header.url).replace(/\/+$/, ""),
      packageId: header.packageId,
      email: ownerEmail,
      code,
      fetchImpl,
    })
    plain = openWithKey(file, key)
  } else {
    if (!password) throw new Error("This package needs its password.")
    plain = await decryptPackage(file, password)
  }
  const { meta, files } = unpackArchive(plain)
  if (ownerEmail.trim().toLowerCase() !== String(meta.owner).trim().toLowerCase())
    throw new Error("That email is not the owner of this package.")
  const root = resolve(dir)
  if (existsSync(root) && (await readdir(root)).length && !update)
    throw new Error(`${root} is not empty. Pass --update to install over it (keeps .env.local and .data).`)
  for (const f of files) {
    if (KEEP_ON_UPDATE.some((k) => f.path === k || f.path.startsWith(`${k}/`))) continue
    const target = safeTarget(root, f.path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, f.data, { mode: f.mode })
  }
  const machine = machineRaw ?? (await rawMachineId())
  if (!machine) throw new Error("Could not read this PC's machine id, so the owner lock cannot be written.")
  const lockDir = join(root, ".data", "local-gpu")
  await mkdir(lockDir, { recursive: true })
  const lock = {
    version: 1,
    ownerEmail: meta.owner,
    machine: hashMachine(machine),
    createdAt: new Date().toISOString(),
  }
  await writeFile(join(lockDir, "owner.lock"), JSON.stringify(lock, null, 2))
  return { root, meta, files: files.length, lock }
}

function ask(question, hidden) {
  if (!process.stdin.isTTY || !hidden) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    return new Promise((done) => rl.question(question, (a) => (rl.close(), done(a))))
  }
  return new Promise((done, fail) => {
    process.stdout.write(question)
    const stdin = process.stdin
    let value = ""
    stdin.setRawMode(true)
    stdin.resume()
    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off("data", onData)
          process.stdout.write("\n")
          return done(value)
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false)
          return fail(new Error("Cancelled."))
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1)
        else value += ch
      }
    }
    stdin.on("data", onData)
  })
}

export { ask }

async function main() {
  const args = process.argv.slice(2)
  const pkg = args.find((a, i) => !a.startsWith("--") && !["--dir", "--url"].includes(args[i - 1]))
  if (!pkg) {
    console.error("Usage: node install.mjs ArtifixOwner.pkg [--dir <folder>] [--update] [--url <site>]")
    process.exit(1)
  }
  const dirFlag = args.indexOf("--dir")
  const fallback = process.platform === "win32" ? "C:\\ArtifixStudio\\app" : join(process.env.HOME ?? ".", "ArtifixStudio", "app")
  const dir = dirFlag >= 0 ? args[dirFlag + 1] : fallback
  const header = readHeader(await readFile(pkg))
  const ownerEmail = process.env.ARTIFIX_OWNER_EMAIL ?? (await ask("Owner email: ", false))
  let password
  let code
  if (header.version === 2) {
    console.log(`The code is checked by ${header.url}.`)
    code = process.env.ARTIFIX_OWNER_CODE ?? (await ask("6-digit code from Google Authenticator (Artifix): ", false))
  } else password = process.env.ARTIFIX_PACKAGE_PASSWORD ?? (await ask("Package password: ", true))
  const urlFlag = args.indexOf("--url")
  const result = await installPackage({
    pkg,
    dir,
    password,
    code,
    ownerEmail,
    update: args.includes("--update"),
    unlockUrl: urlFlag >= 0 ? args[urlFlag + 1] : undefined,
  })
  console.log(`Installed Artifix (${result.files} files, built ${result.meta.createdAt}, commit ${result.meta.commit}) into ${result.root}`)
  console.log(`Owner lock: ${result.lock.ownerEmail} on this PC only.`)
  console.log("Next:")
  console.log(`  1. cd "${result.root}" && pnpm install`)
  console.log("  2. Models and ComfyUI (first time): installer\\ArtifixSetup.cmd")
  console.log("  3. Copy .env.example to .env.local and set LOCAL_GPU_URL=http://127.0.0.1:8188")
  console.log("  4. pnpm dev, sign in with the owner account, open /admin/local-gpu")
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })

export const SELF = fileURLToPath(import.meta.url)
