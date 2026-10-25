import type { ReactNode } from "react"
import Link from "next/link"

import { BRAND_NAME } from "@/lib/brand"

import { AuthShowcase } from "./auth-showcase"

/**
 * Full-page frame for /login, /login/check-email and /login/error
 * (ui-inventory §4.8 full pages): the story panel on the left at xl, the
 * 383 px form column centred on the right. No global chrome.
 */
export function AuthPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh bg-background p-3">
      <AuthShowcase className="sticky top-3 hidden h-[calc(100svh-24px)] w-1/2 max-w-[708px] shrink-0 rounded-2xl xl:block" />
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="p-1">
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-lg px-2 text-sm font-semibold text-q-text-secondary hover:bg-white/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {BRAND_NAME}
          </Link>
        </div>
        <div className="m-auto flex w-full max-w-[383px] flex-col px-1 py-10">
          {children}
        </div>
      </main>
    </div>
  )
}
