"use client"

import { useState } from "react"
import { LayoutTemplate, ScrollText } from "lucide-react"

import { ChoiceSelect } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import type { CastMember } from "@/lib/cast/model"
import { MAX_CLIPS, type Film } from "@/lib/films/model"
import {
  applyTemplate,
  FILM_TEMPLATES,
  filmFromScript,
  MAX_SCRIPT_CHARS,
  scriptScenes,
  getTemplate,
  type TemplatePicks,
} from "@/lib/films/templates"

const NONE = "none"

/**
 * Start a film from a template (decision 13.96): shown while the film has
 * no clips. Pick a structure and, where it asks, a character, product and
 * place from the Cast; one click fills the clips, captions, style and music
 * brief (undo removes it again).
 */
export function TemplatePicker({
  cast,
  edit,
}: {
  cast: readonly CastMember[]
  edit: (change: (current: Film) => Film) => void
}) {
  const [templateId, setTemplateId] = useState(FILM_TEMPLATES[0]!.id)
  const [ids, setIds] = useState({
    character: NONE,
    product: NONE,
    place: NONE,
  })
  const template = getTemplate(templateId)!
  const options = (kind: CastMember["kind"]) => [
    { value: NONE, label: "None" },
    ...cast
      .filter((member) => member.kind === kind)
      .map((member) => ({ value: member.id, label: member.name })),
  ]
  const pick = (id: string): TemplatePicks["character"] => {
    const member = cast.find((m) => m.id === id)
    return member ? { id: member.id, name: member.name } : null
  }

  const picks = (): TemplatePicks => ({
    character: pick(ids.character),
    product: pick(ids.product),
    place: pick(ids.place),
  })
  const use = () => {
    const filled = applyTemplate(template, picks(), () => crypto.randomUUID())
    edit((current) => ({ ...current, ...filled }))
  }

  // Script to film (decision 13.100).
  const [script, setScript] = useState("")
  const scenes = scriptScenes(script)
  const fromScript = () => {
    const filled = filmFromScript(
      script,
      picks(),
      () => crypto.randomUUID(),
      MAX_CLIPS
    )
    edit((current) => ({ ...current, ...filled }))
  }

  return (
    <section
      aria-label="Start from a template"
      className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-(--panel-bg) p-4"
    >
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <LayoutTemplate aria-hidden className="size-4" />
        Start from a template
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {FILM_TEMPLATES.map((option) => {
          const on = option.id === templateId
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={on}
              onClick={() => setTemplateId(option.id)}
              className={`flex flex-col rounded-xl border p-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                on
                  ? "border-white/60 bg-white/[0.06]"
                  : "border-white/10 hover:bg-white/[0.04]"
              }`}
            >
              <span className="text-sm font-semibold">{option.name}</span>
              <span className="text-xs text-muted-foreground">
                {option.description} {option.clips.length} clips ·{" "}
                {option.aspect}
              </span>
            </button>
          )
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {template.needs.character ? (
          <ChoiceSelect
            label="Character"
            options={options("character")}
            value={ids.character}
            onChange={(character) => setIds((c) => ({ ...c, character }))}
          />
        ) : null}
        {template.needs.product ? (
          <ChoiceSelect
            label="Product"
            options={options("product")}
            value={ids.product}
            onChange={(product) => setIds((c) => ({ ...c, product }))}
          />
        ) : null}
        {template.needs.place ? (
          <ChoiceSelect
            label="Place"
            options={options("location")}
            value={ids.place}
            onChange={(place) => setIds((c) => ({ ...c, place }))}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={use}>
          <LayoutTemplate aria-hidden />
          Use this template
        </Button>
        <span className="text-xs text-muted-foreground">
          Fills the clips, captions, style and music brief. Then press Make the
          whole film.
        </span>
      </div>
      <div className="flex flex-col gap-2 border-t border-white/8 pt-3">
        <span className="text-sm font-semibold">Or from a script</span>
        <textarea
          aria-label="Script"
          value={script}
          maxLength={MAX_SCRIPT_CHARS}
          rows={5}
          placeholder={
            "Paste your script. A blank line starts a new scene.\n\nThe city never sleeps.\n\nBut tonight, Maya does something new."
          }
          onChange={(event) => setScript(event.target.value)}
          className="rounded-md border border-white/10 bg-white/[0.03] p-2 text-sm"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            onClick={fromScript}
            disabled={!scenes.length}
          >
            <ScrollText aria-hidden />
            Make {scenes.length || ""} {scenes.length === 1 ? "clip" : "clips"}{" "}
            from the script
          </Button>
          <span className="text-xs text-muted-foreground">
            Each scene becomes a clip with its line as the narration. Voice
            them, then use Captions from narration.
            {scenes.length > MAX_CLIPS
              ? ` Only the first ${MAX_CLIPS} scenes fit one film.`
              : ""}
          </span>
        </div>
      </div>
    </section>
  )
}
