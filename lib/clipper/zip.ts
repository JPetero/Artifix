import { createWriteStream } from "node:fs"
import { readFile } from "node:fs/promises"
import { crc32 } from "node:zlib"

/**
 * A minimal store-only ZIP writer for the clipper's batch export (MP4s do
 * not compress further, so no deflate; no dependency). One file is read
 * into memory at a time. Refuses archives past the 4 GB non-ZIP64 limit.
 */

export type ZipEntry = { name: string; path?: string; data?: Buffer }

const LIMIT = 0xffffffff

export async function writeZip(target: string, entries: ZipEntry[]) {
  const out = createWriteStream(target)
  const write = (chunk: Buffer) =>
    new Promise<void>((resolve, reject) =>
      out.write(chunk, (error) => (error ? reject(error) : resolve()))
    )
  const central: Buffer[] = []
  let offset = 0
  try {
    for (const entry of entries) {
      const data = entry.data ?? (await readFile(entry.path!))
      const name = Buffer.from(entry.name, "utf8")
      const crc = crc32(data) >>> 0
      if (offset + data.length + 30 + name.length > LIMIT)
        throw new Error(
          "The ZIP would pass 4 GB; download the clips one by one."
        )
      const local = Buffer.alloc(30)
      local.writeUInt32LE(0x04034b50, 0)
      local.writeUInt16LE(20, 4) // version needed
      local.writeUInt16LE(0x0800, 6) // UTF-8 names
      local.writeUInt16LE(0, 8) // stored
      local.writeUInt32LE(0, 10) // time/date
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(data.length, 18)
      local.writeUInt32LE(data.length, 22)
      local.writeUInt16LE(name.length, 26)
      local.writeUInt16LE(0, 28)
      const header = Buffer.alloc(46)
      header.writeUInt32LE(0x02014b50, 0)
      header.writeUInt16LE(20, 4)
      header.writeUInt16LE(20, 6)
      header.writeUInt16LE(0x0800, 8)
      header.writeUInt16LE(0, 10)
      header.writeUInt32LE(0, 12)
      header.writeUInt32LE(crc, 16)
      header.writeUInt32LE(data.length, 20)
      header.writeUInt32LE(data.length, 24)
      header.writeUInt16LE(name.length, 28)
      header.writeUInt32LE(offset, 42)
      central.push(header, name)
      await write(local)
      await write(name)
      await write(data)
      offset += 30 + name.length + data.length
    }
    const directory = Buffer.concat(central)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(directory.length, 12)
    end.writeUInt32LE(offset, 16)
    await write(directory)
    await write(end)
  } finally {
    await new Promise<void>((resolve) => out.end(resolve))
  }
}
