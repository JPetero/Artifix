/**
 * The site's navigation model (brief §9 "Global chrome", decisions 6.2,
 * 13.21): one list drives the desktop top nav, the mobile sheet and the
 * footer, so the three never disagree. Pure data and functions, safe to
 * import from client and server code and from tests.
 */

export type NavItemId =
  | "explore"
  | "image"
  | "video"
  | "audio"
  | "effects"
  | "studios"
  | "cast"
  | "community"
  | "pricing"

/** The surfaces whose nav item opens a features + models mega-menu. */
export type NavMenuSurface = "image" | "video"

export type NavItem = {
  id: NavItemId
  label: string
  href: string
  /**
   * Path prefixes that make the item active. "/" matches only the home page;
   * any other prefix matches itself and everything below it.
   */
  match: readonly string[]
  /** Desktop: hovering (or ArrowDown on) the item opens this mega-menu. */
  menu?: NavMenuSurface
  /** One line for the mobile sheet. */
  description: string
}

/** Top nav order: logo · Explore · Image · Video · Audio · Effects · Studios · Cast · Community · Pricing. */
export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "explore",
    label: "Explore",
    href: "/",
    match: ["/"],
    description: "Featured models, effects and community picks",
  },
  {
    id: "image",
    label: "Image",
    href: "/image",
    match: ["/image"],
    menu: "image",
    description: "Generate and edit images",
  },
  {
    id: "video",
    label: "Video",
    href: "/video",
    match: ["/video"],
    menu: "video",
    description: "Generate, edit and animate video",
  },
  {
    id: "audio",
    label: "Audio",
    href: "/audio",
    match: ["/audio"],
    description: "Sound and voice",
  },
  {
    id: "effects",
    label: "Effects",
    href: "/effects",
    match: ["/effects"],
    description: "One-click presets",
  },
  {
    id: "studios",
    label: "Studios",
    href: "/studios",
    match: ["/studios"],
    description: "Guided workflows for shots, ads, personas and remakes",
  },
  {
    // The Cast library (decision 13.78).
    id: "cast",
    label: "Cast",
    href: "/cast",
    // The Video Studio (decision 13.79) lives under the Cast item.
    match: ["/cast", "/films"],
    description: "Characters, places and products, and films made with them",
  },
  {
    id: "community",
    label: "Community",
    href: "/community",
    // `/g/[id]` is a published generation, part of Community.
    match: ["/community", "/g"],
    description: "What people are publishing",
  },
  {
    id: "pricing",
    label: "Pricing",
    href: "/pricing",
    match: ["/pricing"],
    description: "Plans and credit packs",
  },
]

/** The pathname without query, hash or trailing slash ("/" stays "/"). */
export function normalizePath(pathname: string | null | undefined): string {
  const path = (pathname ?? "").split(/[?#]/)[0]!.replace(/\/+$/, "")
  if (path === "") return "/"
  return path.startsWith("/") ? path : `/${path}`
}

/** True when `pathname` is `prefix` or below it; "/" matches only "/". */
export function matchesPath(pathname: string, prefix: string): boolean {
  const path = normalizePath(pathname)
  if (prefix === "/") return path === "/"
  return path === prefix || path.startsWith(`${prefix}/`)
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  return item.match.some((prefix) => matchesPath(pathname, prefix))
}

/** The nav item for the current page, or null (account, assets, login…). */
export function activeNavItem(
  pathname: string | null | undefined
): NavItemId | null {
  const path = normalizePath(pathname)
  return NAV_ITEMS.find((item) => isNavItemActive(item, path))?.id ?? null
}

/** Avatar menu and mobile sheet account links (decision 6.8). Sign out is an action, not a link. */
export const ACCOUNT_LINKS = [
  { id: "assets", label: "Assets", href: "/assets" },
  // Link-in-bio pages (decision 13.64).
  { id: "link-pages", label: "Link pages", href: "/link-pages" },
  { id: "account", label: "Account", href: "/account" },
  { id: "billing", label: "Billing", href: "/account/billing" },
  // Personal API keys for the MCP server (decision 13.73).
  { id: "api-keys", label: "API keys", href: "/account/api-keys" },
] as const

export type AccountLinkId = (typeof ACCOUNT_LINKS)[number]["id"]

/** Where the credit pill and the Upgrade button go. */
export const CREDITS_HREF = "/account"
export const UPGRADE_HREF = "/pricing"

/** The legal documents (decision 13.18), in footer order. */
export const LEGAL_LINKS = [
  { label: "Terms of Use", short: "Terms", href: "/legal/terms" },
  { label: "Privacy Policy", short: "Privacy", href: "/legal/privacy" },
  {
    label: "Acceptable Use Policy",
    short: "Acceptable use",
    href: "/legal/acceptable-use",
  },
] as const

export type FooterLink =
  | { kind: "link"; label: string; href: string }
  | { kind: "mail"; label: string; address: string }
  | { kind: "cookie-settings"; label: string }

export type FooterColumn = { title: string; links: readonly FooterLink[] }

/** Footer columns: our product, our company, our legal pages (no third-party links). */
export function footerColumns(supportEmail: string): FooterColumn[] {
  return [
    {
      title: "Product",
      links: NAV_ITEMS.filter((item) => item.id !== "explore").map((item) => ({
        kind: "link" as const,
        label: item.label,
        href: item.href,
      })),
    },
    {
      title: "Company",
      links: [
        { kind: "link", label: "Explore", href: "/" },
        // The public model directory (decision 13.75).
        { kind: "link", label: "All models", href: "/models" },
        { kind: "link", label: "Help & support", href: "/support" },
        // The MCP setup guide (decision 13.73).
        { kind: "link", label: "AI assistants (MCP)", href: "/developers" },
        // The free engine on a PC, RunPod or Colab (decision 13.83).
        { kind: "link", label: "Free engine", href: "/engine" },
        { kind: "mail", label: "Support", address: supportEmail },
      ],
    },
    {
      title: "Legal",
      links: [
        ...LEGAL_LINKS.map((doc) => ({
          kind: "link" as const,
          label: doc.short,
          href: doc.href,
        })),
        { kind: "cookie-settings", label: "Cookie settings" },
      ],
    },
  ]
}

/**
 * The two header densities (ui-inventory §3.1, decision 6.1): `marketing`
 * (52px; Explore, Pricing, legal) and `app` (36px at ≥768; generators,
 * Effects, Community, Assets, Account, Admin).
 */
export type HeaderVariant = "marketing" | "app"
