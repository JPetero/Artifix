"use client"

import { useRef, useState } from "react"
import { Cpu, Download, Loader2, Upload, X } from "lucide-react"

import { ChoiceChips } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import {
  canSaveExport,
  browserCanExport,
  exportBitrate,
  EXPORT_QUALITIES,
  exportSize,
  type ExportQuality,
  exportExtension,
  exportFileName,
  pickExportType,
} from "@/lib/films/export"
import type { Film } from "@/lib/films/model"
import { formatTime, isPlayable } from "@/lib/films/timeline"
import { setWebmDuration } from "@/lib/films/webm-duration"
import { runFilmRender } from "@/lib/engines/comfy-browser"
import { safeZone } from "@/lib/films/platforms"
import {
  captionFrames,
  overlaySegments,
  renderFiles,
  renderSpec,
} from "@/lib/films/render-spec"
import { uploadAsset } from "@/lib/studio/uploads"

import { Compositor, drawLogo, drawText, loadImage } from "./compositor"

type Done = { url: string; name: string; file: File }

/** A picture's or video's own size, read in the browser. */
async function mediaSize(
  url: string,
  kind: "video" | "image"
): Promise<{ width: number; height: number }> {
  if (kind === "image") {
    const image = await loadImage(url)
    return { width: image.naturalWidth, height: image.naturalHeight }
  }
  const video = document.createElement("video")
  video.crossOrigin = "anonymous"
  video.preload = "metadata"
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve()
    video.onerror = () => reject(new Error("The video could not be read."))
    video.src = url
  })
  const size = { width: video.videoWidth, height: video.videoHeight }
  video.removeAttribute("src")
  return size
}

/**
 * Exports the film as one video (decisions 13.82, 13.93): the timeline
 * compositor that draws the preview plays the film once into an offscreen
 * canvas (trims, fades and captions included) with the clip sound,
 * narration and ducked music mixed for the recorder only, and
 * MediaRecorder saves it. It takes as long as the film plays. The result
 * downloads, or an MP4 saves to the user's library like an upload.
 */
export function FilmExport({
  film,
  engineBase,
}: {
  film: Film
  /** The user's ComfyUI when "Your PC" is the engine (13.106), else null. */
  engineBase: string | null
}) {
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [saved, setSaved] = useState<"saving" | "saved" | null>(null)
  const abort = useRef<AbortController | null>(null)
  const clips = film.clips.filter(isPlayable)
  // The export size (13.128); the browser records up to 1080p.
  const [quality, setQuality] = useState<ExportQuality>("1080p")
  const browserQuality: ExportQuality = browserCanExport(quality)
    ? quality
    : "1080p"

  const supported =
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function"

  const run = async () => {
    const type = pickExportType((t) => MediaRecorder.isTypeSupported(t))
    if (!type) {
      setError("This browser cannot record video. Try Chrome or Edge.")
      return
    }
    if (done) URL.revokeObjectURL(done.url)
    setDone(null)
    setSaved(null)
    setError(null)
    const controller = new AbortController()
    abort.current = controller
    const compositor = new Compositor(document.createElement("canvas"), {
      clips,
      texts: film.texts,
      audio: film.audio,
      musicUrl: film.musicUrl,
      grade: film.grade,
      platform: film.platform,
      logo: film.logo ?? null,
      pip: film.pip ?? [],
      speakers: false,
      ...exportSize(film.aspect, browserQuality),
    })
    let stream: MediaStream | null = null
    try {
      setProgress("Loading clips…")
      await compositor.load()
      if (controller.signal.aborted) return
      stream = compositor.stream(30)
      const chunks: Blob[] = []
      const recorder = new MediaRecorder(stream, {
        mimeType: type,
        videoBitsPerSecond: exportBitrate(browserQuality),
      })
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
      })
      const finished = new Promise<void>((resolve) => {
        compositor.onEnd = () => resolve()
        controller.signal.addEventListener("abort", () => resolve())
      })
      compositor.onTime = (t) =>
        setProgress(
          `Recording ${formatTime(t)} of ${formatTime(compositor.total)}…`
        )
      compositor.seek(0)
      recorder.start(1000)
      compositor.play(0)
      await finished
      recorder.stop()
      await stopped
      if (controller.signal.aborted) return
      const recorded = new Blob(chunks, { type: type.split(";")[0] })
      // WebM from MediaRecorder has no duration: write it (13.105).
      const blob =
        exportExtension(type) === "webm"
          ? new Blob(
              [
                setWebmDuration(
                  new Uint8Array(await recorded.arrayBuffer()),
                  compositor.total * 1000
                ),
              ],
              { type: recorded.type }
            )
          : recorded
      const name = exportFileName(
        film.platform ? `${film.title} ${film.platform}` : film.title,
        type
      )
      setDone({
        url: URL.createObjectURL(blob),
        name,
        file: new File([blob], name, { type: blob.type }),
      })
    } catch (caught) {
      if (!controller.signal.aborted)
        setError(
          caught instanceof Error ? caught.message : "The export failed."
        )
    } finally {
      compositor.destroy()
      stream?.getTracks().forEach((track) => track.stop())
      if (abort.current === controller) abort.current = null
      setProgress(null)
    }
  }

  // Full quality on the user's engine (13.106): the same timeline, rendered
  // by FFmpeg there. Captions are drawn here so they match the preview.
  const runOnEngine = async () => {
    if (!engineBase) return
    if (done) URL.revokeObjectURL(done.url)
    setDone(null)
    setSaved(null)
    setError(null)
    const controller = new AbortController()
    abort.current = controller
    const size = exportSize(film.aspect, quality)
    const compositor = new Compositor(document.createElement("canvas"), {
      clips,
      texts: film.texts,
      audio: film.audio,
      musicUrl: film.musicUrl,
      grade: film.grade,
      platform: film.platform,
      logo: film.logo ?? null,
      pip: film.pip ?? [],
      speakers: false,
      ...size,
    })
    try {
      setProgress("Reading the clips…")
      await compositor.load()
      const lengths = compositor.videoLengths
      const total = compositor.total
      compositor.destroy()
      setProgress("Drawing the captions…")
      const canvas = document.createElement("canvas")
      canvas.width = size.width
      canvas.height = size.height
      const ctx = canvas.getContext("2d")
      if (!ctx) throw new Error("This browser cannot draw the captions.")
      const zone = safeZone(film.platform ?? null)
      // Picture in picture (13.134): each item's media size for its box.
      const pips = (
        await Promise.all(
          (film.pip ?? []).map(async (item) => {
            const media = await mediaSize(item.url, item.kind).catch(() => null)
            return media ? { item, media } : null
          })
        )
      ).filter((pip) => pip !== null)
      const captions: { blob: Blob; start: number; end: number }[] = []
      // One overlay image per stretch where what shows stays the same
      // (13.132): the logo (13.129) and every caption frame on screen,
      // drawn together; the same stretch looks share one image.
      const logo = film.logo
        ? await loadImage(film.logo.url).catch(() => null)
        : null
      const drawn = new Map<string, Blob>()
      for (const segment of overlaySegments(
        captionFrames(film.texts),
        total,
        Boolean(logo)
      )) {
        let blob = drawn.get(segment.key)
        if (!blob) {
          ctx.clearRect(0, 0, canvas.width, canvas.height)
          if (logo && film.logo) drawLogo(ctx, logo, film.logo, zone)
          for (const frame of segment.frames)
            drawText(ctx, frame.text, zone, frame.at)
          const made = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/png")
          )
          if (!made) throw new Error("This browser cannot draw the captions.")
          blob = made
          drawn.set(segment.key, blob)
        }
        captions.push({ blob, start: segment.start, end: segment.end })
      }
      const file = await runFilmRender(
        engineBase,
        {
          urls: renderFiles(clips, film.musicUrl, film.pip ?? []),
          captions,
          build: (name, files) =>
            renderSpec({
              clips,
              videoLengths: lengths,
              ...size,
              audio: film.audio,
              musicUrl: film.musicUrl,
              grade: film.grade,
              name,
              captions: files,
              pips,
              zone,
            }),
        },
        {
          signal: controller.signal,
          onProgress: (step) =>
            setProgress(
              step.step === "sending"
                ? `Sending to your PC (${step.done} of ${step.total})…`
                : step.step === "rendering"
                  ? "Your PC is rendering the film…"
                  : "Bringing it back…"
            ),
        }
      )
      const name = exportFileName(
        film.platform ? `${film.title} ${film.platform}` : film.title,
        "video/mp4"
      )
      setDone({
        url: URL.createObjectURL(file),
        name,
        file: new File([file], name, { type: "video/mp4" }),
      })
    } catch (caught) {
      if (!controller.signal.aborted)
        setError(
          caught instanceof Error ? caught.message : "The render failed."
        )
    } finally {
      compositor.destroy()
      if (abort.current === controller) abort.current = null
      setProgress(null)
    }
  }

  const save = async () => {
    if (!done) return
    setSaved("saving")
    setError(null)
    try {
      await uploadAsset(done.file)
      setSaved("saved")
    } catch (caught) {
      setSaved(null)
      setError(
        caught instanceof Error ? caught.message : "Could not save the film."
      )
    }
  }

  if (!supported) return null
  return (
    <div className="flex flex-col gap-2 border-t border-white/8 pt-3">
      <span className="text-sm font-semibold">Export as one video</span>
      <p className="text-xs text-muted-foreground">
        Records the timeline (trims, fades, captions, narration and music) into
        one file, in your browser. It takes as long as the film plays. Keep this
        tab open.
        {engineBase
          ? " Full quality on your PC renders it with FFmpeg on your engine instead: exact frames, levelled sound, a proper MP4."
          : ""}
      </p>
      <ChoiceChips
        label="Size"
        options={EXPORT_QUALITIES.filter(
          (q) => engineBase || browserCanExport(q)
        ).map((q) => ({
          value: q,
          label: q === "4k" ? "4K (your PC)" : q,
        }))}
        value={quality}
        onChange={(value) =>
          setQuality(
            (EXPORT_QUALITIES as readonly string[]).includes(value)
              ? (value as ExportQuality)
              : "1080p"
          )
        }
      />
      <span className="text-xs text-muted-foreground">
        {quality === "720p"
          ? "Fastest and smallest; good for phones and slow connections."
          : quality === "1080p"
            ? "Sharp on every phone and most screens."
            : "Sharpest; full-quality export on your PC only, and slower."}
      </span>
      {progress ? (
        <div className="flex flex-wrap items-center gap-2">
          <Loader2 aria-hidden className="size-4 animate-spin" />
          <span role="status" className="text-xs">
            {progress}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => abort.current?.abort()}
          >
            <X aria-hidden />
            Cancel
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => void run()}
            disabled={!clips.length || !browserCanExport(quality)}
          >
            <Download aria-hidden />
            Export film
          </Button>
          {engineBase ? (
            <Button
              variant="outline"
              onClick={() => void runOnEngine()}
              disabled={!clips.length}
            >
              <Cpu aria-hidden />
              Full quality on your PC
            </Button>
          ) : null}
        </div>
      )}
      {done ? (
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={done.url}
            download={done.name}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-sm font-medium text-[rgb(11,11,11)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Download aria-hidden className="size-4" />
            Download {done.name}
          </a>
          {canSaveExport(done.file.type) ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void save()}
              disabled={saved !== null}
            >
              <Upload aria-hidden />
              {saved === "saved"
                ? "Saved to your library"
                : saved === "saving"
                  ? "Saving…"
                  : "Save to library"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
