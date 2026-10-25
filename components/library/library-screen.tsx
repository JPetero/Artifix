"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  FolderInput,
  Globe,
  Loader2,
  Trash2,
  X,
} from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import { COVER_IMAGES } from "@/components/effects/cover-images"
import { useIsPhone } from "@/components/effects/hooks"
import type { CardAction } from "@/components/studio/generation-card"
import type { GalleryItem } from "@/components/studio/gallery/gallery-types"
import type { MyProjectsProject } from "@/components/studio/my-projects"
import { ProjectActions } from "@/components/studio/project-dialogs"
import {
  SidebarAccount,
  StudioSidebar,
  type StudioView,
} from "@/components/studio/sidebar"
import { UserGenerations } from "@/components/studio/user-generations"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { publishGeneration, unpublishGeneration } from "@/lib/community/actions"
import {
  deleteGenerations,
  listProjectSummaries,
  moveToProject,
  publishGenerations,
} from "@/lib/library/actions"
import {
  LIBRARY_TABS,
  type LibraryRecord,
  type LibraryTab,
  type ProjectSummary,
} from "@/lib/library/types"
import { useLibraryFeed } from "@/lib/library/use-library-feed"
import { downloadMedia } from "@/lib/studio/download-media"
import { runToGalleryItems } from "@/lib/studio/gallery-items"
import { useProjects } from "@/lib/studio/projects"
import { cn } from "@/lib/utils"

import { MoveDialog } from "./move-dialog"
import { UploadsGrid } from "./uploads-grid"

export type LibraryView =
  { kind: "all" } | { kind: "project"; projectId: string; name: string }

type Notice = { tone: "info" | "error"; text: string; link?: boolean }

const PILL =
  "inline-flex h-8 shrink-0 items-center rounded-full px-3.5 text-xs leading-4 font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring"

/**
 * The user's library (brief §9 /assets and /projects/[id], decision 6.1):
 * the template's projects sidebar, tabs (All, Images, Videos, Audio,
 * Uploads), the justified feed (UserGenerations, the only feed of a user's
 * own history) and a multi-select mode with bulk Download, Move to project,
 * Publish and Delete. Every change goes through the library and community
 * server actions, which check the session and ownership themselves.
 */
export function LibraryScreen({
  view,
  initialTab = "all",
}: {
  view: LibraryView
  initialTab?: LibraryTab
}) {
  const router = useRouter()
  const gate = useAuthGate()
  const isPhone = useIsPhone()
  const projectsStore = useProjects()
  const projectId = view.kind === "project" ? view.projectId : undefined
  const [tab, setTab] = useState<LibraryTab>(
    view.kind === "project" && initialTab === "uploads" ? "all" : initialTab
  )
  const [summaries, setSummaries] = useState<ProjectSummary[]>([])
  // Phones start with the rail collapsed (it opens over the feed) until
  // the user toggles it.
  const [collapsedChoice, setCollapsed] = useState<boolean | null>(null)
  const collapsed = collapsedChoice ?? isPhone

  const refreshSummaries = useCallback(() => {
    listProjectSummaries()
      .then((result) => {
        if (result.ok) setSummaries(result.data)
      })
      // Counts are decoration; the list itself comes from the projects store.
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    void useProjects.getState().load()
    listProjectSummaries()
      .then((result) => {
        if (result.ok) setSummaries(result.data)
      })
      .catch(() => undefined)
  }, [])

  const projectName =
    view.kind === "project"
      ? (projectsStore.projects.find((p) => p.id === view.projectId)?.name ??
        view.name)
      : "All generations"

  const sidebarProjects = useMemo<MyProjectsProject[]>(() => {
    const byId = new Map(summaries.map((s) => [s.id, s]))
    return projectsStore.projects.map((project) => {
      const summary = byId.get(project.id)
      return {
        id: project.id,
        name: project.name,
        generationCount: summary?.generationCount ?? 0,
        updatedAt: project.updatedAt,
        ...(summary?.cover ? { cover: summary.cover } : {}),
      }
    })
  }, [projectsStore.projects, summaries])

  const changeTab = (next: LibraryTab) => {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === "all") url.searchParams.delete("tab")
    else url.searchParams.set("tab", next)
    window.history.replaceState(null, "", url)
  }

  const goTo = (next: StudioView) => {
    if (isPhone) setCollapsed(true)
    if (next.kind === "home") router.push("/")
    else if (next.kind === "all") router.push("/assets")
    else router.push(`/projects/${next.projectId}`)
  }

  const deleteProject = (id: string) => {
    projectsStore.remove(id)
    if (id === projectId) router.replace("/assets")
    else refreshSummaries()
  }

  const header = (action?: ReactNode) => (
    <LibraryHeader
      title={projectName}
      tab={tab}
      onTabChange={changeTab}
      withUploads={view.kind === "all"}
      projectActions={
        view.kind === "project" ? (
          <ProjectActions
            projectName={projectName}
            onRename={(name) => projectsStore.rename(view.projectId, name)}
            onDelete={() => deleteProject(view.projectId)}
          />
        ) : null
      }
      action={action}
    />
  )

  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden">
      <div
        className={cn(
          "relative z-30 h-full shrink-0 [&>aside]:m-2 [&>aside]:h-[calc(100%-16px)]",
          "max-md:w-[72px] max-md:[&>aside]:absolute max-md:[&>aside]:inset-y-0 max-md:[&>aside]:left-0 max-md:[&>aside]:shadow-2xl"
        )}
      >
        <StudioSidebar
          title="Assets"
          view={
            view.kind === "project"
              ? { kind: "project", projectId: view.projectId }
              : { kind: "all" }
          }
          onViewChange={goTo}
          projects={sidebarProjects}
          onCreateProject={(name) => {
            projectsStore.create(name)
          }}
          onRenameProject={(id, name) => projectsStore.rename(id, name)}
          onDeleteProject={deleteProject}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
          footer={
            <SidebarAccount
              collapsed={collapsed}
              account={gate.viewer}
              onSignIn={() => gate.openSignIn()}
              onSignOut={gate.signOut}
            />
          }
        />
      </div>
      {!collapsed ? (
        <button
          type="button"
          aria-label="Close sidebar"
          className="absolute inset-0 z-20 bg-black/50 md:hidden"
          onClick={() => setCollapsed(true)}
        />
      ) : null}

      <section className="flex min-w-0 flex-1 flex-col gap-3 py-3 pr-3 pl-1 md:py-4 md:pr-4 md:pl-2">
        {tab === "uploads" ? (
          <>
            {header()}
            <UploadsGrid />
          </>
        ) : (
          <GenerationsPane
            // A tab is its own server-filtered feed: a fresh mount per tab.
            key={tab}
            tab={tab}
            view={view}
            projectName={projectName}
            header={header}
            onProjectsChanged={refreshSummaries}
          />
        )}
      </section>
    </div>
  )
}

function LibraryHeader({
  title,
  tab,
  onTabChange,
  withUploads,
  projectActions,
  action,
}: {
  title: string
  tab: LibraryTab
  onTabChange: (tab: LibraryTab) => void
  withUploads: boolean
  projectActions: ReactNode
  action?: ReactNode
}) {
  const tabs = LIBRARY_TABS.filter(
    (entry) => withUploads || entry.id !== "uploads"
  )
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate font-heading text-xl leading-7 font-bold tracking-[-0.02em] md:text-2xl">
            {title}
          </h1>
          {projectActions}
        </div>
        {action}
      </div>
      <nav aria-label="Library tabs" className="-mx-1 overflow-x-auto px-1">
        <ul className="flex items-center gap-1.5">
          {tabs.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                aria-pressed={tab === entry.id}
                onClick={() => onTabChange(entry.id)}
                className={cn(
                  PILL,
                  tab === entry.id
                    ? "bg-white text-[#0b0b0b]"
                    : "bg-white/5 text-muted-foreground hover:bg-white/10 hover:text-foreground"
                )}
              >
                {entry.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}

/** One tab's generations: the feed, its tile actions and the bulk tools. */
function GenerationsPane({
  tab,
  view,
  projectName,
  header,
  onProjectsChanged,
}: {
  tab: Exclude<LibraryTab, "uploads">
  view: LibraryView
  projectName: string
  header: (action?: ReactNode) => ReactNode
  onProjectsChanged: () => void
}) {
  const router = useRouter()
  const projectsStore = useProjects()
  const projectId = view.kind === "project" ? view.projectId : undefined
  const feed = useLibraryFeed({
    ...(tab !== "all" ? { surface: tab } : {}),
    ...(projectId ? { projectId } : {}),
  })
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [moveIds, setMoveIds] = useState<string[] | null>(null)
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null)
  const [working, setWorking] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  const byRun = useMemo(
    () => new Map(feed.records.map((record) => [record.id, record])),
    [feed.records]
  )
  const items = useMemo(
    () => feed.records.flatMap(runToGalleryItems),
    [feed.records]
  )

  const exitSelection = useCallback(() => {
    setSelecting(false)
    setSelected(new Set())
  }, [])

  // Actions ------------------------------------------------------------------

  const setPublic = async (record: LibraryRecord, next: boolean) => {
    setNotice(null)
    feed.patch([record.id], { isPublic: next })
    try {
      const result = next
        ? await publishGeneration({ id: record.id })
        : await unpublishGeneration({ id: record.id })
      if (!result.ok) throw new Error(result.error)
      setNotice({
        tone: "info",
        text: next ? "Published to Community." : "Removed from Community.",
        link: next,
      })
    } catch (caught) {
      feed.patch([record.id], { isPublic: !next })
      setNotice({
        tone: "error",
        text: caught instanceof Error ? caught.message : String(caught),
      })
    }
  }

  const downloadRecords = async (records: LibraryRecord[]) => {
    const urls = records.flatMap((record) =>
      record.status === "completed" ? record.urls : []
    )
    if (urls.length === 0) {
      setNotice({
        tone: "error",
        text: "Nothing to download: select finished generations.",
      })
      return
    }
    for (const url of urls) await downloadMedia(url)
  }

  const runMove = async (
    ids: string[],
    target: { projectId: string | null } | { newName: string }
  ) => {
    // A new project is created first; server actions run in order, so the
    // move that follows finds it.
    const destination =
      "newName" in target
        ? projectsStore.create(target.newName).id
        : target.projectId
    const result = await moveToProject({ ids, projectId: destination })
    if (!result.ok) throw new Error(result.error)
    if (projectId && destination !== projectId) feed.drop(ids)
    else
      feed.patch(
        ids,
        destination ? { projectId: destination } : { projectId: undefined }
      )
    if (destination) projectsStore.touch(destination)
    onProjectsChanged()
    exitSelection()
    const name =
      destination === null
        ? null
        : (projectsStore.projects.find((p) => p.id === destination)?.name ??
          ("newName" in target ? target.newName : "the project"))
    const count =
      ids.length === 1 ? "1 generation" : `${ids.length} generations`
    setNotice({
      tone: "info",
      text: name
        ? `${count} moved to ${name}.`
        : `${count} removed from this project.`,
    })
  }

  const runDelete = async (ids: string[]) => {
    setWorking(true)
    setNotice(null)
    const removed = ids
      .map((id) => byRun.get(id))
      .filter((record): record is LibraryRecord => Boolean(record))
    feed.drop(ids)
    try {
      const result = await deleteGenerations({ ids })
      if (!result.ok) {
        feed.restore(removed)
        setNotice({ tone: "error", text: result.error })
        return
      }
      if (result.failed.length > 0) {
        feed.restore(removed.filter((r) => result.failed.includes(r.id)))
        setNotice({
          tone: "error",
          text: `${result.count} deleted. ${result.failed.length} could not be deleted: ${result.error ?? "try again."}`,
        })
      } else
        setNotice({
          tone: "info",
          text:
            result.count === 1
              ? "Generation deleted."
              : `${result.count} generations deleted.`,
        })
      onProjectsChanged()
      exitSelection()
    } catch {
      feed.restore(removed)
      setNotice({ tone: "error", text: "Could not delete. Try again." })
    } finally {
      setWorking(false)
      setDeleteIds(null)
    }
  }

  const runPublish = async (ids: string[]) => {
    setWorking(true)
    setNotice(null)
    try {
      const result = await publishGenerations({ ids })
      if (!result.ok) {
        setNotice({ tone: "error", text: result.error })
        return
      }
      feed.patch(
        ids.filter((id) => !result.failed.includes(id)),
        { isPublic: true }
      )
      setNotice(
        result.failed.length > 0
          ? {
              tone: "error",
              text: `${result.count} published. ${result.failed.length} could not be published: ${result.error ?? "try again."}`,
            }
          : {
              tone: "info",
              text: `${result.count === 1 ? "1 generation" : `${result.count} generations`} published to Community.`,
              link: true,
            }
      )
      exitSelection()
    } catch {
      setNotice({ tone: "error", text: "Could not publish. Try again." })
    } finally {
      setWorking(false)
    }
  }

  const tileActions = (item: GalleryItem): CardAction[] => {
    const record = byRun.get(item.runId)
    if (!record) return []
    const remove: CardAction = {
      id: "delete",
      label: "Delete",
      icon: Trash2,
      danger: true,
      onSelect: () => setDeleteIds([record.id]),
    }
    if (record.status !== "completed") return [remove]
    const publishAction: CardAction[] =
      record.surface === "audio"
        ? []
        : [
            record.isPublic
              ? {
                  id: "unpublish",
                  label: "Unpublish",
                  icon: EyeOff,
                  onSelect: () => void setPublic(record, false),
                }
              : {
                  id: "publish",
                  label: "Publish to Community",
                  icon: Globe,
                  onSelect: () => void setPublic(record, true),
                },
          ]
    return [
      { id: "download", label: "Download", icon: Download },
      ...publishAction,
      {
        id: "move",
        label: "Move to project",
        icon: FolderInput,
        onSelect: () => setMoveIds([record.id]),
      },
      ...(record.isPublic
        ? [
            {
              id: "view",
              label: "View on Community",
              icon: ExternalLink,
              onSelect: () => router.push(`/g/${record.id}`),
            },
          ]
        : []),
      {
        id: "copy",
        label: "Copy prompt",
        icon: Copy,
        onSelect: () => void navigator.clipboard?.writeText(record.prompt),
      },
      remove,
    ]
  }

  const selection = useMemo(
    () =>
      selecting
        ? {
            selected,
            onToggle: (item: GalleryItem) =>
              setSelected((current) => {
                const next = new Set(current)
                if (next.has(item.runId)) next.delete(item.runId)
                else next.add(item.runId)
                return next
              }),
          }
        : undefined,
    [selected, selecting]
  )

  const selectedRecords = [...selected]
    .map((id) => byRun.get(id))
    .filter((record): record is LibraryRecord => Boolean(record))
  const selectedIds = selectedRecords.map((record) => record.id)
  const finishedCount = items.filter((i) => i.status !== "generating").length
  const tabLabel = LIBRARY_TABS.find((entry) => entry.id === tab)?.label ?? ""
  const none = selectedIds.length === 0 || working

  return (
    <>
      {header(
        selecting ? (
          <Button variant="outline" onClick={exitSelection}>
            <X aria-hidden />
            Done
          </Button>
        ) : (
          <Button
            variant="outline"
            disabled={finishedCount === 0}
            onClick={() => {
              setNotice(null)
              setSelecting(true)
            }}
          >
            <CheckSquare aria-hidden />
            Select
          </Button>
        )
      )}

      {selecting ? (
        <div
          role="toolbar"
          aria-label="Selected generations"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-(--surface-bg) p-2"
        >
          <span className="px-1.5 text-sm font-medium tabular-nums">
            {selectedIds.length === 0
              ? "Select generations"
              : `${selectedIds.length} selected`}
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button
              variant="ghost"
              disabled={none}
              onClick={() => void downloadRecords(selectedRecords)}
            >
              <Download aria-hidden />
              Download
            </Button>
            <Button
              variant="ghost"
              disabled={none}
              onClick={() => setMoveIds(selectedIds)}
            >
              <FolderInput aria-hidden />
              Move
            </Button>
            <Button
              variant="ghost"
              disabled={none}
              onClick={() => void runPublish(selectedIds)}
            >
              {working ? <Loader2 className="animate-spin" /> : <Globe />}
              Publish
            </Button>
            <Button
              variant="destructive"
              disabled={none}
              onClick={() => setDeleteIds(selectedIds)}
            >
              <Trash2 aria-hidden />
              Delete
            </Button>
          </span>
        </div>
      ) : null}

      {notice ? (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start justify-between gap-3 rounded-lg px-3 py-2 text-sm",
            notice.tone === "error"
              ? "bg-destructive/10 text-destructive"
              : "bg-white/5 text-foreground"
          )}
        >
          <span>
            {notice.text}
            {notice.link ? (
              <>
                {" "}
                <Link
                  href="/community"
                  className="underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  Open Community
                </Link>
              </>
            ) : null}
          </span>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setNotice(null)}
            className="shrink-0 rounded-md p-0.5 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}
      {feed.error ? (
        <p role="alert" className="text-sm text-destructive">
          {feed.error}
        </p>
      ) : null}

      {!feed.loaded ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />
          Loading your generations
        </div>
      ) : (
        <UserGenerations
          items={items}
          title={null}
          hasMore={feed.hasMore}
          loadingMore={feed.loadingMore}
          onLoadMore={feed.loadMore}
          tileActions={tileActions}
          selection={selection}
          emptyState={{
            images: COVER_IMAGES,
            title:
              view.kind === "project"
                ? tab === "all"
                  ? `Nothing in ${projectName} yet`
                  : `No ${tabLabel.toLowerCase()} in ${projectName}`
                : tab === "all"
                  ? "No generations yet"
                  : `No ${tabLabel.toLowerCase()} yet`,
            description:
              view.kind === "project"
                ? "Select generations in All generations and move them here."
                : "Generate an image or a video and it lands here.",
          }}
        />
      )}

      <MoveDialog
        open={moveIds !== null}
        onOpenChange={(open) => {
          if (!open) setMoveIds(null)
        }}
        count={moveIds?.length ?? 0}
        projects={projectsStore.projects}
        currentProjectId={projectId}
        onMove={(target) => runMove(moveIds ?? [], target)}
      />

      <Dialog
        open={deleteIds !== null}
        onOpenChange={(open) => {
          if (!open && !working) setDeleteIds(null)
        }}
      >
        <DialogContent size="xs">
          <DialogHeader>
            <DialogTitle>
              {deleteIds?.length === 1
                ? "Delete this generation?"
                : `Delete ${deleteIds?.length ?? 0} generations?`}
            </DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm leading-6 text-muted-foreground">
              The results are removed from your library and from Community. This
              can&apos;t be undone.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={working}
              onClick={() => setDeleteIds(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={working}
              onClick={() => void runDelete(deleteIds ?? [])}
            >
              {working ? <Loader2 className="animate-spin" /> : null}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
