import "server-only"

import { MongoDBAdapter } from "@auth/mongodb-adapter"
import { cookies } from "next/headers"
import NextAuth, { type NextAuthConfig } from "next-auth"
import Google from "next-auth/providers/google"
import Resend from "next-auth/providers/resend"

import {
  GOOGLE_CONSENT_COOKIE,
  MAGIC_LINK_MAX_AGE_SECONDS,
  SESSION_MAX_AGE_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
} from "@/lib/auth/constants"
import {
  authorizeVerificationRequest,
  sendVerificationRequest,
  withRouteRequest,
} from "@/lib/auth/magic-link"
import { syncAdminRole } from "@/lib/auth/admin"
import { forgetSession, gateSession } from "@/lib/auth/two-factor"
import { initializeNewUser } from "@/lib/auth/new-user"
import { mongoClientPromise } from "@/lib/db/mongo"
import { redactConnectionString } from "@/lib/db/redact"
import type { UserExtension } from "@/lib/db/schemas"
import { getEnv, isGoogleSignInConfigured, isProduction } from "@/lib/env"

/**
 * Auth.js v5 (brief §5): Resend magic links, the MongoDB adapter on the shared
 * client, and database sessions (revocable). The config is built per request
 * (`NextAuth(() => …)`), so nothing reads env or connects at import or build
 * time.
 *
 * - Production needs AUTH_SECRET, AUTH_RESEND_KEY and MONGODB_URI; boot
 *   validation enforces them (PRODUCTION_FEATURES: auth, database).
 * - Development without AUTH_RESEND_KEY uses the dev mail transport
 *   (lib/email): links are logged and saved under `.data/dev-mail/`.
 * - The session exposes `user.id` and `user.role` only. Never the credit
 *   balance: it would go stale (brief §5).
 * - The magic-link abuse checks run in `callbacks.signIn`, before Auth.js
 *   creates a verification token; `handlers.POST` makes the route request
 *   available to them (lib/auth/magic-link.ts).
 * - ADMIN_EMAILS is applied at every sign-in (decision 13.28): a listed
 *   email becomes an admin, and one removed from the list is demoted. The
 *   session callback reads the role from the database on every request.
 */

type UserRole = UserExtension["role"]

declare module "next-auth" {
  interface User {
    role?: UserRole
    twoFactorEnabled?: boolean
  }
  interface Session {
    /** "pending": signed in by link, waiting for the authenticator code (decision 13.37). */
    twoFactor?: "pending"
  }
}

function roleOf(value: unknown): UserRole {
  return value === "admin" || value === "support" ? value : "user"
}

export function authConfig(): NextAuthConfig {
  const env = getEnv()
  return {
    adapter: MongoDBAdapter(mongoClientPromise, {
      databaseName: env.MONGODB_DB,
    }),
    secret: env.AUTH_SECRET,
    // Links are pinned to AUTH_URL in sendVerificationRequest, and Auth.js
    // only redirects to same-origin URLs, so the Host header is not trusted
    // for anything that leaves the server.
    trustHost: true,
    session: {
      strategy: "database",
      maxAge: SESSION_MAX_AGE_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
    },
    providers: [
      // Magic links whenever email can be sent (dev mail in development).
      ...(env.AUTH_RESEND_KEY || !isProduction()
        ? [
            Resend({
              from: env.EMAIL_FROM,
              apiKey: env.AUTH_RESEND_KEY,
              maxAge: MAGIC_LINK_MAX_AGE_SECONDS,
              sendVerificationRequest,
            }),
          ]
        : []),
      // Google (13.48): Google verifies the address, so an account made by a
      // magic link with the same email is linked rather than refused.
      ...(isGoogleSignInConfigured()
        ? [
            Google({
              clientId: env.AUTH_GOOGLE_ID,
              clientSecret: env.AUTH_GOOGLE_SECRET,
              allowDangerousEmailAccountLinking: true,
            }),
          ]
        : []),
    ],
    pages: {
      signIn: "/login",
      verifyRequest: "/login/check-email",
      error: "/login/error",
    },
    callbacks: {
      async signIn({ account, email }) {
        // Google needs the consent our form records (signInWithGoogle).
        if (account?.provider === "google") {
          const jar = await cookies()
          if (jar.get(GOOGLE_CONSENT_COOKIE)?.value !== "1")
            return "/login?error=consent_required"
          jar.delete(GOOGLE_CONSENT_COOKIE)
          return true
        }
        if (!email?.verificationRequest) return true
        return authorizeVerificationRequest(account?.providerAccountId ?? "")
      },
      // Two-factor (decision 13.37), in the one place every helper reads
      // the session from: a session waiting for its code has no user, so
      // pages, server actions and route handlers all see it as signed out.
      async session({ session, user }) {
        const gate = await gateSession(
          {
            id: user.id,
            email: user.email,
            role: user.role ?? null,
            twoFactorEnabled: user.twoFactorEnabled ?? null,
          },
          session as typeof session & { sessionToken?: string }
        ).catch((error: unknown) => {
          console.error(
            `[auth] two-factor gate failed: ${error instanceof Error ? error.name : typeof error}`
          )
          return "pending" as const
        })
        // `user: undefined` on purpose: next-auth's server-side auth()
        // returns `{ user: <adapter user>, ...session }`, so a missing key
        // would bring the user back.
        if (gate === "pending")
          return {
            expires: session.expires,
            twoFactor: "pending",
            user: undefined,
          } as never
        return {
          expires: session.expires,
          user: { id: user.id, role: roleOf(user.role) },
        }
      },
    },
    events: {
      async signOut(message) {
        const token =
          "session" in message
            ? (message.session as { sessionToken?: string } | null)
                ?.sessionToken
            : undefined
        if (token) await forgetSession(token).catch(() => undefined)
      },
      async createUser({ user }) {
        if (user.id) await initializeNewUser(user.id)
      },
      // Idempotent: completes an account whose createUser step failed,
      // then applies ADMIN_EMAILS (promote or demote).
      async signIn({ user }) {
        if (!user.id) return
        if (user.role === undefined) await initializeNewUser(user.id)
        // A failed sync never blocks the sign-in; the next one retries.
        await syncAdminRole(user.id).catch((error: unknown) => {
          console.error(
            `[auth] admin role sync failed: ${error instanceof Error ? error.name : typeof error}`
          )
        })
      },
    },
    logger: {
      error(error) {
        // Driver messages can quote the connection string (decision 8.4).
        const uri = getEnv().MONGODB_URI
        console.error(
          `[auth][error] ${error.name}: ${redactConnectionString(error.message, uri)}`
        )
        const cause = (error as { cause?: { err?: unknown } }).cause?.err
        if (cause instanceof Error)
          console.error(
            `[auth][cause] ${cause.name}: ${redactConnectionString(cause.message, uri)}`
          )
      },
      warn(code) {
        // In development Auth.js warns that debug is off; keep other codes.
        if (code !== "debug-enabled") console.warn(`[auth][warn] ${code}`)
      },
    },
  }
}

const nextAuth = NextAuth(() => authConfig())

export const { auth, signIn, signOut } = nextAuth

/** The route handlers; POST exposes the request to `callbacks.signIn`. */
export const handlers: typeof nextAuth.handlers = {
  GET: nextAuth.handlers.GET,
  POST: (request) =>
    withRouteRequest(request.clone(), () => nextAuth.handlers.POST(request)),
}
