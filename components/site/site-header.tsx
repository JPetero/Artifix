import { MODELS } from "@/generation/catalog"
import { visibleModels } from "@/lib/providers/config"
import type { HeaderVariant } from "@/lib/site/nav"
import { buildNavMenus, type NavMenus } from "@/lib/site/nav-menus"
import { getHeaderAccount } from "@/lib/site/server"

import { SiteHeaderBar } from "./site-header-bar"

/**
 * Mega-menu data from the catalog, built once per server process on first
 * use: models of a direct provider without its API key stay out (decision
 * 13.33), and the env is read at runtime, never at build.
 */
let navMenus: NavMenus | undefined
function menus(): NavMenus {
  navMenus ??= buildNavMenus(visibleModels(MODELS))
  return navMenus
}

/**
 * Server half of the global header: reads the viewer and the credit total
 * for this request (never from the session, brief §5) and passes plain
 * data to the client bar. A database that is down renders it signed out or
 * without the credit pill, never an error.
 */
export async function SiteHeader({ variant }: { variant: HeaderVariant }) {
  const account = await getHeaderAccount()
  return <SiteHeaderBar variant={variant} account={account} menus={menus()} />
}
