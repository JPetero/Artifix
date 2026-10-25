"use client"

import { useState } from "react"
import type { FormEvent } from "react"
import { Check, Folder, FolderMinus, Loader2, Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { Project } from "@/lib/studio/projects"
import { cn } from "@/lib/utils"

/**
 * Add to project (the generator's hover rail and lightbox): the user's
 * projects, "No project" to take the generation out of one, and a new
 * project by name. `onPick` moves the generation; the dialog closes when it
 * resolves and stays open with the error otherwise.
 */
export function ProjectPicker({
  open,
  onOpenChange,
  projects,
  currentProjectId,
  onCreate,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projects: readonly Project[]
  currentProjectId?: string
  onCreate: (name: string) => Project
  onPick: (projectId: string | null) => Promise<void>
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState("")

  const pick = async (projectId: string | null) => {
    setBusy(projectId ?? "none")
    setError(null)
    try {
      await onPick(projectId)
      onOpenChange(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const create = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || busy) return
    const project = onCreate(trimmed)
    setName("")
    void pick(project.id)
  }

  const row = (
    id: string | null,
    label: string,
    icon: typeof Folder,
    selected: boolean
  ) => {
    const Icon = icon
    const key = id ?? "none"
    return (
      <button
        key={key}
        type="button"
        disabled={busy !== null}
        aria-pressed={selected}
        onClick={() => void pick(id)}
        className={cn(
          "flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
          selected && "bg-white/5"
        )}
      >
        {busy === key ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : (
          <Icon aria-hidden className="size-4 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {selected ? <Check aria-hidden className="size-4" /> : null}
      </button>
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        setError(null)
        onOpenChange(next)
      }}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Add to project</DialogTitle>
          <DialogDescription>
            Keep this generation with a project. It stays in your history too.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
            {projects.map((project) =>
              row(
                project.id,
                project.name,
                Folder,
                project.id === currentProjectId
              )
            )}
            {currentProjectId
              ? row(null, "Remove from project", FolderMinus, false)
              : null}
            {projects.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                No projects yet. Name one below.
              </p>
            ) : null}
          </div>
          <form onSubmit={create} className="mt-3 flex items-center gap-2">
            <Input
              aria-label="New project name"
              placeholder="New project name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              type="submit"
              variant="outline"
              disabled={!name.trim() || busy !== null}
            >
              <Plus /> Create
            </Button>
          </form>
          {error ? (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
