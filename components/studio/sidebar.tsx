/* eslint-disable @next/next/no-img-element */
"use client"

import { useTransition, type ReactNode } from "react"
import {
  House,
  Images,
  Loader2,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
} from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { BRAND_NAME } from "@/lib/brand"
import { cn } from "@/lib/utils"

import { IconTile } from "./icon-tile"
import type { MyProjectsProject } from "./my-projects"
import { ProjectActions, ProjectCreateModal } from "./project-dialogs"

/**
 * StudioSidebar — the projects-first left rail: Home, All Generations, the
 * project list with hover actions, then a status row in `footer` (account and
 * credits; see `SidebarStatus`). Collapses to a 56px icon rail.
 */
export type StudioView =
  { kind: "home" } | { kind: "all" } | { kind: "project"; projectId: string }

export interface StudioSidebarProps {
  /** Product name in the header; defaults to the brand name. */
  title?: string
  logo?: ReactNode
  view: StudioView
  onViewChange: (view: StudioView) => void
  projects: MyProjectsProject[]
  onCreateProject: (name: string) => void | Promise<void>
  onRenameProject: (projectId: string, name: string) => void | Promise<void>
  onDeleteProject: (projectId: string) => void | Promise<void>
  collapsed: boolean
  onCollapsedChange: (collapsed: boolean) => void
  /** Pinned under the project list: the account and credits status row. */
  footer?: ReactNode
}

/**
 * A non-interactive status row for `footer`, matching the nav rows. Pass a
 * button through `footer` instead when the row should act.
 */
export function SidebarStatus({
  collapsed,
  icon,
  label,
}: {
  collapsed: boolean
  icon: ReactNode
  label: string
}) {
  return (
    <div
      title={collapsed ? label : undefined}
      className={cn(
        "flex h-9 items-center gap-2.5 rounded-lg px-1.5 text-sm text-muted-foreground",
        collapsed && "justify-center px-0"
      )}
    >
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 [&_svg]:size-3.5"
      >
        {icon}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 truncate font-medium",
          collapsed && "sr-only"
        )}
      >
        {label}
      </span>
    </div>
  )
}

/**
 * The account row for `footer` (decision 6.1): signed out, a "Sign in" button
 * that opens the sign-in modal; signed in, the avatar initial and email with
 * a menu holding "Sign out". It never shows credits (Phase 5 adds the
 * balance from the server, not the session).
 */
export function SidebarAccount({
  collapsed,
  account,
  onSignIn,
  onSignOut,
}: {
  collapsed: boolean
  /** The signed-in user, or null when signed out. */
  account: { email: string } | null
  onSignIn: () => void
  /** Signs out; usually a server action that redirects. */
  onSignOut: () => void | Promise<void>
}) {
  const [signingOut, startSignOut] = useTransition()
  const rowClass = cn(
    "flex h-9 w-full items-center gap-2.5 rounded-lg px-1.5 text-sm text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
    collapsed && "justify-center px-0"
  )
  if (!account) {
    return (
      <button
        type="button"
        className={rowClass}
        aria-label={collapsed ? "Sign in" : undefined}
        title={collapsed ? "Sign in" : undefined}
        onClick={onSignIn}
      >
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 [&_svg]:size-3.5"
        >
          <LogIn />
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-left font-medium",
            collapsed && "sr-only"
          )}
        >
          Sign in
        </span>
      </button>
    )
  }
  const initial = account.email.slice(0, 1).toUpperCase()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        // Expanded, the visible email is the name (axe label-content-name-mismatch).
        aria-label={collapsed ? `Account menu for ${account.email}` : undefined}
        title={collapsed ? account.email : undefined}
        className={rowClass}
      >
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-semibold text-foreground"
        >
          {initial}
        </span>
        {!collapsed ? (
          <span className="min-w-0 flex-1 truncate text-left font-medium text-foreground">
            {account.email}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={6}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="max-w-64 truncate">
            {account.email}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={signingOut}
          onClick={() => startSignOut(async () => onSignOut())}
        >
          {signingOut ? <Loader2 className="animate-spin" /> : <LogOut />}
          {signingOut ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Row({
  selected,
  collapsed,
  start,
  title,
  meta,
  action,
  onClick,
  ariaLabel,
}: {
  selected?: boolean
  collapsed: boolean
  start: ReactNode
  title: ReactNode
  meta?: ReactNode
  action?: ReactNode
  onClick?: () => void
  ariaLabel?: string
}) {
  const row = (
    <div
      className={cn(
        "group relative flex h-9 items-center gap-2.5 rounded-lg px-1.5 text-sm transition-colors",
        selected
          ? "bg-white/8 text-foreground"
          : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
        collapsed && "justify-center px-0"
      )}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-current={selected ? "page" : undefined}
        className="absolute inset-0 z-[1] rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={onClick}
      />
      <span className="pointer-events-none relative shrink-0">{start}</span>
      {!collapsed ? (
        <>
          <span className="pointer-events-none relative min-w-0 flex-1 truncate font-medium">
            {title}
          </span>
          {meta != null ? (
            <span
              className={cn(
                "pointer-events-none relative text-xs text-muted-foreground tabular-nums",
                action &&
                  "group-focus-within:hidden group-hover:hidden group-has-[[data-popup-open]]:hidden"
              )}
            >
              {meta}
            </span>
          ) : null}
          {action ? (
            <span className="relative z-[2] hidden group-focus-within:inline-flex group-hover:inline-flex has-[[data-popup-open]]:inline-flex">
              {action}
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  )
  if (!collapsed || typeof title !== "string") return row
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="block" />}>{row}</TooltipTrigger>
      <TooltipContent side="right">{title}</TooltipContent>
    </Tooltip>
  )
}

export function StudioSidebar({
  title = BRAND_NAME,
  logo,
  view,
  onViewChange,
  projects,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  collapsed,
  onCollapsedChange,
  footer,
}: StudioSidebarProps) {
  return (
    <aside
      className={cn(
        "m-2.5 flex h-[calc(100dvh-20px)] shrink-0 flex-col rounded-xl border border-sidebar-border bg-sidebar p-2 text-sidebar-foreground transition-[width] duration-200",
        collapsed ? "w-14" : "w-64"
      )}
    >
      <div
        className={cn(
          "flex items-center gap-2 px-1 pb-2",
          collapsed && "flex-col"
        )}
      >
        <span className="relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-primary text-[11px] font-bold text-primary-foreground">
          {logo ?? title.slice(0, 1).toUpperCase()}
        </span>
        {!collapsed ? (
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {title}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onClick={() => onCollapsedChange(!collapsed)}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-4" />
          ) : (
            <PanelLeftClose className="size-4" />
          )}
        </button>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <div className="flex flex-col gap-0.5">
          <Row
            collapsed={collapsed}
            selected={view.kind === "home"}
            onClick={() => onViewChange({ kind: "home" })}
            start={<IconTile as={House} gradient="blue" />}
            title="Home"
            ariaLabel="Home"
          />
          <Row
            collapsed={collapsed}
            selected={view.kind === "all"}
            onClick={() => onViewChange({ kind: "all" })}
            start={<IconTile as={Images} gradient="purple" />}
            title="All Generations"
            ariaLabel="All Generations"
          />
        </div>

        <div className="flex flex-col gap-0.5">
          <div
            className={cn(
              "flex items-center justify-between px-1.5 pb-1",
              collapsed && "justify-center px-0"
            )}
          >
            {!collapsed ? (
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Projects
              </span>
            ) : null}
            <ProjectCreateModal
              onCreate={onCreateProject}
              trigger={
                <button
                  type="button"
                  data-auth-gate="project"
                  aria-label="New project"
                  className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Plus className="size-4" />
                </button>
              }
            />
          </div>
          {projects.map((project) => (
            <Row
              key={project.id}
              collapsed={collapsed}
              selected={
                view.kind === "project" && view.projectId === project.id
              }
              onClick={() =>
                onViewChange({ kind: "project", projectId: project.id })
              }
              ariaLabel={project.name}
              start={
                <span className="flex size-6 items-center justify-center overflow-hidden rounded-md border border-white/10 bg-white/5 text-[11px] font-semibold text-muted-foreground">
                  {project.cover ? (
                    <img
                      src={project.cover}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    project.name.slice(0, 1).toUpperCase()
                  )}
                </span>
              }
              title={project.name}
              meta={project.generationCount.toLocaleString("en-US")}
              action={
                <ProjectActions
                  projectName={project.name}
                  onRename={(name) => onRenameProject(project.id, name)}
                  onDelete={() => onDeleteProject(project.id)}
                />
              }
            />
          ))}
          {projects.length === 0 && !collapsed ? (
            <p className="px-1.5 py-1 text-xs text-muted-foreground">
              No projects yet.
            </p>
          ) : null}
        </div>
      </nav>

      {footer != null ? <div className="pt-2">{footer}</div> : null}
    </aside>
  )
}
