/**
 * The pending action saved when a signed-out user clicks Generate, Upload or
 * New project (brief §5, decisions 6.7, 8.7). Plain functions over
 * `localStorage` so they are testable without React.
 *
 * A resume belongs to one sign-in attempt and one account:
 *
 * - it lives in localStorage only (one store shared by every tab), so taking
 *   it in the tab the magic link opened removes it everywhere and a reload of
 *   the original tab never runs it again;
 * - it carries a random `nonce`, and the magic link's callbackUrl carries
 *   `?resume=<nonce>`: a sign-in that did not come from that link (another
 *   tab, the sidebar, a later sign-in) never resumes it;
 * - once the link is sent it is stamped with the address it went to, and it
 *   only resumes for a viewer with that email;
 * - it expires after RESUME_MAX_AGE_MS, and it is cleared when the modal
 *   closes without sending a link, and on sign-out.
 */

export type ResumeKind = "generate" | "upload" | "project"

export type PendingResume = {
  kind: ResumeKind
  /** Whatever the page needs to rebuild its state (dock state, trigger…). */
  state: unknown
  /** The path the action started on; resumes only run there. */
  path: string
  createdAt: number
  /** Ties the entry to the magic link that carries `?resume=<nonce>`. */
  nonce: string
  /** The address the link was sent to; unset until a link is sent. */
  email?: string
}

export const RESUME_STORAGE_KEY = "artifix:auth-resume"
/** The query parameter the magic link's callbackUrl carries. */
export const RESUME_PARAM = "resume"
/** A resume older than this is dropped (well under the link's lifetime). */
export const RESUME_MAX_AGE_MS = 60 * 60 * 1000

const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    // Storage can be blocked (private mode, policies); resume is best effort.
    return null
  }
}

/** A random, URL-safe nonce. */
export function newResumeNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

function parsePending(raw: string | null): PendingResume | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<PendingResume>
    if (
      (value.kind === "generate" ||
        value.kind === "upload" ||
        value.kind === "project") &&
      typeof value.path === "string" &&
      typeof value.createdAt === "number" &&
      typeof value.nonce === "string" &&
      NONCE_PATTERN.test(value.nonce)
    )
      return {
        kind: value.kind,
        state: value.state,
        path: value.path,
        createdAt: value.createdAt,
        nonce: value.nonce,
        ...(typeof value.email === "string" ? { email: value.email } : {}),
      }
  } catch {
    // Corrupt entry: ignore it.
  }
  return null
}

export function readPendingResume(): PendingResume | null {
  try {
    return parsePending(storage()?.getItem(RESUME_STORAGE_KEY) ?? null)
  } catch {
    return null
  }
}

export function savePendingResume(pending: PendingResume): void {
  try {
    storage()?.setItem(RESUME_STORAGE_KEY, JSON.stringify(pending))
  } catch {
    // Quota or blocked storage: the action simply is not resumed.
  }
}

export function clearPendingResume(): void {
  try {
    storage()?.removeItem(RESUME_STORAGE_KEY)
  } catch {
    // Nothing to clear.
  }
}

/** Records the address the link for `nonce` was sent to. */
export function stampPendingResume(nonce: string, email: string): void {
  const pending = readPendingResume()
  if (!pending || pending.nonce !== nonce) return
  savePendingResume({ ...pending, email: email.trim().toLowerCase() })
}

/** Drops the entry for `nonce` (e.g. the modal closed without a link). */
export function discardPendingResume(nonce: string): void {
  if (readPendingResume()?.nonce === nonce) clearPendingResume()
}

/** `path` with `?resume=<nonce>` added, for the magic link's callbackUrl. */
export function withResumeParam(path: string, nonce: string): string {
  const url = new URL(path, "http://local")
  url.searchParams.set(RESUME_PARAM, nonce)
  return `${url.pathname}${url.search}${url.hash}`
}

/**
 * Takes the pending resume for this sign-in, or null. It matches only when
 * the URL's nonce, the viewer's email, the path and the age all fit. Any
 * entry that reaches this point with a nonce in the URL is cleared, matched
 * or not, so a resume is one-shot.
 */
export function takePendingResume(input: {
  /** The `resume` query value of the current URL. */
  nonce: string | null
  /** The signed-in viewer's email. */
  email: string
  /** The current location's pathname. */
  pathname: string
  now?: number
}): PendingResume | null {
  if (!input.nonce) return null
  const pending = readPendingResume()
  if (!pending) return null
  const now = input.now ?? Date.now()
  if (now - pending.createdAt > RESUME_MAX_AGE_MS) {
    clearPendingResume()
    return null
  }
  if (pending.nonce !== input.nonce) return null
  clearPendingResume()
  if (
    !pending.email ||
    pending.email !== input.email.trim().toLowerCase() ||
    new URL(pending.path, "http://local").pathname !== input.pathname
  )
    return null
  return pending
}
