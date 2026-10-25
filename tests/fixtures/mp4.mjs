// Tiny MP4 builders for the duration probe tests: an `ftyp`, a `moov` with
// an `mvhd` (version 0 or 1), and an `mdat`, in either order.

export function box(type, ...payloads) {
  const body = Buffer.concat(payloads)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(8 + body.length, 0)
  head.write(type, 4, "ascii")
  return Buffer.concat([head, body])
}

export function mvhd({ timescale, duration, version = 0 }) {
  if (version === 1) {
    const body = Buffer.alloc(4 + 8 + 8 + 4 + 8 + 80)
    body.writeUInt8(1, 0)
    body.writeUInt32BE(timescale, 20)
    body.writeUInt32BE(Math.floor(duration / 2 ** 32), 24)
    body.writeUInt32BE(duration % 2 ** 32, 28)
    return box("mvhd", body)
  }
  const body = Buffer.alloc(4 + 4 + 4 + 4 + 4 + 80)
  body.writeUInt32BE(timescale, 12)
  body.writeUInt32BE(duration, 16)
  return box("mvhd", body)
}

/** An MP4 of `seconds` (timescale 1000); `moovLast` puts the movie box after the media data. */
export function mp4(
  seconds,
  { moovLast = false, version = 0, mdatBytes = 2048 } = {}
) {
  const ftyp = box("ftyp", Buffer.from("isom0000isomiso2", "ascii"))
  const moov = box(
    "moov",
    mvhd({ timescale: 1000, duration: Math.round(seconds * 1000), version }),
    box("trak", Buffer.alloc(16))
  )
  const mdat = box("mdat", Buffer.alloc(mdatBytes, 7))
  return moovLast
    ? Buffer.concat([ftyp, mdat, moov])
    : Buffer.concat([ftyp, moov, mdat])
}
