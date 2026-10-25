import type { Metadata } from "next"

import { AdminNav } from "@/components/admin/admin-nav"
import { requireAdminPage } from "@/lib/admin/page-guard"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/**
 * /admin (brief §9, role admin): the section links over each admin page.
 * The role is checked here and again by every page and server action;
 * everyone else gets a 404.
 */
export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  await requireAdminPage()
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 px-4 py-6 md:py-8">
      <AdminNav />
      {children}
    </div>
  )
}
