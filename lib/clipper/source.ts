/**
 * Clipper source links (decision 13.42, spec "Inputs"): https only; a
 * direct video file, or a Google Drive / Dropbox share link turned into its
 * direct-download form. YouTube, TikTok and Instagram are refused by name
 * and nothing is ever downloaded from them. The download itself checks the
 * Content-Type, the size and private addresses (download.ts).
 */

export const BLOCKED_SOURCE_MESSAGE =
  "Upload the file or paste a direct link to a video file you have rights to."

const BLOCKED_HOSTS = [
  "youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "tiktok.com",
  "tiktokcdn.com",
  "instagram.com",
  "instagr.am",
  "cdninstagram.com",
]

export const VIDEO_EXTENSIONS = ["mp4", "mov", "webm", "m4v"] as const

export type NormalizedSource =
  | { ok: true; url: string; kind: "direct" | "drive" | "dropbox" }
  | { ok: false; error: string }

const onHost = (host: string, domain: string) =>
  host === domain || host.endsWith(`.${domain}`)

export function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "")
  return BLOCKED_HOSTS.some((domain) => onHost(h, domain))
}

/** A Drive file id from /file/d/<id>/…, open?id=, uc?id= or download?id=. */
function driveFileId(url: URL): string | null {
  const fromPath = url.pathname.match(/\/file\/d\/([\w-]{10,})/)
  const id = fromPath?.[1] ?? url.searchParams.get("id")
  return id && /^[\w-]{10,}$/.test(id) ? id : null
}

export function normalizeSourceUrl(raw: string): NormalizedSource {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return { ok: false, error: "Paste a full https:// link." }
  }
  const host = url.hostname.toLowerCase()
  if (isBlockedHost(host)) return { ok: false, error: BLOCKED_SOURCE_MESSAGE }
  if (url.protocol !== "https:")
    return { ok: false, error: "Only https:// links are accepted." }
  if (url.username || url.password)
    return { ok: false, error: "Links with credentials are refused." }

  if (onHost(host, "drive.google.com") || onHost(host, "docs.google.com")) {
    const id = driveFileId(url)
    if (!id)
      return {
        ok: false,
        error:
          "Use a Google Drive file link (drive.google.com/file/d/…), shared as anyone with the link.",
      }
    // The usercontent host with confirm=t skips the "can't scan for
    // viruses" page that large files get on uc?export=download.
    return {
      ok: true,
      kind: "drive",
      url: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
    }
  }
  if (onHost(host, "drive.usercontent.google.com")) {
    const id = url.searchParams.get("id")
    if (!id || !/^[\w-]{10,}$/.test(id))
      return { ok: false, error: "That Google Drive link has no file id." }
    return {
      ok: true,
      kind: "drive",
      url: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
    }
  }
  if (onHost(host, "dropbox.com")) {
    if (!/^\/(s|scl\/fi)\//.test(url.pathname))
      return {
        ok: false,
        error: "Use a Dropbox file share link (dropbox.com/scl/fi/… or /s/…).",
      }
    url.hostname = "www.dropbox.com"
    url.searchParams.delete("raw")
    url.searchParams.set("dl", "1")
    url.hash = ""
    return { ok: true, kind: "dropbox", url: url.href }
  }
  if (onHost(host, "dl.dropboxusercontent.com"))
    return { ok: true, kind: "dropbox", url: url.href }

  const ext = url.pathname.split(".").pop()?.toLowerCase() ?? ""
  if (!(VIDEO_EXTENSIONS as readonly string[]).includes(ext))
    return {
      ok: false,
      error: `That looks like a web page, not a video file. ${BLOCKED_SOURCE_MESSAGE}`,
    }
  return { ok: true, kind: "direct", url: url.href }
}

/** What a download may answer: video/*, or a share host's generic binary. */
export function isVideoContentType(
  contentType: string,
  kind: "direct" | "drive" | "dropbox"
): boolean {
  const type = contentType.split(";")[0]!.trim().toLowerCase()
  if (type.startsWith("video/")) return true
  if (kind === "direct") return false
  return type === "application/octet-stream" || type === "application/binary"
}
