/**
 * MongoDB collection names (build brief §6). Auth.js's adapter owns `accounts`,
 * `sessions` and `verification_tokens` (named here so db:init can index them);
 * `users` is shared with it.
 */
export const COLLECTION_NAMES = {
  users: "users",
  generations: "generations",
  projects: "projects",
  uploads: "uploads",
  creditLedger: "credit_ledger",
  billingEvents: "billing_events",
  hfWebhookEvents: "hf_webhook_events",
  presets: "presets",
  modelPricing: "model_pricing",
  rateLimits: "rate_limits",
  reports: "reports",
  // Affiliates and payouts (decision 13.30).
  affiliateCodes: "affiliate_codes",
  affiliateReferrals: "affiliate_referrals",
  affiliateEarnings: "affiliate_earnings",
  affiliateAccounts: "affiliate_accounts",
  billingPayments: "billing_payments",
  payoutMethods: "payout_methods",
  payoutRequests: "payout_requests",
  // Showcase media (decision 13.34): slot key → media made with the app.
  siteMedia: "site_media",
  // Link-in-bio pages (decision 13.64), public at /l/[slug].
  linkPages: "link_pages",
  // Admin two-factor sign-in (decision 13.37): enrollment per user, and the
  // verification state per session (keyed by the session token's hash).
  twoFactor: "two_factor",
  sessionTwoFactor: "session_two_factor",
  // Personal API keys for the MCP endpoint (decision 13.73): hashes only.
  apiKeys: "api_keys",
  // The Cast library (decision 13.75): characters, outfits, locations, products.
  castMembers: "cast_members",
  // Video Studio films (decision 13.76).
  films: "films",
  accounts: "accounts",
  sessions: "sessions",
  verificationTokens: "verification_tokens",
} as const

export type CollectionKey = keyof typeof COLLECTION_NAMES
export type CollectionName = (typeof COLLECTION_NAMES)[CollectionKey]
