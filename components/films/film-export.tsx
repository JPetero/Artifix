"use client"

import { useRef, useState } from "react"
import { Download, Loader2, Upload, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  canSaveExport,
  EXPORT_SIZES,
  exportExtension,
  exportFileName,
  pickExportType,
} from "@/lib/films/export"
import type { Film } from "@/lib/films/model"
import { formatTime, isPlayable } from "@/lib/films/timeline"
import { setWebmDuration } from "@/lib/films/webm-duration"
import { uploadAsset } from "@/lib/studio/uploads"

import { Compositor } from "./compositor"

type Done = { url: string; name: string; file: File }

/**
 * Exports the film as one video (decisions 13.82, 13.93): the timeline
 * compositor that draws the preview plays the film once into an offscreen
 * canvas (trims, fades and captions included) with the clip sound,
 * narration and ducked music mixed for the recorder only, and
 * MediaRecorder saves it. It takes as long as the film plays. The result
 * downloads, or an MP4 saves to the user's library like an upload.
 */
export function FilmExport({ film }: { film: Film }) {
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [saved, setSaved] = useState<"saving" | "saved" | null>(null)
  const abort = useRef<AbortController | null>(null)
  const clips = film.clips.filter(isPlayable)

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
      speakers: false,
      ...EXPORT_SIZES[film.aspect],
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
        videoBitsPerSecond: 6_000_000,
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
      </p>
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
        <Button
          variant="outline"
          onClick={() => void run()}
          disabled={!clips.length}
        >
          <Download aria-hidden />
          Export film
        </Button>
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
