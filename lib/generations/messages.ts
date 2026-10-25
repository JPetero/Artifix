/**
 * What the studio tells the user about a generation. Plain language; nothing
 * about keys, balances or our infrastructure (decision 3.12).
 */
export const GENERATION_MESSAGES = {
  unavailable: "Generation is unavailable right now. Try again later.",
  invalid: "Invalid generation request. Reload and try again.",
  notFound: "Generation not found.",
  started: "This generation has already started and can't be canceled.",
  finished: "This generation has already finished.",
  sending:
    "This generation is still being sent, so it can't be canceled yet. Try again in a moment.",
  cancelFailed: "Could not cancel the generation. Try again.",
  notOwned:
    "A reference is no longer in your library. Remove it and add it again.",
  references: "Could not prepare your references. Try again.",
  tooFast:
    "You're starting generations too quickly. Wait a minute and try again.",
  tooMany: (limit: number, surface: string) =>
    `You already have ${limit} ${surface} generation${limit === 1 ? "" : "s"} running. Wait for one to finish.`,
  busy: "The generation service is busy right now. Try again in a moment.",
  insufficient: "You don't have enough credits for this generation.",
  accountMissing: "Your account isn't ready yet. Sign out and sign in again.",
  untracked:
    "Your generation was sent and will appear in your history shortly.",
  // Terminal tile messages. " Credits refunded." is appended when credits were charged.
  blocked: "Blocked by content filter.",
  canceled: "Canceled",
  failed: "The generation failed.",
  noMedia: "The generation did not produce media.",
  lost: "The generation service lost this request.",
  timedOut: "The generation took too long and was stopped.",
  refunded: "Credits refunded.",
} as const

/** A terminal message, with the refund note when credits were charged. */
export function withRefundNote(message: string, cost: number): string {
  const base = message.trim().slice(0, 400)
  if (cost <= 0) return base
  const sentence = /[.!?]$/.test(base) ? base : `${base}.`
  return `${sentence} ${GENERATION_MESSAGES.refunded}`
}
