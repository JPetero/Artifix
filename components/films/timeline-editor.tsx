"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  Captions,
  Loader2,
  Music,
  Pause,
  Play,
  Scissors,
  SkipBack,
  Sparkles,
  Trash2,
  Mic,
  Volume2,
  VolumeX,
  Snowflake,
  Keyboard,
  Type,
} from "lucide-react"

import { SingleAssetField } from "@/components/studios/asset-field"
import { ChoiceChips, ToggleRow } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import type { Word } from "@/lib/clipper/transcript"
import { EXPORT_SIZES } from "@/lib/films/export"
import {
  captionsFromNarration,
  captionsFromSpeech,
  CAPTION_PRESETS,
  applyCaptionPreset,
  detectBeats,
  fitToBeats,
  mergeCaptions,
  tempoOf,
  waveformPeaks,
} from "@/lib/films/smart-edit"
import { MAX_CLIPS, type Film, type FilmClip } from "@/lib/films/model"
import { seekTarget, SHORTCUTS, shortcutFor } from "@/lib/films/shortcuts"
import { uploadAsset } from "@/lib/studio/uploads"
import {
  formatTime,
  layoutTimeline,
  MIN_CLIP_SECONDS,
  splitClip,
  TEXT_MAX,
  type TextOverlay,
  isPlayable,
  dragTrim,
  GRADE_LOOKS,
  parseGrade,
  type Grade,
  isStill,
  isTransition,
  SPEEDS,
  MAX_CLIP_VOLUME,
  MAX_MUSIC_FADE,
  parseAudioMix,
  DEFAULT_LOGO,
  parseLogo,
  type Logo,
  TEXT_ANIMATIONS,
  type TextAnimation,
  TEXT_COLORS,
  TEXT_FONTS,
  type TextColor,
  type TextFont,
  clipVolume,
  type Transition,
} from "@/lib/films/timeline"

import {
  FILM_PLATFORMS,
  isFilmPlatform,
  PLATFORM_LABELS,
  safeZone,
} from "@/lib/films/platforms"

import { Compositor } from "./compositor"
import { ClipStrip } from "./filmstrip"
import { PipPanel } from "./pip-panel"
import { TitleCardMaker } from "./title-card"

/** How long a freeze frame holds, seconds (13.125). */
const FREEZE_SECONDS = 2

/** The tag on a track clip for how it goes into the next one. */
const TRANSITION_TAGS: Record<Transition, string> = {
  black: "dip",
  fade: "crossfade",
  slide: "slide",
  zoom: "zoom",
  whip: "whip",
  cut: "cut",
}

/** Beat times of a music track, decoded and analysed in the browser. */
async function musicBeats(url: string): Promise<number[]> {
  const response = await fetch(url)
  if (!response.ok) throw new Error("Could not read the music.")
  const audio = new AudioContext()
  try {
    const buffer = await audio.decodeAudioData(await response.arrayBuffer())
    return detectBeats(buffer.getChannelData(0), buffer.sampleRate)
  } finally {
    void audio.close()
  }
}

/** The preview's box: the film's shape, never wider or taller than fits. */
const FRAME_CLASS: Record<Film["aspect"], string> = {
  "16:9": "aspect-video w-full",
  "9:16": "aspect-[9/16] h-[60vh] max-w-full",
  "1:1": "aspect-square h-[60vh] max-w-full",
}

/** Everything the compositor draws, as one key: a change rebuilds it. */
function renderKey(film: Film): string {
  return JSON.stringify([
    film.aspect,
    film.musicUrl,
    film.audio,
    film.grade,
    film.platform,
    film.logo,
    film.pip,
    film.texts,
    film.clips.map((c) => [
      c.id,
      c.videoUrl,
      c.frameUrl,
      c.still,
      c.narrationUrl,
      c.trimStart,
      c.trimEnd,
      c.transition,
      // A still's length, clip speed and clip sound change the preview too.
      c.duration,
      c.speed,
      c.volume,
    ]),
  ])
}

type Selection = { kind: "clip" | "text"; id: string } | null

/**
 * The Video Studio timeline (decision 13.93): a canvas preview drawn by the
 * same compositor the export uses, a ruler with a playhead, a video track
 * and a caption track. A clip can be trimmed, split at the playhead and
 * given a fade; captions are added at the playhead and edited in place; the
 * music level and ducking are set here. Every change goes through `edit`,
 * so undo and saving work as for the rest of the film.
 */
export function TimelineEditor({
  film,
  edit,
  speech,
}: {
  film: Film
  edit: (change: (current: Film) => Film) => void
  /** Speech to text on the user's PC (13.117); absent off that engine. */
  speech?: (
    url: string,
    label: string
  ) => Promise<{ words: Word[] } | { error: string }>
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const compositor = useRef<Compositor | null>(null)
  const [time, setTime] = useState(0)
  const [total, setTotal] = useState(0)
  const [showSafe, setShowSafe] = useState(false)
  const zone = safeZone(film.platform)
  const [lineLengths, setLineLengths] = useState<Record<string, number>>({})
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Selection>(null)
  const key = renderKey(film)
  const timeRef = useRef(0)

  const playable = useMemo(() => film.clips.filter(isPlayable), [film.clips])
  // The planned layout (before real lengths load) for drawing the tracks.
  const layout = useMemo(() => layoutTimeline(playable), [playable])
  const length = Math.max(total, layout.total, 1)

  useEffect(() => {
    const element = canvas.current
    if (!element || !playable.length) return
    let cancelled = false
    const size = EXPORT_SIZES[film.aspect]
    const next = new Compositor(element, {
      clips: playable,
      texts: film.texts,
      audio: film.audio,
      musicUrl: film.musicUrl,
      grade: film.grade,
      platform: film.platform,
      logo: film.logo ?? null,
      pip: film.pip ?? [],
      ...size,
    })
    next.onTime = (t) => {
      timeRef.current = t
      setTime(t)
    }
    next.onEnd = () => setPlaying(false)
    setLoading(true)
    setError(null)
    next
      .load()
      .then(() => {
        if (cancelled) return
        compositor.current = next
        setTotal(next.total)
        setLineLengths(next.lineLengths)
        next.seek(Math.min(timeRef.current, next.total))
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : "Preview failed.")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      next.destroy()
      if (compositor.current === next) compositor.current = null
      setPlaying(false)
    }
    // `key` holds every input the compositor draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const toggle = () => {
    const c = compositor.current
    if (!c) return
    if (c.isPlaying) {
      c.pause()
      setPlaying(false)
    } else {
      c.play()
      setPlaying(true)
    }
  }
  const seek = (t: number) => {
    timeRef.current = t
    setTime(t)
    compositor.current?.seek(t)
  }

  const editClip = (id: string, change: (clip: FilmClip) => FilmClip) =>
    edit((current) => ({
      ...current,
      clips: current.clips.map((c) => (c.id === id ? change(c) : c)),
    }))
  const editText = (id: string, change: (text: TextOverlay) => TextOverlay) =>
    edit((current) => ({
      ...current,
      texts: current.texts.map((t) => (t.id === id ? change(t) : t)),
    }))

  const placedAtTime = layout.placed.find(
    (p) => time >= p.start && time < p.end
  )
  const split = () => {
    if (!placedAtTime) return
    const clip = film.clips.find((c) => c.id === placedAtTime.id)
    if (!clip) return
    const halves = splitClip(clip, placedAtTime, time, crypto.randomUUID())
    if (!halves) return
    // The second half keeps the picture, not a second copy of the line.
    const [first, second] = halves
    edit((current) => ({
      ...current,
      clips: current.clips.flatMap((c) =>
        c.id === clip.id
          ? [
              first,
              {
                ...second,
                narration: "",
                narrationUrl: null,
                continueFromPrevious: false,
              },
            ]
          : [c]
      ),
    }))
    setSelected({ kind: "clip", id: second.id })
  }
  const [smart, setSmart] = useState<string | null>(null)
  // Freeze frame (13.125): the picture at the playhead held for 2 s as a
  // still clip there, splitting the clip when the playhead is inside it.
  const [freezing, setFreezing] = useState(false)
  const freeze = async () => {
    const c = compositor.current
    if (!c || !placedAtTime) return
    setFreezing(true)
    setSmart(null)
    try {
      if (c.isPlaying) c.pause()
      const grabbed = await c.grabFrame(time)
      if (!grabbed) {
        setSmart("This clip's picture is not ready to freeze yet.")
        return
      }
      const item = await uploadAsset(
        new File([grabbed.blob], "freeze-frame.png", { type: "image/png" })
      )
      const clip = film.clips.find((x) => x.id === grabbed.id)
      if (!clip) return
      const halves = splitClip(clip, placedAtTime, time, crypto.randomUUID())
      const hold: FilmClip = {
        ...clip,
        id: crypto.randomUUID(),
        scene: clip.scene,
        frameUrl: item.src,
        videoUrl: null,
        narration: "",
        narrationUrl: null,
        continueFromPrevious: false,
        duration: FREEZE_SECONDS,
        trimStart: 0,
        trimEnd: null,
        transition: "cut",
        still: "hold",
        speed: 1,
      }
      edit((current) => ({
        ...current,
        clips: current.clips.flatMap((x) => {
          if (x.id !== clip.id) return [x]
          if (!halves) return [x, hold]
          const [first, second] = halves
          return [
            first,
            hold,
            {
              ...second,
              narration: "",
              narrationUrl: null,
              continueFromPrevious: false,
            },
          ]
        }),
      }))
      setSelected({ kind: "clip", id: hold.id })
      setSmart(
        "Freeze frame added: a 2 s still. Change its length in the clip."
      )
    } catch (caught) {
      setSmart(
        caught instanceof Error ? caught.message : "Could not freeze the frame."
      )
    } finally {
      setFreezing(false)
    }
  }

  // One-click edits (decision 13.94).
  const [beats, setBeats] = useState<{ url: string; times: number[] } | null>(
    null
  )
  const autoCaptions = (style: "caption" | "words") => {
    const c = compositor.current
    if (!c) return
    const { placed } = layoutTimeline(playable, c.videoLengths)
    const fresh = captionsFromNarration(
      placed,
      playable,
      c.lineLengths,
      () => crypto.randomUUID(),
      style
    )
    if (!fresh.length) {
      setSmart("Make the narration voices first: captions follow them.")
      return
    }
    edit((current) => ({
      ...current,
      texts: mergeCaptions(current.texts, fresh),
    }))
    setSmart(`Added ${fresh.length} captions from the narration.`)
  }
  // Captions from what is said in the clips, on the user's PC (13.117).
  const captionsFromClipSpeech = async () => {
    const c = compositor.current
    if (!c || !speech) return
    const talking = playable.filter((clip) => clip.videoUrl && !isStill(clip))
    const words: Record<string, Word[]> = {}
    for (const [i, clip] of talking.entries()) {
      setSmart(`Listening to clip ${i + 1} of ${talking.length} on your PC…`)
      const heard = await speech(clip.videoUrl!, `Clip ${i + 1} speech`)
      if ("error" in heard) {
        setSmart(heard.error)
        return
      }
      words[clip.id] = heard.words
    }
    const { placed } = layoutTimeline(playable, c.videoLengths)
    const fresh = captionsFromSpeech(placed, words, () => crypto.randomUUID())
    if (!fresh.length) {
      setSmart("No speech found in the clips.")
      return
    }
    edit((current) => ({
      ...current,
      texts: mergeCaptions(current.texts, fresh),
    }))
    setSmart(`Added ${fresh.length} captions from the clips' speech.`)
  }
  const cutToBeat = async () => {
    const url = film.musicUrl
    if (!url) return
    setSmart("Listening for the beat…")
    try {
      const times = beats?.url === url ? beats.times : await musicBeats(url)
      setBeats({ url, times })
      if (!times.length) {
        setSmart("No clear beat found in this music.")
        return
      }
      const lengths = compositor.current?.videoLengths ?? {}
      edit((current) => {
        const fitted = fitToBeats(
          current.clips.filter(isPlayable),
          times,
          lengths
        )
        const byId = new Map(fitted.map((c) => [c.id, c]))
        return {
          ...current,
          clips: current.clips.map((c) => byId.get(c.id) ?? c),
        }
      })
      const bpm = tempoOf(times)
      setSmart(`Cuts moved to the beat${bpm ? ` (${bpm} BPM)` : ""}.`)
    } catch (caught) {
      setSmart(caught instanceof Error ? caught.message : "Beat check failed.")
    }
  }

  // Drag a clip's edge to trim it (decision 13.97): the block follows the
  // pointer, and one edit is made when it is let go (one undo step).
  const track = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{
    id: string
    edge: "start" | "end"
    x: number
    delta: number
  } | null>(null)
  const videoLength = (id: string) =>
    compositor.current?.videoLengths[id] ??
    film.clips.find((c) => c.id === id)?.duration ??
    5
  const trimBy = (id: string, edge: "start" | "end", delta: number) =>
    editClip(id, (c) => ({
      ...c,
      ...dragTrim(c, edge, delta, videoLength(id)),
    }))
  const beginDrag = (
    event: React.PointerEvent<HTMLElement>,
    id: string,
    edge: "start" | "end"
  ) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ id, edge, x: event.clientX, delta: 0 })
  }
  const moveDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (!drag || !track.current) return
    const width = track.current.getBoundingClientRect().width || 1
    setDrag({ ...drag, delta: ((event.clientX - drag.x) / width) * length })
  }
  const endDrag = () => {
    if (!drag) return
    if (Math.abs(drag.delta) >= 0.05) trimBy(drag.id, drag.edge, drag.delta)
    setDrag(null)
  }

  // The music lane's waveform (decision 13.97), decoded once per track.
  const [wave, setWave] = useState<{
    url: string
    peaks: number[]
    seconds: number
  } | null>(null)
  useEffect(() => {
    const url = film.musicUrl
    if (!url || wave?.url === url) return
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch(url)
        const audio = new AudioContext()
        const buffer = await audio.decodeAudioData(await response.arrayBuffer())
        void audio.close()
        if (!cancelled)
          setWave({
            url,
            peaks: waveformPeaks(buffer.getChannelData(0), 400),
            seconds: buffer.duration,
          })
      } catch {
        // No waveform: the lane still shows the music's span.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [film.musicUrl, wave?.url])

  const addCaption = () => {
    const id = crypto.randomUUID()
    const start = Math.round(time * 10) / 10
    edit((current) => ({
      ...current,
      texts: [
        ...current.texts,
        {
          id,
          text: "New caption",
          start,
          end: Math.round((start + 2.5) * 10) / 10,
          position: "bottom" as const,
          style: "caption" as const,
        },
      ].sort((a, b) => a.start - b.start),
    }))
    setSelected({ kind: "text", id })
  }

  const clip =
    selected?.kind === "clip"
      ? film.clips.find((c) => c.id === selected.id)
      : undefined
  const text =
    selected?.kind === "text"
      ? film.texts.find((t) => t.id === selected.id)
      : undefined
  const pct = (t: number) => `${(Math.min(t, length) / length) * 100}%`

  // Keyboard shortcuts (13.126), shared with the shortcuts list.
  const [showKeys, setShowKeys] = useState(false)
  const [showCard, setShowCard] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const action = shortcutFor({
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        inField: Boolean(
          target?.closest(
            "input, textarea, select, button, [contenteditable], [role=dialog]"
          )
        ),
      })
      if (!action) return
      event.preventDefault()
      const to = seekTarget(action, timeRef.current, length)
      if (to !== null) return seek(to)
      if (action === "play") toggle()
      else if (action === "split") split()
      else if (action === "freeze") void freeze()
      else if (action === "caption") addCaption()
      else if (action === "help") setShowKeys((v) => !v)
      else if (action === "delete" && selected?.kind === "text") {
        edit((current) => ({
          ...current,
          texts: current.texts.filter((t) => t.id !== selected.id),
        }))
        setSelected(null)
      } else if (action === "delete" && selected?.kind === "clip") {
        edit((current) => ({
          ...current,
          clips: current.clips.filter((c) => c.id !== selected.id),
        }))
        setSelected(null)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  if (!playable.length)
    return (
      <section className="flex flex-col gap-2 rounded-2xl border border-white/8 bg-(--panel-bg) p-4">
        <h2 className="text-base font-semibold">Timeline</h2>
        <p className="text-sm text-muted-foreground">
          Finished clips appear here to trim, split, fade and caption.
        </p>
      </section>
    )

  return (
    <section
      aria-label="Timeline"
      className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-(--panel-bg) p-4"
    >
      <div className={`relative mx-auto ${FRAME_CLASS[film.aspect]}`}>
        <canvas
          ref={canvas}
          className="block h-full w-full rounded-xl bg-black"
        />
        {showSafe && film.aspect === "9:16" ? (
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <div
              className="absolute inset-x-0 top-0 bg-red-500/20"
              style={{ height: `${zone.top * 100}%` }}
            />
            <div
              className="absolute inset-x-0 bottom-0 bg-red-500/20"
              style={{ height: `${zone.bottom * 100}%` }}
            />
            <div
              className="absolute right-0 bg-red-500/20"
              style={{
                top: `${zone.top * 100}%`,
                bottom: `${zone.bottom * 100}%`,
                width: `${zone.right * 100}%`,
              }}
            />
          </div>
        ) : null}
        {loading ? (
          <span className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
            <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />
            Loading clips…
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-[#ff8a8a]">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={toggle} disabled={loading}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          {playing ? "Pause" : "Play"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label="Back to the start"
          onClick={() => seek(0)}
        >
          <SkipBack aria-hidden />
        </Button>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {formatTime(time)} / {formatTime(length)}
        </span>
        <span className="flex-1" />
        <Button
          size="sm"
          variant="outline"
          onClick={split}
          disabled={!placedAtTime}
        >
          <Scissors aria-hidden />
          Split at playhead
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void freeze()}
          disabled={
            freezing ||
            !placedAtTime ||
            !film.clips.find((c) => c.id === placedAtTime.id)?.videoUrl ||
            film.clips.length >= MAX_CLIPS
          }
        >
          {freezing ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : (
            <Snowflake aria-hidden />
          )}
          Freeze frame
        </Button>
        <Button size="sm" variant="outline" onClick={addCaption}>
          <Captions aria-hidden />
          Add caption
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-expanded={showCard}
          onClick={() => setShowCard((v) => !v)}
        >
          <Type aria-hidden />
          Title card
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={showKeys}
          aria-controls="timeline-shortcuts"
          onClick={() => setShowKeys((v) => !v)}
        >
          <Keyboard aria-hidden />
          Shortcuts
        </Button>
      </div>
      {showCard ? (
        <TitleCardMaker
          film={film}
          // The film's real length once the clips have loaded (13.139).
          total={total > 0 ? total : layout.total}
          edit={edit}
          onDone={(message) => {
            setShowCard(false)
            setSmart(message)
          }}
        />
      ) : null}
      {showKeys ? (
        <div
          id="timeline-shortcuts"
          className="rounded-xl border border-white/10 bg-white/[0.02] p-3"
        >
          <span className="text-sm font-semibold">Keyboard shortcuts</span>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
            {SHORTCUTS.map((shortcut) => (
              <div key={shortcut.action} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{shortcut.does}</dt>
                <dd>
                  <kbd className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono">
                    {shortcut.keys}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            Undo and redo: Ctrl+Z and Ctrl+Shift+Z (Cmd on a Mac). Keys typed
            into a field are left alone.
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          One click:
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={() => autoCaptions("caption")}
          disabled={loading || !playable.some((c) => c.narrationUrl)}
        >
          <Sparkles aria-hidden />
          Captions from narration
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => autoCaptions("words")}
          disabled={loading || !playable.some((c) => c.narrationUrl)}
        >
          <Sparkles aria-hidden />
          Word-by-word captions
        </Button>
        {speech ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void captionsFromClipSpeech()}
            disabled={
              loading || !playable.some((c) => c.videoUrl && !isStill(c))
            }
          >
            <Mic aria-hidden />
            Captions from speech
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          onClick={() => void cutToBeat()}
          disabled={loading || !film.musicUrl || playable.length < 2}
        >
          <Music aria-hidden />
          Cut to the beat
        </Button>
        {smart ? (
          <span role="status" className="text-xs text-muted-foreground">
            {smart}
          </span>
        ) : null}
      </div>
      {film.texts.some((t) => t.style !== "title") ? (
        <div
          role="group"
          aria-label="Caption style for every caption"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-medium text-muted-foreground">
            Caption style:
          </span>
          {CAPTION_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              size="sm"
              variant="outline"
              title={preset.does}
              onClick={() => {
                edit((current) => ({
                  ...current,
                  texts: applyCaptionPreset(current.texts, preset),
                }))
                setSmart(
                  `Every caption is now "${preset.name}": ${preset.does.toLowerCase()}. Undo with Ctrl+Z.`
                )
              }}
            >
              <Type aria-hidden />
              {preset.name}
            </Button>
          ))}
        </div>
      ) : null}

      {/* Ruler, tracks and playhead. Clicking anywhere moves the playhead. */}
      <div
        className="relative flex cursor-pointer flex-col gap-1.5 select-none"
        onPointerDown={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          seek(((event.clientX - box.left) / box.width) * length)
        }}
      >
        <div className="relative h-4 text-[10px] text-muted-foreground">
          {Array.from({ length: Math.floor(length / 5) + 1 }, (_, i) => (
            <span
              key={i}
              className="absolute -translate-x-1/2"
              style={{ left: pct(i * 5) }}
            >
              {formatTime(i * 5).replace(/\.0$/, "")}
            </span>
          ))}
        </div>
        <div ref={track} className="relative h-14 rounded-md bg-white/[0.03]">
          {layout.placed.map((p) => {
            const on = selected?.kind === "clip" && selected.id === p.id
            const c = film.clips.find((x) => x.id === p.id)
            const shift = drag?.id === p.id ? drag : null
            const left = p.start + (shift?.edge === "start" ? shift.delta : 0)
            const width =
              p.end -
              p.start +
              (shift?.edge === "end" ? shift.delta : 0) -
              (shift?.edge === "start" ? shift.delta : 0)
            return (
              <div
                key={p.id}
                className="absolute top-0 h-full"
                style={{ left: pct(left), width: pct(Math.max(0.1, width)) }}
              >
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`Clip ${p.index + 1}, ${formatTime(p.end - p.start)}`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => setSelected({ kind: "clip", id: p.id })}
                  className={`absolute inset-0 overflow-hidden rounded-md border bg-cover bg-center text-left text-[11px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                    on ? "border-white" : "border-white/15"
                  }`}
                  style={
                    c?.frameUrl
                      ? { backgroundImage: `url("${c.frameUrl}")` }
                      : undefined
                  }
                >
                  {c?.videoUrl && !c.still ? (
                    <ClipStrip
                      url={c.videoUrl}
                      from={p.sourceStart}
                      to={p.sourceEnd}
                    />
                  ) : null}
                  <span
                    aria-hidden
                    className={`absolute inset-0 ${
                      on ? "bg-sky-500/35" : "bg-black/45 hover:bg-black/30"
                    }`}
                  />
                  <span className="relative block truncate px-2 pt-1 font-medium text-white drop-shadow">
                    {p.index + 1}. {c?.scene || "Clip"}
                  </span>
                  {c?.transition !== "cut" &&
                  p.index < layout.placed.length - 1 ? (
                    <span className="absolute right-2 bottom-0 px-1 text-[10px] text-white/80">
                      {TRANSITION_TAGS[c?.transition ?? "black"]}
                    </span>
                  ) : null}
                </button>
                {(["start", "end"] as const).map((edge) => (
                  <span
                    key={edge}
                    role="slider"
                    tabIndex={0}
                    aria-label={`Trim the ${edge} of clip ${p.index + 1}`}
                    aria-valuenow={
                      Math.round(
                        (edge === "start" ? p.sourceStart : p.sourceEnd) * 10
                      ) / 10
                    }
                    onPointerDown={(event) => beginDrag(event, p.id, edge)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(event) => {
                      const step =
                        event.key === "ArrowLeft"
                          ? -0.1
                          : event.key === "ArrowRight"
                            ? 0.1
                            : 0
                      if (!step) return
                      event.preventDefault()
                      trimBy(p.id, edge, step)
                    }}
                    className={`absolute top-0 z-10 h-full w-2 cursor-ew-resize rounded-sm bg-white/70 opacity-0 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none ${
                      edge === "start" ? "left-0" : "right-0"
                    } ${on ? "opacity-80" : ""}`}
                  />
                ))}
              </div>
            )
          })}
        </div>
        <div className="relative h-7 rounded-md bg-white/[0.03]">
          {film.texts.map((t) => {
            const on = selected?.kind === "text" && selected.id === t.id
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                aria-label={`Caption: ${t.text}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => setSelected({ kind: "text", id: t.id })}
                className={`absolute top-0 h-full overflow-hidden rounded-md border px-1.5 text-left text-[11px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                  on
                    ? "border-white bg-amber-500/40"
                    : "border-white/15 bg-amber-500/20 hover:bg-amber-500/30"
                }`}
                style={{ left: pct(t.start), width: pct(t.end - t.start) }}
              >
                <span className="block truncate leading-7">{t.text}</span>
              </button>
            )
          })}
        </div>
        {film.pip?.length ? (
          <div
            aria-label="Picture in picture"
            className="relative h-6 rounded-md bg-white/[0.03]"
          >
            {film.pip.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Picture in picture ${index + 1}, from ${formatTime(item.start)}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => seek(item.start)}
                className="absolute top-0 h-full overflow-hidden rounded-md border border-white/15 bg-fuchsia-500/25 px-1.5 text-left text-[11px] hover:bg-fuchsia-500/35 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                style={{
                  left: pct(item.start),
                  width: pct(Math.max(0.1, item.end - item.start)),
                }}
              >
                <span className="block truncate leading-6">
                  {item.kind === "video" ? "▶" : "▣"} PiP {index + 1}
                </span>
              </button>
            ))}
          </div>
        ) : null}
        {film.musicUrl ? (
          <div
            aria-label="Music"
            className="relative h-7 overflow-hidden rounded-md bg-emerald-500/10"
          >
            {wave?.url === film.musicUrl && wave.seconds > 0 ? (
              <svg
                aria-hidden
                viewBox="0 0 400 28"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
              >
                {Array.from({ length: 400 }, (_, i) => {
                  const t = (i / 400) * length
                  const at = Math.floor(
                    ((t % wave.seconds) / wave.seconds) * wave.peaks.length
                  )
                  const h = Math.max(1, (wave.peaks[at] ?? 0) * 24)
                  return (
                    <rect
                      key={i}
                      x={i}
                      y={14 - h / 2}
                      width={0.7}
                      height={h}
                      className="fill-emerald-300/70"
                    />
                  )
                })}
              </svg>
            ) : null}
            {layout.placed.map((p) => {
              const line = lineLengths[p.id]
              const clip = film.clips.find((c) => c.id === p.id)
              if (!clip?.narrationUrl || !line) return null
              return (
                <span
                  key={p.id}
                  title="Narration"
                  className="absolute top-0 h-1.5 rounded-sm bg-violet-300/80"
                  style={{ left: pct(p.start), width: pct(line) }}
                />
              )
            })}
          </div>
        ) : null}
        {beats?.url === film.musicUrl
          ? beats.times
              .filter((beat) => beat <= length)
              .map((beat) => (
                <span
                  key={beat}
                  aria-hidden
                  className="pointer-events-none absolute top-3 h-1.5 w-px bg-amber-300/70"
                  style={{ left: pct(beat) }}
                />
              ))
          : null}
        <span
          aria-hidden
          className="pointer-events-none absolute top-4 bottom-0 w-px bg-white"
          style={{ left: pct(time) }}
        />
      </div>

      {clip ? (
        <ClipPanel
          clip={clip}
          number={film.clips.indexOf(clip) + 1}
          isLast={playable.at(-1)?.id === clip.id}
          onChange={(change) => editClip(clip.id, change)}
        />
      ) : null}
      {text ? (
        <TextPanel
          text={text}
          length={length}
          onChange={(change) => editText(text.id, change)}
          onRemove={() => {
            edit((current) => ({
              ...current,
              texts: current.texts.filter((t) => t.id !== text.id),
            }))
            setSelected(null)
          }}
        />
      ) : null}

      <div className="flex flex-col gap-3 border-t border-white/8 pt-3">
        {film.aspect === "9:16" ? (
          <div className="flex flex-col gap-3">
            <ChoiceChips
              label="Made for"
              auto
              options={FILM_PLATFORMS.map((id) => ({
                value: id,
                label: PLATFORM_LABELS[id],
              }))}
              value={film.platform ?? ""}
              onChange={(value) =>
                edit((current) => ({
                  ...current,
                  platform: isFilmPlatform(value) ? value : null,
                }))
              }
            />
            <ToggleRow
              label="Show the app's no-go areas"
              description="Captions already keep clear of them."
              checked={showSafe}
              onChange={setShowSafe}
            />
          </div>
        ) : null}
        <span className="text-sm font-semibold">Colour</span>
        <ChoiceChips
          label="Look"
          options={GRADE_LOOKS.map((look) => ({
            value: look.id,
            label: look.label,
          }))}
          value={
            GRADE_LOOKS.find((look) =>
              (Object.keys(look.grade) as (keyof Grade)[]).every(
                (key) => look.grade[key] === film.grade[key]
              )
            )?.id ?? ""
          }
          onChange={(id) => {
            const look = GRADE_LOOKS.find((l) => l.id === id)
            if (look)
              edit((current) => ({ ...current, grade: { ...look.grade } }))
          }}
        />
        {(
          [
            ["brightness", "Brightness", 50, 150],
            ["contrast", "Contrast", 50, 150],
            ["saturation", "Saturation", 0, 200],
            ["warmth", "Warmth", -100, 100],
          ] as const
        ).map(([key, label, min, max]) => (
          <label key={key} className="flex items-center gap-3 text-sm">
            <span className="w-28 shrink-0 text-muted-foreground">{label}</span>
            <input
              type="range"
              min={min}
              max={max}
              value={Math.round(film.grade[key] * 100)}
              onChange={(event) =>
                edit((current) => ({
                  ...current,
                  grade: parseGrade({
                    ...current.grade,
                    [key]: Number(event.target.value) / 100,
                  }),
                }))
              }
              className="w-full accent-white"
            />
            <span className="w-10 text-right tabular-nums">
              {key === "warmth"
                ? Math.round(film.grade[key] * 100)
                : `${Math.round(film.grade[key] * 100)}%`}
            </span>
          </label>
        ))}
      </div>

      <PipPanel
        items={film.pip ?? []}
        time={time}
        length={length}
        onChange={(pip) => edit((current) => ({ ...current, pip }))}
      />

      <LogoPanel
        logo={film.logo ?? null}
        onChange={(logo) => edit((current) => ({ ...current, logo }))}
      />

      <div className="flex flex-col gap-3 border-t border-white/8 pt-3">
        <span className="text-sm font-semibold">Music mix</span>
        <label className="flex items-center gap-3 text-sm">
          <span className="w-28 shrink-0 text-muted-foreground">
            Music volume
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(film.audio.musicVolume * 100)}
            onChange={(event) =>
              edit((current) => ({
                ...current,
                audio: {
                  ...current.audio,
                  musicVolume: Number(event.target.value) / 100,
                },
              }))
            }
            className="w-full accent-white"
          />
          <span className="w-10 text-right tabular-nums">
            {Math.round(film.audio.musicVolume * 100)}%
          </span>
        </label>
        <label className="flex items-center gap-3 text-sm">
          <span className="w-28 shrink-0 text-muted-foreground">Fade in</span>
          <input
            type="range"
            min={0}
            max={MAX_MUSIC_FADE * 10}
            step={5}
            value={Math.round((film.audio.fadeIn ?? 0) * 10)}
            onChange={(event) =>
              edit((current) => ({
                ...current,
                audio: parseAudioMix({
                  ...current.audio,
                  fadeIn: Number(event.target.value) / 10,
                }),
              }))
            }
            className="w-full accent-white"
          />
          <span className="w-10 text-right tabular-nums">
            {film.audio.fadeIn ?? 0}s
          </span>
        </label>
        <label className="flex items-center gap-3 text-sm">
          <span className="w-28 shrink-0 text-muted-foreground">Fade out</span>
          <input
            type="range"
            min={0}
            max={MAX_MUSIC_FADE * 10}
            step={5}
            value={Math.round((film.audio.fadeOut ?? 0) * 10)}
            onChange={(event) =>
              edit((current) => ({
                ...current,
                audio: parseAudioMix({
                  ...current.audio,
                  fadeOut: Number(event.target.value) / 10,
                }),
              }))
            }
            className="w-full accent-white"
          />
          <span className="w-10 text-right tabular-nums">
            {film.audio.fadeOut ?? 0}s
          </span>
        </label>
        <ToggleRow
          label="Lower the music under narration"
          checked={film.audio.duck}
          onChange={(duck) =>
            edit((current) => ({
              ...current,
              audio: { ...current.audio, duck },
            }))
          }
        />
      </div>
    </section>
  )
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
  placeholder,
}: {
  label: string
  value: number | null
  min: number
  max?: number
  onChange: (value: number | null) => void
  placeholder?: string
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <input
        type="number"
        step={0.1}
        min={min}
        {...(max !== undefined ? { max } : {})}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(event) => {
          const raw = event.target.value
          if (raw === "") return onChange(null)
          const next = Number(raw)
          if (Number.isFinite(next)) onChange(Math.max(min, next))
        }}
        className="h-9 w-28 rounded-md border border-white/10 bg-white/[0.03] px-2 text-sm text-foreground"
      />
    </label>
  )
}

function ClipPanel({
  clip,
  number,
  isLast,
  onChange,
}: {
  clip: FilmClip
  number: number
  isLast: boolean
  onChange: (change: (clip: FilmClip) => FilmClip) => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <span className="text-sm font-semibold">Clip {number}</span>
      <div className="flex flex-wrap gap-3">
        <NumberField
          label="Start at (s)"
          value={clip.trimStart}
          min={0}
          onChange={(value) =>
            onChange((c) => ({ ...c, trimStart: value ?? 0 }))
          }
        />
        <NumberField
          label="End at (s)"
          value={clip.trimEnd}
          min={clip.trimStart + MIN_CLIP_SECONDS}
          placeholder="End"
          onChange={(value) => onChange((c) => ({ ...c, trimEnd: value }))}
        />
      </div>
      {clip.videoUrl ? (
        <div className="flex items-center gap-3 text-sm">
          <label className="flex flex-1 items-center gap-3">
            <span className="w-24 shrink-0 text-muted-foreground">
              Clip sound
            </span>
            <input
              type="range"
              min={0}
              max={MAX_CLIP_VOLUME * 100}
              step={5}
              value={Math.round((clip.volume ?? 1) * 100)}
              onChange={(event) =>
                onChange((c) => ({
                  ...c,
                  volume: clipVolume(Number(event.target.value) / 100),
                }))
              }
              className="w-full accent-white"
            />
            <span className="w-12 text-right tabular-nums">
              {Math.round((clip.volume ?? 1) * 100)}%
            </span>
          </label>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={(clip.volume ?? 1) === 0}
            onClick={() =>
              onChange((c) => ({ ...c, volume: (c.volume ?? 1) === 0 ? 1 : 0 }))
            }
          >
            {(clip.volume ?? 1) === 0 ? (
              <Volume2 aria-hidden />
            ) : (
              <VolumeX aria-hidden />
            )}
            {(clip.volume ?? 1) === 0 ? "Unmute" : "Mute"}
          </Button>
        </div>
      ) : null}
      {clip.videoUrl ? (
        <ChoiceChips
          label="Speed"
          options={SPEEDS.map((speed) => ({
            value: String(speed),
            label: `${speed}×`,
          }))}
          value={String(clip.speed ?? 1)}
          onChange={(value) =>
            onChange((c) => ({
              ...c,
              speed: (SPEEDS as readonly number[]).includes(Number(value))
                ? Number(value)
                : 1,
            }))
          }
        />
      ) : null}
      {isLast ? null : (
        <ChoiceChips
          label="Into the next clip"
          options={[
            { value: "black", label: "Dip to black" },
            { value: "fade", label: "Crossfade" },
            { value: "slide", label: "Slide" },
            { value: "zoom", label: "Zoom" },
            { value: "whip", label: "Whip pan" },
            { value: "cut", label: "Cut" },
          ]}
          value={clip.transition}
          onChange={(value) =>
            onChange((c) => ({
              ...c,
              transition: isTransition(value) ? value : "black",
            }))
          }
        />
      )}
    </div>
  )
}

function TextPanel({
  text,
  length,
  onChange,
  onRemove,
}: {
  text: TextOverlay
  length: number
  onChange: (change: (text: TextOverlay) => TextOverlay) => void
  onRemove: () => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">Caption</span>
        <Button variant="ghost" size="sm" onClick={onRemove}>
          <Trash2 aria-hidden />
          Remove
        </Button>
      </div>
      <input
        aria-label="Caption text"
        value={text.text}
        maxLength={TEXT_MAX}
        onChange={(event) =>
          onChange((t) => ({ ...t, text: event.target.value }))
        }
        className="h-9 rounded-md border border-white/10 bg-white/[0.03] px-2 text-sm"
      />
      <div className="flex flex-wrap gap-3">
        <NumberField
          label="From (s)"
          value={text.start}
          min={0}
          max={length}
          onChange={(value) =>
            onChange((t) => {
              const start = value ?? 0
              return { ...t, start, end: Math.max(t.end, start + 0.5) }
            })
          }
        />
        <NumberField
          label="To (s)"
          value={text.end}
          min={text.start + 0.1}
          onChange={(value) =>
            onChange((t) => ({ ...t, end: value ?? t.start + 2.5 }))
          }
        />
      </div>
      <ChoiceChips
        label="Where"
        options={[
          { value: "top", label: "Top" },
          { value: "center", label: "Middle" },
          { value: "bottom", label: "Bottom" },
        ]}
        value={text.position}
        onChange={(value) =>
          onChange((t) => ({
            ...t,
            position: value as TextOverlay["position"],
          }))
        }
      />
      <ChoiceChips
        label="Look"
        options={[
          { value: "caption", label: "Caption" },
          { value: "title", label: "Big title" },
          { value: "label", label: "Label" },
          { value: "words", label: "Word by word" },
        ]}
        value={text.style}
        onChange={(value) =>
          onChange((t) => ({ ...t, style: value as TextOverlay["style"] }))
        }
      />
      <ChoiceChips
        label="Colour"
        options={[
          { value: "white", label: "White" },
          { value: "yellow", label: "Yellow" },
          { value: "red", label: "Red" },
          { value: "cyan", label: "Cyan" },
          { value: "black", label: "Black" },
        ]}
        value={text.color ?? "white"}
        onChange={(value) =>
          onChange((t) => {
            const { color: _old, ...rest } = t
            void _old
            return value in TEXT_COLORS && value !== "white"
              ? { ...rest, color: value as TextColor }
              : rest
          })
        }
      />
      <ChoiceChips
        label="Font"
        options={[
          { value: "sans", label: "Clean" },
          { value: "serif", label: "Classic" },
          { value: "rounded", label: "Rounded" },
          { value: "condensed", label: "Bold condensed" },
          { value: "mono", label: "Typewriter" },
        ]}
        value={text.font ?? "sans"}
        onChange={(value) =>
          onChange((t) => {
            const { font: _old, ...rest } = t
            void _old
            return value in TEXT_FONTS && value !== "sans"
              ? { ...rest, font: value as TextFont }
              : rest
          })
        }
      />
      <ChoiceChips
        label="Entrance"
        options={[
          { value: "none", label: "None" },
          { value: "pop", label: "Pop" },
          { value: "fade", label: "Fade" },
          { value: "rise", label: "Rise" },
        ]}
        value={text.animation ?? "none"}
        onChange={(value) =>
          onChange((t) => {
            const { animation: _old, ...rest } = t
            void _old
            return (TEXT_ANIMATIONS as readonly string[]).includes(value) &&
              value !== "none"
              ? { ...rest, animation: value as TextAnimation }
              : rest
          })
        }
      />
    </div>
  )
}

/** The film's brand logo (decision 13.129): picture, corner, size, opacity. */
function LogoPanel({
  logo,
  onChange,
}: {
  logo: Logo | null
  onChange: (logo: Logo | null) => void
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-white/8 pt-3">
      <span className="text-sm font-semibold">Logo</span>
      <SingleAssetField
        label="Your logo"
        kind="image"
        hint="A PNG with a transparent background looks best"
        value={
          logo ? { id: `logo:${logo.url}`, url: logo.url, kind: "image" } : null
        }
        onChange={(next) =>
          onChange(next ? { ...DEFAULT_LOGO, ...logo, url: next.url } : null)
        }
      />
      {logo ? (
        <>
          <ChoiceChips
            label="Corner"
            options={[
              { value: "top-left", label: "Top left" },
              { value: "top-right", label: "Top right" },
              { value: "bottom-left", label: "Bottom left" },
              { value: "bottom-right", label: "Bottom right" },
            ]}
            value={logo.corner}
            onChange={(corner) => onChange(parseLogo({ ...logo, corner }))}
          />
          <label className="flex items-center gap-3 text-sm">
            <span className="w-28 shrink-0 text-muted-foreground">Size</span>
            <input
              type="range"
              min={8}
              max={30}
              value={Math.round(logo.size * 100)}
              onChange={(event) =>
                onChange(
                  parseLogo({ ...logo, size: Number(event.target.value) / 100 })
                )
              }
              className="w-full accent-white"
            />
            <span className="w-10 text-right tabular-nums">
              {Math.round(logo.size * 100)}%
            </span>
          </label>
          <label className="flex items-center gap-3 text-sm">
            <span className="w-28 shrink-0 text-muted-foreground">Opacity</span>
            <input
              type="range"
              min={20}
              max={100}
              value={Math.round(logo.opacity * 100)}
              onChange={(event) =>
                onChange(
                  parseLogo({
                    ...logo,
                    opacity: Number(event.target.value) / 100,
                  })
                )
              }
              className="w-full accent-white"
            />
            <span className="w-10 text-right tabular-nums">
              {Math.round(logo.opacity * 100)}%
            </span>
          </label>
        </>
      ) : (
        <span className="text-xs text-muted-foreground">
          Put your brand on every frame. On TikTok, Reels and Shorts it keeps
          clear of the app&apos;s buttons.
        </span>
      )}
    </div>
  )
}
