/**
 * Server actions answer with a value instead of throwing: in production, Next
 * replaces the message of any error thrown from a server action with a
 * generic digest, so "Sign in to generate." would never reach the dock.
 * Safe to import from client and server code.
 *
 * A failure may carry a stable `code` (e.g. "INSUFFICIENT_CREDITS",
 * lib/billing/errors.ts) and numeric `details`, so the UI can react without
 * parsing the message.
 */
export type ActionDetails = Readonly<Record<string, number>>

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; details?: ActionDetails }

/** An error whose message is written for the user and may cross to the browser. */
export class UserError extends Error {
  readonly code?: string
  readonly details?: ActionDetails
  constructor(
    message: string,
    options: { code?: string; details?: ActionDetails } = {}
  ) {
    super(message)
    this.name = "UserError"
    if (options.code) this.code = options.code
    if (options.details) this.details = options.details
  }
}

/** What `unwrap` throws: the action's message, plus its code and details. */
export class ActionError extends Error {
  readonly code?: string
  readonly details?: ActionDetails
  constructor(message: string, code?: string, details?: ActionDetails) {
    super(message)
    this.name = "ActionError"
    if (code) this.code = code
    if (details) this.details = details
  }
}

/** The action's data, or an ActionError carrying its user-facing message and code. */
export function unwrap<T>(result: ActionResult<T>): T {
  if (!result.ok)
    throw new ActionError(result.error, result.code, result.details)
  return result.data
}
