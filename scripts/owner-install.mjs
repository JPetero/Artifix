#!/usr/bin/env node
/**
 * Artifix owner package installer (decision 13.61). Standalone: copy it with
 * ArtifixOwner.pkg anywhere and run
 *
 *   node install.mjs ArtifixOwner.pkg [--dir C:\ArtifixStudio\app] [--update]
 *
 * It asks for the package password and the owner email, decrypts and
 * checks the package (AES-256-GCM, scrypt key: a wrong password or a
 * changed byte fails), unpacks the Artifix app, and writes the owner lock
 * (.data/local-gpu/owner.lock: owner email + a hash of this PC's machine
 * id), so Local GPU mode then works only for that account on this PC.
 * --update installs a newer package over an existing install and keeps
 * .env.local and .data (jobs, LoRA library, presets, the lock).
 *
 * ARTIFIX_PACKAGE_PASSWORD and ARTIFIX_OWNER_EMAIL skip the questions
 * (for scripted runs and tests).
 */
import { execFile } from "node:child_process"
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCb,
} from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, join, normalize, resolve, sep } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath, pathToFileURL } from "node:url"
import { gunzipSync, gzipSync } from "node:zlib"

export const MAGIC = Buffer.from("ARTIFIXPKG\u0001", "latin1") // 11 bytes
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

export async function installPackage({ pkg, dir, password, ownerEmail, update = false, machineRaw }) {
  const plain = await decryptPackage(await readFile(pkg), password)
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
  const pkg = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--dir")
  if (!pkg) {
    console.error("Usage: node install.mjs ArtifixOwner.pkg [--dir <folder>] [--update]")
    process.exit(1)
  }
  const dirFlag = args.indexOf("--dir")
  const fallback = process.platform === "win32" ? "C:\\ArtifixStudio\\app" : join(process.env.HOME ?? ".", "ArtifixStudio", "app")
  const dir = dirFlag >= 0 ? args[dirFlag + 1] : fallback
  const password = process.env.ARTIFIX_PACKAGE_PASSWORD ?? (await ask("Package password: ", true))
  const ownerEmail = process.env.ARTIFIX_OWNER_EMAIL ?? (await ask("Owner email: ", false))
  const result = await installPackage({ pkg, dir, password, ownerEmail, update: args.includes("--update") })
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
