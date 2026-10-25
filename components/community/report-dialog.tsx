"use client"

import { useState, type FormEvent } from "react"
import { CheckCircle2, Flag, Loader2 } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { reportGeneration } from "@/lib/community/actions"
import { COMMUNITY_MESSAGES, REPORT_REASON_LABELS } from "@/lib/community/rules"
import { REPORT_REASONS, type ReportReason } from "@/lib/db/schemas"
import { cn } from "@/lib/utils"

const NOTE_MAX = 500

/**
 * Report (brief §9, §10): signed-in only. Signed out, the button opens the
 * sign-in modal instead. The report lands in `reports` for the admin
 * moderation queue; reporting again replaces the earlier reason.
 */
export function ReportButton({ generationId }: { generationId: string }) {
  const gate = useAuthGate()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const start = () => {
    if (!gate.signedIn) {
      gate.openSignIn(COMMUNITY_MESSAGES.signInReport)
      return
    }
    setSent(false)
    setError(null)
    setOpen(true)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!reason || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await reportGeneration({
        id: generationId,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      if (result.ok) {
        setSent(true)
        setNote("")
        setReason(null)
      } else setError(result.error)
    } catch {
      setError("The report could not be sent. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              size="icon-lg"
              aria-label="Report"
              onClick={start}
            />
          }
        >
          <Flag />
        </TooltipTrigger>
        <TooltipContent>Report</TooltipContent>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          {sent ? (
            <>
              <DialogHeader>
                <DialogTitle>Thanks for the report</DialogTitle>
              </DialogHeader>
              <DialogBody>
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    aria-hidden
                    className="mt-0.5 size-5 shrink-0 text-primary"
                  />
                  <p className="text-sm leading-6 text-muted-foreground">
                    Our moderators will review this generation. If it breaks the
                    Acceptable Use Policy, it comes down.
                  </p>
                </div>
              </DialogBody>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={submit} className="contents">
              <DialogHeader>
                <DialogTitle>Report this generation</DialogTitle>
                <DialogDescription>
                  Tell us what is wrong. Reports are private.
                </DialogDescription>
              </DialogHeader>
              <DialogBody>
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="sr-only">Reason</legend>
                  {REPORT_REASONS.map((value) => (
                    <label
                      key={value}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        reason === value
                          ? "border-white/30 bg-white/8"
                          : "border-white/8 hover:bg-white/5"
                      )}
                    >
                      <input
                        type="radio"
                        name="report-reason"
                        value={value}
                        checked={reason === value}
                        onChange={() => setReason(value)}
                        className="size-4 accent-[var(--primary)]"
                      />
                      {REPORT_REASON_LABELS[value]}
                    </label>
                  ))}
                </fieldset>
                <label className="mt-4 flex flex-col gap-1.5 text-sm">
                  <span className="font-medium">Details (optional)</span>
                  <textarea
                    value={note}
                    onChange={(event) =>
                      setNote(event.target.value.slice(0, NOTE_MAX))
                    }
                    rows={3}
                    maxLength={NOTE_MAX}
                    placeholder="Anything that helps us review it"
                    className="min-h-20 resize-y rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm leading-5 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <span className="self-end text-xs text-muted-foreground tabular-nums">
                    {note.length}/{NOTE_MAX}
                  </span>
                </label>
                {error ? (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {error}
                  </p>
                ) : null}
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={!reason || busy}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  Send report
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
