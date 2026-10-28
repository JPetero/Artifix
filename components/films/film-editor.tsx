"use client"

import { useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowDown,
  ArrowUp,
  Clapperboard,
  Film as FilmIcon,
  ImageIcon,
  Plus,
  Trash2,
} from "lucide-react"

import { PRIMARY } from "@/components/admin/admin-ui"
import type { CardAction } from "@/components/studio/generation-card"
import { SingleAssetField } from "@/components/studios/asset-field"
import {
  ChoiceChips,
  ChoiceSelect,
  Stepper,
  TextBlock,
  TextLine,
  ToggleRow,
} from "@/components/studios/controls"
import { GenerateBar } from "@/components/studios/generate-bar"
import { RunsOn, StudioFrame } from "@/components/studios/studio-frame"
import { useStudioRunner } from "@/components/studios/use-studio-runner"
import { Button } from "@/components/ui/button"
import type { CastMember } from "@/lib/cast/model"
import { deleteFilm, updateFilm } from "@/lib/films/actions"
import {
  CLIP_PROMPT_MAX,
  clipPlane,
  emptyClip,
  FILM_ASPECTS,
  FILM_MODELS,
  filmSeconds,
  framePlane,
  MAX_CLIP_PRODUCTS,
  MAX_CLIPS,
  MAX_DURATION,
  MIN_DURATION,
  playableClips,
  TITLE_MAX,
  type Film,
  type FilmClip,
} from "@/lib/films/model"
import { CAST_IMAGE_MODEL, CAST_VIDEO_MODEL } from "@/lib/cast/model"
import { finish, type StudioAsset, type StudioBuild } from "@/lib/studios/plane"
import { runToLibraryItems } from "@/lib/studio/gallery-items"
import type { RunRecord } from "@/lib/studio/history"

import { FilmPlayer } from "./film-player"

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
 * The Video Studio (decision 13.76): a film's clips in order. Each clip
 * makes a frame from the user's Cast (optionally continuing from the
 * previous clip's frame), then animates it. A finished result is set on
 * the selected clip from its card, or picked in the clip's own fields; the
 * player joins the finished clips. Save stores the film.
 */
export function FilmEditor({
  film: saved,
  cast,
}: {
  film: Film
  cast: readonly CastMember[]
}) {
  const router = useRouter()
  const runner = useStudioRunner(FILM_MODELS)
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

  const edit = (change: (current: Film) => Film) => {
    setFilm(change)
    setDirty(true)
    setStatus(null)
  }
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

  const actions = (record: RunRecord, url: string): CardAction[] => {
    if (selectedIndex < 0) return []
    const number = selectedIndex + 1
    return record.surface === "image"
      ? [
          {
            id: "frame",
            label: `Use as clip ${number}'s frame`,
            icon: ImageIcon,
            onSelect: () =>
              editClip(selected!, (clip) => ({ ...clip, frameUrl: url })),
          },
        ]
      : record.surface === "video"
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

  const playable = playableClips(film)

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
              framePlane(clip, cast, previous, {
                aspectRatio: film.aspect,
                imageSize: "1K",
              }),
              `Clip ${index + 1} frame`
            )
            const video = build(clipPlane(clip), `Clip ${index + 1}`)
            const character = characters.find((c) => c.id === clip.characterId)
            const isSelected = clip.id === selected
            return (
              <section
                key={clip.id}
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
                          clips: current.clips.filter((c) => c.id !== clip.id),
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
                      ...locations.map((c) => ({ value: c.id, label: c.name })),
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
                              !on && clip.productIds.length >= MAX_CLIP_PRODUCTS
                            }
                            onClick={() =>
                              editClip(clip.id, (c) => ({
                                ...c,
                                productIds: on
                                  ? c.productIds.filter((p) => p !== product.id)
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
                      editClip(clip.id, (c) => ({ ...c, continueFromPrevious }))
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
                    <RunsOn model={CAST_IMAGE_MODEL} />
                    <GenerateBar
                      runner={runner}
                      build={frame}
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
                    <RunsOn model={CAST_VIDEO_MODEL} />
                    <GenerateBar
                      runner={runner}
                      build={video}
                      label="Animate"
                    />
                  </div>
                </div>
              </section>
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
          aria-label="Film preview"
          className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-(--panel-bg) p-4 lg:sticky lg:top-4"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Clapperboard aria-hidden className="size-4" />
            Preview
          </h2>
          <FilmPlayer clips={playable} aspect={film.aspect} />
          <p className="text-xs text-muted-foreground">
            Each clip downloads from its card in the results or your library.
          </p>
        </aside>
      </div>

      <StudioFrame runner={runner} actions={actions}>
        {null}
      </StudioFrame>
    </div>
  )
}
