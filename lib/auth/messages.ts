/**
 * What a signed-out user is told when an action needs an account. Safe to
 * import from client code; Phase 2 opens the sign-in modal on these.
 */
export const SIGN_IN_REQUIRED = {
  generate: "Sign in to generate.",
  upload: "Sign in to upload references.",
  projects: "Sign in to manage projects.",
} as const

export type SignInRequiredMessage =
  (typeof SIGN_IN_REQUIRED)[keyof typeof SIGN_IN_REQUIRED]
