"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Check, Cpu, Loader2, Plug, Sparkles, X } from "lucide-react"

import { FIELD } from "@/components/admin/admin-ui"
import { useAuthGate } from "@/components/auth/auth-gate"
import { ChoiceChips } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import { checkEngine, type EngineStatus } from "@/lib/engines/comfy-browser"
import { checkGpu } from "@/lib/engines/gpu-check"
import {
  POWER_MIN_VRAM,
  powerForVram,
  type EnginePower,
} from "@/lib/engines/local-plan"
import type { EngineId } from "@/lib/engines/prefs"

const POWER_LABEL: Record<EnginePower, string> = {
  standard: "Standard (up to 11 GB)",
  high: "High (12–23 GB)",
  ultra: "Ultra (24 GB+)",
}

import type { Engine } from "./use-engine"

const ENGINES: {
  id: EngineId
  label: string
  detail: string
  icon: typeof Cpu
}[] = [
  {
    id: "higgsfield",
    label: "Artifix cloud",
    detail: "Top models, fast. Uses credits.",
    icon: Sparkles,
  },
  {
    id: "local",
    label: "Your PC",
    detail: "Free. Runs open models on your own computer.",
    icon: Cpu,
  },
]

/**
 * Where a Cast or film page generates (decision 13.81): Artifix cloud (the
 * catalog models on Higgsfield, with credits) or Your PC (free, the user's
 * own ComfyUI from the Artifix installer). For Your PC: its address, a
 * connection test and Fast/Best.
 */
export function EnginePanel({ engine }: { engine: Engine }) {
  // Customers see "Artifix cloud"; the owner sees who bills it (13.81).
  const isAdmin = useAuthGate().viewer?.role === "admin"
  const [status, setStatus] = useState<EngineStatus | null>(null)
  const [testing, setTesting] = useState(false)
  const origin = typeof window === "undefined" ? "" : window.location.origin

  const test = async () => {
    if (!engine.base) {
      setStatus({ ok: false, error: "Enter a valid address." })
      return
    }
    setTesting(true)
    setStatus(await checkEngine(engine.base))
    // The clip tools follow the fresh feature list (13.121).
    void engine.loadFeatures(true)
    setTesting(false)
  }

  // Scan the PC as soon as Your PC is on, so Auto power shows its pick (13.155).
  const local = engine.engine === "local"
  const base = engine.base
  useEffect(() => {
    if (!local || !base) return
    let live = true
    void checkEngine(base).then((next) => {
      if (live) setStatus((current) => current ?? next)
    })
    return () => {
      live = false
    }
  }, [local, base])

  const vramGb = status?.ok ? status.vramGb : null
  const detected = status?.ok ? powerForVram(vramGb) : null
  const chosen = engine.prefs.power

  return (
    <section
      aria-label="Engine"
      className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-(--panel-bg) p-4"
    >
      <div
        role="radiogroup"
        aria-label="Engine"
        className="grid gap-2 sm:grid-cols-2"
      >
        {ENGINES.map((option) => {
          const on = engine.engine === option.id
          const Icon = option.icon
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => engine.prefs.setEngine(option.id)}
              className={`flex items-start gap-3 rounded-xl border p-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                on
                  ? "border-white/60 bg-white/[0.06]"
                  : "border-white/10 hover:bg-white/[0.04]"
              }`}
            >
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span className="flex flex-col">
                <span className="text-sm font-semibold">{option.label}</span>
                <span className="text-xs text-muted-foreground">
                  {option.detail}
                </span>
                {option.id === "higgsfield" && isAdmin ? (
                  <span className="mt-1 text-xs text-amber-300">
                    Admin: runs on Higgsfield. Your own runs cost no credits,
                    but every run is billed to the Higgsfield API key.
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
      {engine.engine === "local" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[13px] text-muted-foreground">
              ComfyUI address on your PC
              <input
                className={FIELD}
                value={engine.prefs.url}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  engine.prefs.setUrl(event.target.value)
                  setStatus(null)
                }}
              />
            </label>
            <Button
              variant="outline"
              size="sm"
              onClick={test}
              disabled={testing}
            >
              {testing ? (
                <Loader2 aria-hidden className="animate-spin" />
              ) : (
                <Plug aria-hidden />
              )}
              Test connection
            </Button>
          </div>
          {status ? <EngineStatusNote status={status} /> : null}
          <ChoiceChips
            label="Speed"
            options={[
              { value: "fast", label: "Fast (modest PCs)" },
              { value: "best", label: "Best quality" },
              { value: "max", label: "Max (slow, video 576p)" },
            ]}
            value={engine.prefs.quality}
            onChange={(value) =>
              engine.prefs.setQuality(
                value === "best" || value === "max" ? value : "fast"
              )
            }
          />
          <ChoiceChips
            label="Engine power"
            options={[
              {
                value: "auto",
                label: detected
                  ? `Auto (${POWER_LABEL[detected].split(" ")[0]})`
                  : "Auto",
              },
              { value: "standard", label: POWER_LABEL.standard },
              { value: "high", label: POWER_LABEL.high },
              { value: "ultra", label: POWER_LABEL.ultra },
            ]}
            value={chosen}
            onChange={(value) =>
              engine.prefs.setPower(
                value === "standard" || value === "high" || value === "ultra"
                  ? value
                  : "auto"
              )
            }
          />
          <p className="-mt-1 text-xs leading-5 text-muted-foreground">
            {detected
              ? `Scanned: ${vramGb ?? "?"} GB of video memory, so this PC suits ${POWER_LABEL[detected].split(" ")[0]}. `
              : "Test the connection to scan this PC. "}
            More power renders video at a bigger native size (480p, 576p,
            then 720p) for the same Speed choice.
          </p>
          {chosen !== "auto" &&
          vramGb !== null &&
          vramGb < POWER_MIN_VRAM[chosen] - 0.5 ? (
            <p role="alert" className="-mt-1 text-xs text-amber-200">
              {POWER_LABEL[chosen].split(" ")[0]} is meant for{" "}
              {POWER_MIN_VRAM[chosen]} GB or more; this card has {vramGb} GB.
              Videos may run out of memory or take hours. Auto is safer.
            </p>
          ) : null}
          <ChoiceChips
            label="Video model"
            options={[
              { value: "auto", label: "Auto" },
              { value: "h3", label: "MiniMax H3 (with sound)" },
              { value: "wan", label: "Wan 2.2" },
            ]}
            value={engine.prefs.videoModel}
            onChange={(value) =>
              engine.prefs.setVideoModel(
                value === "h3" || value === "wan" ? value : "auto"
              )
            }
          />
          <p className="text-xs leading-5 text-muted-foreground">
            Install the free models with the Artifix installer, then start
            ComfyUI with{" "}
            <code className="rounded bg-white/10 px-1">
              --enable-cors-header {origin || "<this site>"}
            </code>
            . Your PC uses Z-Image for new pictures, Qwen Image Edit to keep a
            face (from the first reference), and for clips, on Auto, MiniMax H3 from words alone and Wan 2.2 from a picture. MiniMax H3 makes sound with the
            picture and can start from words alone; on an 8 GB card it streams
            from your drive and is slow. Its licence does not cover the EU, UK,
            US or South Korea. Results are
            saved to your library. No credits are used. No strong PC? Run the
            engine on a rented RunPod GPU or Google Colab:{" "}
            <Link href="/engine" className="underline">
              how to set it up
            </Link>
            .
          </p>
        </div>
      ) : null}
    </section>
  )
}

/** The connection result and, once connected, whether this PC can run it (13.85). */
function EngineStatusNote({ status }: { status: EngineStatus }) {
  if (!status.ok)
    return (
      <p role="alert" className="text-xs text-[#ff8a8a]">
        {status.error}
      </p>
    )
  const verdict = checkGpu(status)
  return (
    <div role="status" className="flex flex-col gap-1 text-xs leading-5">
      <p
        className={
          verdict.level === "block" ? "text-[#ff8a8a]" : "text-emerald-300"
        }
      >
        Connected: {status.device}
        {status.vramGb ? `, ${status.vramGb} GB` : ""}.
      </p>
      {verdict.notes.map((note) => (
        <p
          key={note}
          className={
            verdict.level === "block" ? "text-[#ff8a8a]" : "text-amber-200"
          }
        >
          {note}
        </p>
      ))}
      {status.features.length ? (
        <ul aria-label="What this engine can do" className="mt-1 flex flex-col">
          {status.features.map((feature) => (
            <li key={feature.id} className="flex gap-1.5">
              {feature.ok ? (
                <Check
                  aria-hidden
                  className="mt-0.5 size-3.5 text-emerald-300"
                />
              ) : (
                <X aria-hidden className="mt-0.5 size-3.5 text-amber-200" />
              )}
              <span>
                <span className="sr-only">
                  {feature.ok ? "Ready: " : "Not ready: "}
                </span>
                {feature.label}
                {feature.missing ? (
                  <span className="text-muted-foreground">
                    {" "}
                    · {feature.missing}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
