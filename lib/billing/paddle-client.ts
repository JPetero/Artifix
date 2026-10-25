"use client"

/**
 * Paddle.js in the browser (decision 13.39). Loaded on first checkout from
 * Paddle's CDN (Paddle says to always load it from https://cdn.paddle.com),
 * initialized once with the client-side token the server action returned,
 * then `Paddle.Checkout.open({ transactionId })` shows the overlay checkout
 * for the transaction our server created. The CSP allows the CDN, the
 * checkout frame and its API hosts (lib/security/csp.ts).
 */

export const PADDLE_JS_URL = "https://cdn.paddle.com/paddle/v2/paddle.js"

type PaddleEvent = { name?: string }

type PaddleGlobal = {
  Environment: { set(environment: "sandbox"): void }
  Initialize(options: {
    token: string
    eventCallback?: (event: PaddleEvent) => void
  }): void
  Checkout: {
    open(options: {
      transactionId: string
      settings?: {
        displayMode?: "overlay" | "inline"
        theme?: "light" | "dark"
        successUrl?: string
        showAddDiscounts?: boolean
      }
    }): void
  }
}

export type PaddleCheckoutTarget = {
  transactionId: string
  clientToken: string
  environment: "sandbox" | "production"
  successUrl: string
}

let ready: Promise<PaddleGlobal> | null = null
let closed: (() => void) | null = null

function loadScript(): Promise<PaddleGlobal> {
  return new Promise((resolve, reject) => {
    const existing = (window as { Paddle?: PaddleGlobal }).Paddle
    if (existing) return resolve(existing)
    const script = document.createElement("script")
    script.src = PADDLE_JS_URL
    script.async = true
    script.onload = () => {
      const paddle = (window as { Paddle?: PaddleGlobal }).Paddle
      if (paddle) resolve(paddle)
      else reject(new Error("Paddle.js did not load"))
    }
    script.onerror = () => reject(new Error("Paddle.js did not load"))
    document.head.appendChild(script)
  })
}

function paddleFor(target: PaddleCheckoutTarget): Promise<PaddleGlobal> {
  ready ??= loadScript().then((paddle) => {
    if (target.environment === "sandbox") paddle.Environment.set("sandbox")
    paddle.Initialize({
      token: target.clientToken,
      eventCallback: (event) => {
        if (event?.name === "checkout.closed") closed?.()
      },
    })
    return paddle
  })
  ready.catch(() => {
    ready = null
  })
  return ready
}

/** Opens the overlay checkout; `onClose` runs when the buyer closes it unpaid. */
export async function openPaddleCheckout(
  target: PaddleCheckoutTarget,
  onClose: () => void
): Promise<void> {
  const paddle = await paddleFor(target)
  closed = onClose
  paddle.Checkout.open({
    transactionId: target.transactionId,
    settings: {
      displayMode: "overlay",
      theme: "dark",
      successUrl: target.successUrl,
      // Affiliate discounts are attached by our server, never typed.
      showAddDiscounts: false,
    },
  })
}
