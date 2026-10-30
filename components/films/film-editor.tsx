"use client"

import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowDown,
  Copy,
  ArrowUp,
  Clapperboard,
  Film as FilmIcon,
  ImageIcon,
  Plus,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react"

import { PRIMARY } from "@/components/admin/admin-ui"
import type { CardAction } from "@/components/studio/generation-card"
import { SingleAssetField } from "@/components/studios/asset-field"
import {
  ChoiceChips,
  ChoiceSelect,
  LookupChoice,
  Stepper,
  TextBlock,
  TextLine,
  ToggleRow,
} from "@/components/studios/controls"
import {
  EngineGenerate,
  EngineRunsOn,
  LocalResults,
} from "@/components/engines/engine-generate"
import { ClipFinishButtons } from "@/components/engines/clip-finish-buttons"
import { EnginePanel } from "@/components/engines/engine-panel"
import { useEngine, type Engine } from "@/components/engines/use-engine"
import { finishedDuration } from "@/lib/engines/clip-finish"
import { StudioFrame } from "@/components/studios/studio-frame"
import { useStudioRunner } from "@/components/studios/use-studio-runner"
import { Button } from "@/components/ui/button"
import type { CastMember } from "@/lib/cast/model"
import { deleteFilm, duplicateFilm, updateFilm } from "@/lib/films/actions"
import {
  CLIP_PROMPT_MAX,
  clipPlane,
  emptyClip,
  FILM_ASPECTS,
  FILM_MODELS,
  filmSeconds,
  flowStepsLeft,
  musicPlane,
  MUSIC_PROMPT_MAX,
  NARRATION_MAX,
  narrationPlane,
  framePlane,
  insertBridge,
  MAX_CLIP_PRODUCTS,
  MAX_CLIPS,
  MAX_DURATION,
  MIN_DURATION,
  nextFlowStep,
  TITLE_MAX,
  type Film,
  type FilmClip,
} from "@/lib/films/model"
import { CAST_IMAGE_MODEL, CAST_VIDEO_MODEL } from "@/lib/cast/model"
import { getStyle, STYLE_PACKS } from "@/lib/cast/styles"
import { finish, type StudioAsset, type StudioBuild } from "@/lib/studios/plane"
import { runToLibraryItems } from "@/lib/studio/gallery-items"
import type { RunRecord } from "@/lib/studio/history"

import { FilmExport } from "./film-export"
import { TemplatePicker } from "./template-picker"
import { TimelineEditor } from "./timeline-editor"
import { VoiceRecorder } from "./voice-recorder"
import { STILL_MOTIONS, type StillMotion } from "@/lib/films/timeline"

const NONE = "none"

function asset(
  url: string | null,
  kind: "image" | "video"
): StudioAsset | null {
  return url ? { id: url, url, kind } : null
}

function build(
  result: ReturnType<typeof framePlane>,
  label: string
): StudioBuild {
  if ("error" in result) return { runs: [], error: result.error }
  return finish([{ label, plane: result }])
}

function formatSeconds(total: number): string {
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return minutes ? `${minutes} min ${seconds} s` : `${seconds} s`
}

/**
 * The Video Studio (decision 13.79): a film's clips in order. Each clip
 * makes a frame from the user's Cast (optionally continuing from the
 * previous clip's frame), then animates it. A finished result is set on
 * the selected clip from its card, or picked in the clip's own fields; the
 * player joins the finished clips. Save stores the film.
 */
export function FilmEditor({
  film: saved,
  cast,
  sources = [],
}: {
  film: Film
  cast: readonly CastMember[]
  /** The user's other films, offered as templates while this one is empty. */
  sources?: readonly Film[]
}) {
  const router = useRouter()
  const runner = useStudioRunner(FILM_MODELS)
  const engine = useEngine(runner)
  const [film, setFilm] = useState<Film>(saved)
  const [dirty, setDirty] = useState(false)
  const [selected, setSelected] = useState<string | null>(
    saved.clips[0]?.id ?? null
  )
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(
    null
  )
  const [pending, start] = useTransition()

  const characters = cast.filter((member) => member.kind === "character")
  const locations = cast.filter((member) => member.kind === "location")
  const products = cast.filter((member) => member.kind === "product")

  // Undo and redo (decision 13.93): every edit keeps the film before it.
  const [history, setHistory] = useState<{ past: Film[]; future: Film[] }>({
    past: [],
    future: [],
  })
  const edit = (change: (current: Film) => Film) => {
    setHistory((h) => ({ past: [...h.past.slice(-49), film], future: [] }))
    setFilm(change)
    setDirty(true)
    setStatus(null)
  }
  const undo = () => {
    const previous = history.past.at(-1)
    if (!previous) return
    setHistory((h) => ({
      past: h.past.slice(0, -1),
      future: [film, ...h.future],
    }))
    setFilm(previous)
    setDirty(true)
  }
  const redo = () => {
    const next = history.future[0]
    if (!next) return
    setHistory((h) => ({ past: [...h.past, film], future: h.future.slice(1) }))
    setFilm(next)
    setDirty(true)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable]")) return
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z")
        return
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })
  const editClip = (id: string, change: (clip: FilmClip) => FilmClip) =>
    edit((current) => ({
      ...current,
      clips: current.clips.map((clip) =>
        clip.id === id ? change(clip) : clip
      ),
    }))

  const results = useMemo(
    () => runner.results.flatMap(runToLibraryItems),
    [runner.results]
  )
  const selectedIndex = film.clips.findIndex((clip) => clip.id === selected)

  const actionsFor = (kind: "image" | "video", url: string): CardAction[] => {
    if (selectedIndex < 0) return []
    const number = selectedIndex + 1
    return kind === "image"
      ? [
          {
            id: "frame",
            label: `Use as clip ${number}'s frame`,
            icon: ImageIcon,
            onSelect: () =>
              editClip(selected!, (clip) => ({ ...clip, frameUrl: url })),
          },
        ]
      : kind === "video"
        ? [
            {
              id: "video",
              label: `Use as clip ${number}'s video`,
              icon: FilmIcon,
              onSelect: () =>
                editClip(selected!, (clip) => ({ ...clip, videoUrl: url })),
            },
          ]
        : []
  }

  const addClip = () => {
    const previous = film.clips.at(-1)
    const clip = emptyClip(crypto.randomUUID(), previous)
    edit((current) => ({ ...current, clips: [...current.clips, clip] }))
    setSelected(clip.id)
  }
  const moveClip = (index: number, by: -1 | 1) =>
    edit((current) => {
      const clips = [...current.clips]
      const [clip] = clips.splice(index, 1)
      clips.splice(index + by, 0, clip!)
      return { ...current, clips }
    })

  const save = () =>
    start(async () => {
      const result = await updateFilm(film)
      if (!result.ok) {
        setStatus({ error: true, text: result.error })
        return
      }
      setFilm(result.data)
      setDirty(false)
      setStatus({ error: false, text: "Saved." })
      router.refresh()
    })

  const remove = () => {
    if (
      !window.confirm(`Delete “${film.title}”? Its clips stay in your library.`)
    )
      return
    start(async () => {
      const result = await deleteFilm({ id: film.id })
      if (!result.ok) {
        setStatus({ error: true, text: result.error })
        return
      }
      router.push("/films")
      router.refresh()
    })
  }

  // Duplicate (13.137): saves first, so the copy has every change.
  const duplicate = () =>
    start(async () => {
      if (dirty) {
        const saved = await updateFilm(film)
        if (!saved.ok) {
          setStatus({ error: true, text: saved.error })
          return
        }
        setDirty(false)
      }
      const result = await duplicateFilm({ id: film.id })
      if (!result.ok) {
        setStatus({ error: true, text: result.error })
        return
      }
      router.push(`/films/${result.data.id}`)
    })

  const actions = (record: RunRecord, url: string) =>
    record.surface === "image" || record.surface === "video"
      ? actionsFor(record.surface, url)
      : []

  const style = getStyle(film.styleId)
  const settings = { aspectRatio: film.aspect, imageSize: "1K" }

  // "Make the whole film" (decision 13.80): every missing frame, then its
  // clip, in order, on the chosen engine; the film is saved after each step
  // so nothing made is lost. Stop ends it after the current step.
  const [flow, setFlow] = useState<{ done: number; total: number } | null>(null)
  const [flowError, setFlowError] = useState<string | null>(null)
  const stopFlow = useRef(false)
  const makeFilm = async () => {
    if (dirty) {
      const saved = await updateFilm(film)
      if (!saved.ok) {
        setFlowError(saved.error)
        return
      }
    }
    stopFlow.current = false
    setFlowError(null)
    let working: Film = film
    const total = flowStepsLeft(working)
    setFlow({ done: 0, total })
    try {
      for (let done = 0; !stopFlow.current; done += 1) {
        const step = nextFlowStep(working)
        if (!step) break
        setFlow({ done, total })
        const clip = working.clips[step.index]!
        setSelected(clip.id)
        const label = `Clip ${step.index + 1} ${step.kind === "frame" ? "frame" : "video"}`
        const plane =
          step.kind === "frame"
            ? framePlane(
                clip,
                cast,
                working.clips[step.index - 1] ?? null,
                settings,
                style
              )
            : clipPlane(clip, style)
        if ("error" in plane) {
          setFlowError(`Clip ${step.index + 1}: ${plane.error}`)
          return
        }
        const outcome = await engine.runAndWait(
          plane,
          step.kind === "frame" ? "image" : "video",
          film.aspect,
          label,
          "flow"
        )
        const url = outcome.url
        if (!url) {
          setFlowError(
            `${label} did not finish: ${outcome.error ?? "unknown error"} Fix it and press Make the whole film again to carry on.`
          )
          return
        }
        working = {
          ...working,
          clips: working.clips.map((c) =>
            c.id === clip.id
              ? {
                  ...c,
                  ...(step.kind === "frame"
                    ? { frameUrl: url }
                    : { videoUrl: url }),
                }
              : c
          ),
        }
        setFilm(working)
        const saved = await updateFilm(working)
        if (saved.ok) {
          working = saved.data
          setFilm(saved.data)
          setDirty(false)
        } else {
          setDirty(true)
          setFlowError(saved.error)
          return
        }
      }
    } finally {
      setFlow(null)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 pt-4 pb-12 md:px-8 md:pt-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link
            href="/films"
            className="text-xs text-muted-foreground hover:underline"
          >
            ← Films
          </Link>
          <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
            {film.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {film.clips.length} {film.clips.length === 1 ? "clip" : "clips"} ·{" "}
            {formatSeconds(filmSeconds(film))} planned ·{" "}
            {formatSeconds(filmSeconds(film, true))} finished
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {status ? (
            <span
              role={status.error ? "alert" : "status"}
              className={
                status.error
                  ? "text-xs text-[#ff8a8a]"
                  : "text-xs text-muted-foreground"
              }
            >
              {status.text}
            </span>
          ) : dirty ? (
            <span className="text-xs text-muted-foreground">
              Unsaved changes
            </span>
          ) : null}
          <button
            type="button"
            className={PRIMARY}
            onClick={save}
            disabled={pending || !dirty}
          >
            {pending ? "Saving…" : dirty ? "Save film" : "Saved"}
          </button>
          <Button
            variant="ghost"
            size="sm"
            onClick={undo}
            disabled={!history.past.length}
            aria-label="Undo (Ctrl+Z)"
          >
            <Undo2 aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={redo}
            disabled={!history.future.length}
            aria-label="Redo (Ctrl+Shift+Z)"
          >
            <Redo2 aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={duplicate}
            disabled={pending}
          >
            <Copy aria-hidden />
            Duplicate
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={remove}
            disabled={pending}
          >
            <Trash2 aria-hidden />
            Delete
          </Button>
        </div>
      </header>

      <EnginePanel engine={engine} />
      <TimelineEditor
        film={film}
        edit={edit}
        speech={engine.engine === "local" ? engine.transcribe : undefined}
      />
      {film.clips.length === 0 ? (
        <TemplatePicker cast={cast} edit={edit} sources={sources} />
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-(--panel-bg) p-4">
            <TextLine
              label="Title"
              value={film.title}
              maxLength={TITLE_MAX}
              onChange={(title) => edit((current) => ({ ...current, title }))}
            />
            <ChoiceChips
              label="Aspect ratio"
              options={FILM_ASPECTS.map((value) => ({ value, label: value }))}
              value={film.aspect}
              onChange={(aspect) =>
                edit((current) => ({
                  ...current,
                  aspect: aspect as Film["aspect"],
                }))
              }
            />
            <ChoiceChips
              label="Style"
              auto
              options={STYLE_PACKS.map((pack) => ({
                value: pack.id,
                label: pack.name,
              }))}
              value={film.styleId ?? ""}
              onChange={(styleId) =>
                edit((current) => ({ ...current, styleId: styleId || null }))
              }
            />
            <LookupChoice
              label="Narrator voice"
              source="elevenlabs-voices"
              value={film.voiceId}
              onChange={(voiceId) =>
                edit((current) => ({ ...current, voiceId }))
              }
              signedIn={runner.signedIn}
              noneLabel="No narrator"
            />
            <TextBlock
              label="Music"
              optional
              value={film.musicPrompt}
              maxLength={MUSIC_PROMPT_MAX}
              rows={2}
              placeholder="Warm lo-fi piano, slow and hopeful"
              onChange={(musicPrompt) =>
                edit((current) => ({ ...current, musicPrompt }))
              }
            />
            <AudioMaker
              engine={engine}
              plane={musicPlane(film)}
              label="Make music"
              url={film.musicUrl}
              onChange={(musicUrl) =>
                edit((current) => ({ ...current, musicUrl }))
              }
            />
            {!cast.length ? (
              <p className="text-xs text-muted-foreground">
                Tip: add characters, places and products on the{" "}
                <Link href="/cast" className="underline">
                  Cast page
                </Link>{" "}
                so they look the same in every clip.
              </p>
            ) : null}
          </section>

          {film.clips.map((clip, index) => {
            const previous = index > 0 ? film.clips[index - 1]! : null
            const frame = build(
              framePlane(clip, cast, previous, settings, style),
              `Clip ${index + 1} frame`
            )
            const video = build(clipPlane(clip, style), `Clip ${index + 1}`)
            const character = characters.find((c) => c.id === clip.characterId)
            // The clip's place, offered as a new video background (13.112).
            const placeUrl =
              cast.find((m) => m.id === clip.locationId)?.images[0]?.url ?? null
            const isSelected = clip.id === selected
            return (
              <Fragment key={clip.id}>
                <section
                  aria-label={`Clip ${index + 1}`}
                  onFocusCapture={() => setSelected(clip.id)}
                  onPointerDown={() => setSelected(clip.id)}
                  className={`flex flex-col gap-3 rounded-2xl border p-4 ${
                    isSelected
                      ? "border-white/40 bg-white/[0.04]"
                      : "border-white/8 bg-(--panel-bg)"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold">
                      Clip {index + 1}
                      {isSelected ? (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          Selected: results go here
                        </span>
                      ) : null}
                    </h2>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Move clip ${index + 1} up`}
                        disabled={index === 0}
                        onClick={() => moveClip(index, -1)}
                      >
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Move clip ${index + 1} down`}
                        disabled={index === film.clips.length - 1}
                        onClick={() => moveClip(index, 1)}
                      >
                        <ArrowDown aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove clip ${index + 1}`}
                        onClick={() =>
                          edit((current) => ({
                            ...current,
                            clips: current.clips.filter(
                              (c) => c.id !== clip.id
                            ),
                          }))
                        }
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  </div>
                  <TextBlock
                    label="What happens"
                    value={clip.scene}
                    maxLength={CLIP_PROMPT_MAX}
                    rows={2}
                    placeholder="Maya steps out of a taxi in the rain and looks up at the hotel"
                    onChange={(scene) =>
                      editClip(clip.id, (c) => ({ ...c, scene }))
                    }
                  />
                  <div className="grid gap-3 sm:grid-cols-3">
                    <ChoiceSelect
                      label="Character"
                      options={[
                        { value: NONE, label: "None" },
                        ...characters.map((c) => ({
                          value: c.id,
                          label: c.name,
                        })),
                      ]}
                      value={clip.characterId ?? NONE}
                      onChange={(value) =>
                        editClip(clip.id, (c) => ({
                          ...c,
                          characterId: value === NONE ? null : value,
                          lookId: null,
                        }))
                      }
                    />
                    <ChoiceSelect
                      label="Look"
                      options={[
                        { value: NONE, label: "Base images" },
                        ...(character?.looks ?? []).map((look) => ({
                          value: look.id,
                          label: look.name,
                        })),
                      ]}
                      value={clip.lookId ?? NONE}
                      onChange={(value) =>
                        editClip(clip.id, (c) => ({
                          ...c,
                          lookId: value === NONE ? null : value,
                        }))
                      }
                    />
                    <ChoiceSelect
                      label="Location"
                      options={[
                        { value: NONE, label: "None" },
                        ...locations.map((c) => ({
                          value: c.id,
                          label: c.name,
                        })),
                      ]}
                      value={clip.locationId ?? NONE}
                      onChange={(value) =>
                        editClip(clip.id, (c) => ({
                          ...c,
                          locationId: value === NONE ? null : value,
                        }))
                      }
                    />
                  </div>
                  {products.length ? (
                    <div className="flex flex-col gap-2">
                      <span className="text-sm font-medium">
                        Products{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          Up to {MAX_CLIP_PRODUCTS}
                        </span>
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {products.map((product) => {
                          const on = clip.productIds.includes(product.id)
                          return (
                            <button
                              key={product.id}
                              type="button"
                              aria-pressed={on}
                              disabled={
                                !on &&
                                clip.productIds.length >= MAX_CLIP_PRODUCTS
                              }
                              onClick={() =>
                                editClip(clip.id, (c) => ({
                                  ...c,
                                  productIds: on
                                    ? c.productIds.filter(
                                        (p) => p !== product.id
                                      )
                                    : [...c.productIds, product.id],
                                }))
                              }
                              className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 ${
                                on
                                  ? "border-white bg-white text-[rgb(11,11,11)]"
                                  : "border-white/12 bg-white/[0.03] hover:bg-white/10"
                              }`}
                            >
                              {product.name}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}
                  {index > 0 ? (
                    <ToggleRow
                      label="Continue from the previous clip"
                      description="The previous frame goes in first, so place, light and people carry over."
                      checked={clip.continueFromPrevious}
                      onChange={(continueFromPrevious) =>
                        editClip(clip.id, (c) => ({
                          ...c,
                          continueFromPrevious,
                        }))
                      }
                    />
                  ) : null}

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="flex flex-col gap-3">
                      <SingleAssetField
                        label="1 · Frame"
                        required
                        kind="image"
                        hint="Make it below, or pick an image"
                        value={asset(clip.frameUrl, "image")}
                        onChange={(next) =>
                          editClip(clip.id, (c) => ({
                            ...c,
                            frameUrl: next?.url ?? null,
                          }))
                        }
                        extra={results}
                      />
                      <EngineRunsOn
                        engine={engine}
                        model={CAST_IMAGE_MODEL}
                        surface="image"
                      />
                      <EngineGenerate
                        runner={runner}
                        engine={engine}
                        build={frame}
                        surface="image"
                        aspect={film.aspect}
                        label="Make frame"
                      />
                    </div>
                    <div className="flex flex-col gap-3">
                      <SingleAssetField
                        label="2 · Clip"
                        required
                        kind="video"
                        hint="Animate the frame, or pick a video"
                        value={asset(clip.videoUrl, "video")}
                        onChange={(next) =>
                          editClip(clip.id, (c) => ({
                            ...c,
                            videoUrl: next?.url ?? null,
                          }))
                        }
                        extra={results}
                      />
                      <TextBlock
                        label="Motion"
                        optional
                        value={clip.motion}
                        maxLength={CLIP_PROMPT_MAX}
                        rows={2}
                        placeholder="Slow push-in; she turns her head toward the camera"
                        onChange={(motion) =>
                          editClip(clip.id, (c) => ({ ...c, motion }))
                        }
                      />
                      <Stepper
                        label="Length"
                        value={clip.duration}
                        min={MIN_DURATION}
                        max={MAX_DURATION}
                        unit="s"
                        onChange={(duration) =>
                          editClip(clip.id, (c) => ({ ...c, duration }))
                        }
                      />
                      <EngineRunsOn
                        engine={engine}
                        model={CAST_VIDEO_MODEL}
                        surface="video"
                      />
                      <EngineGenerate
                        runner={runner}
                        engine={engine}
                        build={video}
                        surface="video"
                        aspect={film.aspect}
                        label="Animate"
                      />
                      {clip.videoUrl && engine.engine === "local" ? (
                        <ClipFinishButtons
                          engine={engine}
                          from={`finish-${clip.id}`}
                          placeUrl={placeUrl}
                          aspect={film.aspect}
                          onReverse={async (mode) => {
                            const outcome = await engine.reverse(
                              clip.videoUrl!,
                              mode,
                              mode === "reverse"
                                ? `Clip ${index + 1} reversed`
                                : `Clip ${index + 1} boomerang`,
                              `finish-${clip.id}`
                            )
                            if (outcome.url)
                              editClip(clip.id, (c) => ({
                                ...c,
                                videoUrl: outcome.url,
                                // A boomerang plays twice as long (13.123).
                                duration:
                                  mode === "boomerang"
                                    ? Math.min(MAX_DURATION, c.duration * 2)
                                    : c.duration,
                                trimStart: 0,
                                trimEnd: null,
                              }))
                          }}
                          onStabilize={async () => {
                            const outcome = await engine.stabilize(
                              clip.videoUrl!,
                              `Clip ${index + 1} stabilised`,
                              `finish-${clip.id}`
                            )
                            if (outcome.url)
                              editClip(clip.id, (c) => ({
                                ...c,
                                videoUrl: outcome.url,
                              }))
                          }}
                          onReframe={async () => {
                            const outcome = await engine.reframe(
                              clip.videoUrl!,
                              film.aspect,
                              `Clip ${index + 1} reframed to ${film.aspect}`,
                              `finish-${clip.id}`
                            )
                            if (outcome.url)
                              editClip(clip.id, (c) => ({
                                ...c,
                                videoUrl: outcome.url,
                              }))
                          }}
                          onBackground={async (background) => {
                            const outcome = await engine.cutoutVideo(
                              clip.videoUrl!,
                              background,
                              placeUrl,
                              `Clip ${index + 1}, new background`,
                              `finish-${clip.id}`
                            )
                            if (outcome.url)
                              editClip(clip.id, (c) => ({
                                ...c,
                                videoUrl: outcome.url,
                              }))
                          }}
                          onFinish={async (mode) => {
                            const outcome = await engine.finishClip(
                              mode,
                              clip.videoUrl!,
                              mode === "upscale"
                                ? `Clip ${index + 1} in 1080p`
                                : `Clip ${index + 1} in slow motion`,
                              `finish-${clip.id}`
                            )
                            if (outcome.url)
                              editClip(clip.id, (c) => ({
                                ...c,
                                videoUrl: outcome.url,
                                duration: Math.min(
                                  MAX_DURATION,
                                  finishedDuration(mode, c.duration)
                                ),
                              }))
                          }}
                        />
                      ) : null}
                      {clip.videoUrl ? null : (
                        <ChoiceChips
                          label="No video? Move the frame instead (free)"
                          auto
                          options={[
                            { value: "zoom-in", label: "Zoom in" },
                            { value: "zoom-out", label: "Zoom out" },
                            { value: "pan-left", label: "Pan left" },
                            { value: "pan-right", label: "Pan right" },
                            { value: "hold", label: "Hold still" },
                          ]}
                          value={clip.still ?? ""}
                          onChange={(value) =>
                            editClip(clip.id, (c) => ({
                              ...c,
                              still: (
                                STILL_MOTIONS as readonly string[]
                              ).includes(value)
                                ? (value as StillMotion)
                                : null,
                            }))
                          }
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 border-t border-white/8 pt-3">
                    <TextBlock
                      label="3 · Narration"
                      optional
                      value={clip.narration}
                      maxLength={NARRATION_MAX}
                      rows={2}
                      placeholder="She had waited three years for this night."
                      onChange={(narration) =>
                        editClip(clip.id, (c) => ({ ...c, narration }))
                      }
                    />
                    <AudioMaker
                      engine={engine}
                      plane={narrationPlane(clip, film.voiceId)}
                      label="Make voice"
                      url={clip.narrationUrl}
                      onChange={(narrationUrl) =>
                        editClip(clip.id, (c) => ({ ...c, narrationUrl }))
                      }
                    />
                    <VoiceRecorder
                      onUse={(narrationUrl) =>
                        editClip(clip.id, (c) => ({ ...c, narrationUrl }))
                      }
                    />
                  </div>
                </section>
                {index < film.clips.length - 1 ? (
                  <div className="flex justify-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={film.clips.length >= MAX_CLIPS}
                      onClick={() => {
                        const id = crypto.randomUUID()
                        edit((current) => ({
                          ...current,
                          clips: insertBridge(current.clips, index, id),
                        }))
                        setSelected(id)
                      }}
                    >
                      <Plus aria-hidden />
                      Add the shot between clips {index + 1} and {index + 2}
                    </Button>
                  </div>
                ) : null}
              </Fragment>
            )
          })}

          <div>
            <Button
              variant="outline"
              onClick={addClip}
              disabled={film.clips.length >= MAX_CLIPS}
            >
              <Plus aria-hidden />
              Add clip
            </Button>
          </div>
        </div>

        <aside
          aria-label="Finish the film"
          className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-(--panel-bg) p-4 lg:sticky lg:top-4"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Clapperboard aria-hidden className="size-4" />
            Finish
          </h2>
          <FilmExport
            film={film}
            engineBase={engine.engine === "local" ? engine.base : null}
          />
          <div className="flex flex-col gap-2 border-t border-white/8 pt-3">
            <span className="text-sm font-semibold">Make the whole film</span>
            <p className="text-xs text-muted-foreground">
              Makes every missing frame and clip in order, saving after each
              one. {flowStepsLeft(film)} left.
            </p>
            {flow ? (
              <div className="flex flex-wrap items-center gap-2">
                <span role="status" className="text-xs tabular-nums">
                  Step {Math.min(flow.done + 1, flow.total)} of {flow.total}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    stopFlow.current = true
                  }}
                >
                  Stop after this step
                </Button>
              </div>
            ) : (
              <Button
                onClick={() => void makeFilm()}
                disabled={!flowStepsLeft(film) || pending}
              >
                <Clapperboard aria-hidden />
                Make the whole film
              </Button>
            )}
            {flowError ? (
              <p role="alert" className="text-xs text-[#ff8a8a]">
                {flowError}
              </p>
            ) : null}
          </div>
        </aside>
      </div>

      <LocalResults engine={engine} actions={actionsFor} />
      <StudioFrame runner={runner} actions={actions}>
        {null}
      </StudioFrame>
    </div>
  )
}

/**
 * Makes a narration line or the music on Artifix cloud and attaches it
 * (decision 13.80): voice and music models run there on every engine.
 */
function AudioMaker({
  engine,
  plane,
  label,
  url,
  onChange,
}: {
  engine: Engine
  plane: ReturnType<typeof musicPlane>
  label: string
  url: string | null
  onChange: (url: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = !("error" in plane)
  const make = async () => {
    if (!ready) return
    setBusy(true)
    setError(null)
    const outcome = await engine.runCloud(plane, "audio", label, label)
    setBusy(false)
    if (outcome.url) onChange(outcome.url)
    else setError(outcome.error)
  }
  return (
    <div className="flex flex-col gap-2">
      {url ? (
        <div className="flex items-center gap-2">
          <audio src={url} controls preload="none" className="h-9 w-full" />
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Remove ${label.replace("Make ", "")}`}
            onClick={() => onChange(null)}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void make()}
          disabled={!ready || busy}
        >
          {label}
        </Button>
        <span
          role={error ? "alert" : "status"}
          className={
            error ? "text-xs text-[#ff8a8a]" : "text-xs text-muted-foreground"
          }
        >
          {busy
            ? "Making it…"
            : (error ??
              ("error" in plane
                ? plane.error
                : "Artifix cloud · uses credits"))}
        </span>
      </div>
    </div>
  )
}
