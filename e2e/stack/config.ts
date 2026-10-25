/**
 * The local E2E stack (decision 13.35): fixed ports, a throwaway database
 * and test-only secrets. Nothing here is a real credential: the mock
 * Higgsfield API and the mock providers accept these values only, and they
 * bind loopback only.
 */

const APP_PORT = 3310
const HF_PORT = 4110
const PROVIDERS_PORT = 4120

export const E2E = {
  appPort: APP_PORT,
  appUrl: `http://localhost:${APP_PORT}`,
  hfPort: HF_PORT,
  providersPort: PROVIDERS_PORT,
  mongoUri:
    process.env.E2E_MONGODB_URI ??
    "mongodb://127.0.0.1:27017/?replicaSet=artifix-dev&directConnection=true",
  mongoPort: 27017,
  db: process.env.E2E_MONGODB_DB ?? "artifix-e2e",
  distDir: ".next-e2e",
  signupBonus: 50,
  adminEmail: "e2e-admin@artifix.test",
  /** One admin per scenario: each enrolls its own authenticator (decision 13.37). */
  adminEmails: [1, 2, 3, 4, 5, 6].map((n) => `e2e-admin${n}@artifix.test`),
  supportEmail: "e2e-support@artifix.test",
  ownerEmail: "e2e-owner@artifix.test",
  // Fake numbers (the 555 range); the dev SMS mock only writes files.
  recoveryPhones: "+15550001111,+15550002222",
  cronSecret: "e2e-cron-secret-0123456789abcdef0123456789",
  webhookSecret: "e2e-webhook-token-secret-0123456789abcdef",
  // The fixed secret the mock Higgsfield signs webhooks with (README).
  hfSigningSecret: "whsec_WeDloINqgnSvoaDwuWWH+3ZErC/5kRi4fjn/NptjLnM=",
  paddleWebhookSecret: "pdl_ntfset_01e2epaddle_0123456789abcdef",
  // The small pack's Paddle price id on the local stack (no real price).
  paddlePackSmall: "pri_01e2esmallpack000000000000",
  authSecret: "e2e-auth-secret-0123456789abcdef0123456789abcdef",
} as const

/** The app's environment under `next dev` (process env beats .env.local). */
export function appEnv(): Record<string, string> {
  const hf = `http://127.0.0.1:${HF_PORT}`
  const providers = `http://127.0.0.1:${PROVIDERS_PORT}`
  return {
    NEXT_DIST_DIR: E2E.distDir,
    NEXT_TELEMETRY_DISABLED: "1",
    APP_URL: E2E.appUrl,
    AUTH_URL: E2E.appUrl,
    AUTH_SECRET: E2E.authSecret,
    // Empty: the dev mail transport writes links to .data/dev-mail.
    AUTH_RESEND_KEY: "",
    SIGNUP_BONUS_CREDITS: String(E2E.signupBonus),
    ADMIN_EMAILS: [E2E.adminEmail, ...E2E.adminEmails].join(","),
    SUPPORT_EMAILS: E2E.supportEmail,
    OWNER_RECOVERY_EMAIL: E2E.ownerEmail,
    ADMIN_RECOVERY_PHONES: E2E.recoveryPhones,
    TWILIO_ACCOUNT_SID: "",
    TWILIO_AUTH_TOKEN: "",
    TWILIO_VERIFY_SERVICE_SID: "",
    TWILIO_MESSAGING_SERVICE_SID: "",
    SUPPORT_EMAIL: "",
    // The mature permission is off by default; the E2E mature case needs it on.
    MATURE_CONTENT_ENABLED: "1",
    MONGODB_URI: E2E.mongoUri,
    MONGODB_DB: E2E.db,
    HF_API_BASE_URL: hf,
    HF_CREDENTIALS: "mock_id:mock_secret",
    HF_WEBHOOK_SECRET: E2E.webhookSecret,
    HF_WEBHOOK_BASE_URL: E2E.appUrl,
    HF_WEBHOOK_SIGNING_SECRET: E2E.hfSigningSecret,
    HF_MAX_CONCURRENCY: "4",
    GOOGLE_API_BASE_URL: providers,
    GOOGLE_API_KEY: "mock-google-key",
    OPENAI_API_BASE_URL: `${providers}/v1`,
    OPENAI_API_KEY: "mock-openai-key",
    ELEVENLABS_API_BASE_URL: providers,
    ELEVENLABS_API_KEY: "mock-elevenlabs-key",
    BYTEPLUS_API_BASE_URL: `${providers}/api/v3`,
    BYTEPLUS_API_KEY: "mock-byteplus-key",
    // Billing stays "not configured" (no API key or client token); the
    // notification secret and the small pack's price id let the suite
    // deliver signed test events.
    PADDLE_ENV: "sandbox",
    PADDLE_API_KEY: "",
    NEXT_PUBLIC_PADDLE_CLIENT_TOKEN: "",
    PADDLE_WEBHOOK_SECRET: E2E.paddleWebhookSecret,
    PADDLE_PRICE_TOPUP_SMALL: E2E.paddlePackSmall,
    CRON_SECRET: E2E.cronSecret,
    // Media in .data/media, served by /media (no R2 in the local stack).
    R2_ACCOUNT_ID: "",
    R2_ACCESS_KEY_ID: "",
    R2_SECRET_ACCESS_KEY: "",
    R2_BUCKET: "",
    R2_PUBLIC_BASE_URL: "",
  }
}

/** True when the suite targets a deployment (E2E_BASE_URL). */
export const isRemote = (): boolean => Boolean(process.env.E2E_BASE_URL)
