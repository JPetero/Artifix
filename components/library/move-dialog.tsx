"use client"

import { useState, type FormEvent } from "react"
import { FolderMinus, FolderPlus, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

type Choice =
  { kind: "project"; id: string } | { kind: "none" } | { kind: "new" }

/**
 * "Move to project" for one or several generations: pick a project, take
 * them out of their project, or name a new one (created first, then the
 * move runs; server actions run in order).
 */
export function MoveDialog({
  open,
  onOpenChange,
  count,
  projects,
  currentProjectId,
  onMove,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  count: number
  projects: { id: string; name: string }[]
  /** The project being viewed; it is not offered as a target. */
  currentProjectId?: string
  /** Resolves when the move is done; a thrown Error's message is shown. */
  onMove: (
    target: { projectId: string | null } | { newName: string }
  ) => Promise<void>
}) {
  const targets = projects.filter((project) => project.id !== currentProjectId)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ready =
    choice !== null && (choice.kind !== "new" || name.trim().length > 0)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!choice || !ready || busy) return
    setBusy(true)
    setError(null)
    try {
      await onMove(
        choice.kind === "new"
          ? { newName: name.trim() }
          : { projectId: choice.kind === "project" ? choice.id : null }
      )
      setChoice(null)
      setName("")
      onOpenChange(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const row =
    "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
  const isChosen = (value: Choice) =>
    choice?.kind === value.kind &&
    (value.kind !== "project" ||
      (choice.kind === "project" && choice.id === value.id))

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null)
        onOpenChange(next)
      }}
    >
      <DialogContent size="sm">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>
              Move {count === 1 ? "1 generation" : `${count} generations`}
            </DialogTitle>
            <DialogDescription>
              A generation belongs to one project at a time.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <fieldset className="flex max-h-[50vh] flex-col gap-1.5 overflow-y-auto">
              <legend className="sr-only">Destination</legend>
              {targets.map((project) => {
                const value: Choice = { kind: "project", id: project.id }
                return (
                  <label
                    key={project.id}
                    className={cn(
                      row,
                      isChosen(value)
                        ? "border-white/30 bg-white/8"
                        : "border-white/8 hover:bg-white/5"
                    )}
                  >
                    <input
                      type="radio"
                      name="move-target"
                      checked={isChosen(value)}
                      onChange={() => setChoice(value)}
                      className="size-4 accent-[var(--primary)]"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {project.name}
                    </span>
                  </label>
                )
              })}
              <label
                className={cn(
                  row,
                  isChosen({ kind: "new" })
                    ? "border-white/30 bg-white/8"
                    : "border-white/8 hover:bg-white/5"
                )}
              >
                <input
                  type="radio"
                  name="move-target"
                  checked={isChosen({ kind: "new" })}
                  onChange={() => setChoice({ kind: "new" })}
                  className="size-4 accent-[var(--primary)]"
                />
                <FolderPlus
                  aria-hidden
                  className="size-4 text-muted-foreground"
                />
                New project
              </label>
              {choice?.kind === "new" ? (
                <Input
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Project name"
                  aria-label="New project name"
                  maxLength={80}
                />
              ) : null}
              {currentProjectId ? (
                <label
                  className={cn(
                    row,
                    isChosen({ kind: "none" })
                      ? "border-white/30 bg-white/8"
                      : "border-white/8 hover:bg-white/5"
                  )}
                >
                  <input
                    type="radio"
                    name="move-target"
                    checked={isChosen({ kind: "none" })}
                    onChange={() => setChoice({ kind: "none" })}
                    className="size-4 accent-[var(--primary)]"
                  />
                  <FolderMinus
                    aria-hidden
                    className="size-4 text-muted-foreground"
                  />
                  Remove from this project
                </label>
              ) : null}
            </fieldset>
            {error ? (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              Move
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
