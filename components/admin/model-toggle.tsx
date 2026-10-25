"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { Switch } from "@/components/ui/switch"
import { setModelEnabledAction } from "@/lib/admin/actions"

/** Shows or hides one model for new submits (model_pricing.enabled). */
export function ModelToggle({
  modelId,
  label,
  enabled,
}: {
  modelId: string
  label: string
  enabled: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <Switch
        checked={enabled}
        disabled={pending}
        aria-label={`${enabled ? "Disable" : "Enable"} ${label}`}
        onCheckedChange={(next) =>
          start(async () => {
            setError(null)
            const result = await setModelEnabledAction({
              modelId,
              enabled: next,
            })
            if (!result.ok) setError(result.error)
            else router.refresh()
          })
        }
      />
      <span className="text-xs leading-4 text-muted-foreground">
        {pending ? "Saving…" : enabled ? "On" : "Off"}
      </span>
      {error ? (
        <span
          role="alert"
          className="max-w-56 text-xs leading-4 text-[#ff8a8a]"
        >
          {error}
        </span>
      ) : null}
    </span>
  )
}
