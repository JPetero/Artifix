import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { FOCUS } from "@/components/admin/admin-ui"
import { ApiKeysManager } from "@/components/api-keys/api-keys-manager"
import { listOwnedApiKeys } from "@/lib/api-keys/read"
import { getViewer, settleWithin } from "@/lib/site/server"

export const metadata: Metadata = { title: "API keys" }

/**
 * /account/api-keys (decision 13.73): personal API keys for using Artifix
 * from AI assistants over MCP. Signed-in only (proxy.ts redirects /account;
 * this page checks the session itself, and the actions check it again).
 */
export default async function ApiKeysPage() {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Faccount%2Fapi-keys")
  const keys = await settleWithin(
    listOwnedApiKeys(viewer.id),
    5_000,
    [],
    "api keys read"
  )

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 py-6 md:py-10">
      <header className="flex flex-col gap-1">
        <Link
          href="/account"
          className={`text-[13px] text-muted-foreground hover:text-foreground ${FOCUS}`}
        >
          ← Account
        </Link>
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
          API keys
        </h1>
        <p className="text-sm leading-5 text-muted-foreground">
          Keys let AI assistants such as Claude Code, Claude Desktop and Cursor
          generate with your account. Generations they start cost credits
          exactly like the website, so give each assistant its own key and, if
          you like, a monthly cap.{" "}
          <Link
            href="/developers"
            className={`text-primary underline-offset-4 hover:underline ${FOCUS}`}
          >
            How to connect an assistant
          </Link>
        </p>
      </header>
      <ApiKeysManager initial={keys} />
    </div>
  )
}
