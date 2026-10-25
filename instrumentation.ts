/**
 * Next.js boot hook, on the Node.js runtime only: validate server env once,
 * then (development only) start the in-process reconciler that stands in for
 * Vercel Cron and, without a tunnel, for webhooks (lib/generations/dev-poller.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateEnvAtBoot } = await import("./lib/env")
    validateEnvAtBoot()
    if (process.env.NODE_ENV === "development") {
      const { startDevPoller } = await import("./lib/generations/dev-poller")
      startDevPoller()
    }
  }
}
