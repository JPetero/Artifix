"use client"

import { useEffect, useState } from "react"

/**
 * The "How to use" helper on each local tool (owner request, 2026-10-26):
 * steps in order, the settings that give the best results on this kind of
 * PC, quality tips and example prompts to copy. Collapsible; open until the
 * viewer closes it once (remembered in this browser).
 */

export type GuideContent = {
  id: string
  title: string
  intro: string
  steps: { title: string; body: string }[]
  tips: string[]
  examples?: { label: string; text: string }[]
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="shrink-0 rounded-md border border-white/15 px-2 py-0.5 text-xs hover:bg-white/10"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => undefined)
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  )
}

function storedOpen(id: string): boolean {
  try {
    return window.localStorage.getItem(`guide:${id}`) !== "closed"
  } catch {
    return true
  }
}

export function ToolGuide({ guide }: { guide: GuideContent }) {
  const [open, setOpen] = useState(true)
  useEffect(() => {
    // Reading the remembered choice after mount keeps hydration stable.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!storedOpen(guide.id)) setOpen(false)
  }, [guide.id])
  return (
    <section
      aria-label={guide.title}
      className="rounded-2xl border border-[#1dacd6]/30 bg-[#1dacd6]/[0.06] p-4"
    >
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 text-left"
        onClick={() => {
          const next = !open
          setOpen(next)
          try {
            window.localStorage.setItem(
              `guide:${guide.id}`,
              next ? "open" : "closed"
            )
          } catch {
            // per-viewer convenience only
          }
        }}
      >
        <span className="text-base font-semibold">{guide.title}</span>
        <span className="text-sm text-muted-foreground">
          {open ? "Hide" : "Show"}
        </span>
      </button>
      {open ? (
        <div className="mt-3 flex flex-col gap-4 text-sm">
          <p className="text-muted-foreground">{guide.intro}</p>
          <ol className="flex flex-col gap-2">
            {guide.steps.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#1dacd6] text-xs font-bold text-[#06121f]">
                  {index + 1}
                </span>
                <span>
                  <strong>{step.title}.</strong> {step.body}
                </span>
              </li>
            ))}
          </ol>
          <div>
            <p className="font-semibold">For the best results</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              {guide.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>
          {guide.examples?.length ? (
            <div>
              <p className="font-semibold">Examples to copy</p>
              <ul className="mt-1 flex flex-col gap-2">
                {guide.examples.map((example) => (
                  <li
                    key={example.label}
                    className="flex items-start justify-between gap-3 rounded-lg bg-black/20 p-2"
                  >
                    <span>
                      <span className="text-xs text-muted-foreground">
                        {example.label}
                      </span>
                      <br />
                      {example.text}
                    </span>
                    <CopyButton text={example.text} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
