"use client"

import { useRef, useState } from "react"
import { Download, Loader2, Upload, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  clipFade,
  containRect,
  EXPORT_SIZES,
  exportFileName,
  MUSIC_GAIN,
  canSaveExport,
  pickExportType,
} from "@/lib/films/export"
import type { FilmAspect, FilmClip } from "@/lib/films/model"
import { uploadAsset } from "@/lib/studio/uploads"

type Done = { url: string; name: string; file: File }

function loadMedia<T extends HTMLMediaElement>(
  element: T,
  src: string,
  signal: AbortSignal
): Promise<T> {
  return new Promise((resolve, reject) => {
    element.crossOrigin = "anonymous"
    element.preload = "auto"
    element.src = src
    element.oncanplaythrough = () => resolve(element)
    element.onerror = () => reject(new Error("A clip could not be loaded."))
    signal.addEventListener("abort", () =>
      reject(new DOMException("Canceled", "AbortError"))
    )
    element.load()
  })
}

/**
 * Exports the film as one video (decision 13.82): each finished clip plays
 * into a canvas in order, its narration and the music mix into one track,
 * and MediaRecorder records both. It takes as long as the film plays. The
 * result downloads, or saves to the user's library like an upload.
 */
export function FilmExport({
  clips,
  aspect,
  musicUrl,
  title,
}: {
  clips: readonly FilmClip[]
  aspect: FilmAspect
  musicUrl: string | null
  title: string
}) {
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [saved, setSaved] = useState<"saving" | "saved" | null>(null)
  const abort = useRef<AbortController | null>(null)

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
    const { signal } = controller
    const size = EXPORT_SIZES[aspect]
    const canvas = document.createElement("canvas")
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext("2d")!
    const audio = new AudioContext()
    const mix = audio.createMediaStreamDestination()
    const stream = new MediaStream([
      ...canvas.captureStream(30).getVideoTracks(),
      ...mix.stream.getAudioTracks(),
    ])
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
    let frame = 0
    const music = musicUrl ? new Audio() : null
    try {
      if (music) {
        await loadMedia(music, musicUrl!, signal)
        music.loop = true
        const gain = audio.createGain()
        gain.gain.value = MUSIC_GAIN
        audio.createMediaElementSource(music).connect(gain).connect(mix)
      }
      context.fillStyle = "#000"
      context.fillRect(0, 0, size.width, size.height)
      recorder.start(1000)
      if (music) void music.play()
      for (const [index, clip] of clips.entries()) {
        if (signal.aborted) break
        setProgress(`Recording clip ${index + 1} of ${clips.length}…`)
        const video = await loadMedia(
          document.createElement("video"),
          clip.videoUrl!,
          signal
        )
        video.playsInline = true
        // The clip's own sound fades with its picture at the joins (13.85).
        const clipGain = audio.createGain()
        audio.createMediaElementSource(video).connect(clipGain).connect(mix)
        const voice = clip.narrationUrl
          ? await loadMedia(new Audio(), clip.narrationUrl, signal)
          : null
        if (voice) audio.createMediaElementSource(voice).connect(mix)
        const draw = () => {
          context.fillStyle = "#000"
          context.fillRect(0, 0, size.width, size.height)
          const rect = containRect(
            { width: video.videoWidth, height: video.videoHeight },
            size
          )
          const level = clipFade(video.currentTime, video.duration)
          clipGain.gain.value = level
          context.globalAlpha = level
          context.drawImage(video, rect.x, rect.y, rect.width, rect.height)
          context.globalAlpha = 1
          frame = requestAnimationFrame(draw)
        }
        const ended = new Promise<void>((resolve, reject) => {
          video.onended = () => resolve()
          signal.addEventListener("abort", () =>
            reject(new DOMException("Canceled", "AbortError"))
          )
        })
        await video.play()
        if (voice) void voice.play()
        draw()
        await ended
        cancelAnimationFrame(frame)
        voice?.pause()
      }
      recorder.stop()
      await stopped
      if (signal.aborted) return
      const blob = new Blob(chunks, { type: type.split(";")[0] })
      const name = exportFileName(title, type)
      setDone({
        url: URL.createObjectURL(blob),
        name,
        file: new File([blob], name, { type: blob.type }),
      })
    } catch (caught) {
      if (!signal.aborted)
        setError(
          caught instanceof Error ? caught.message : "The export failed."
        )
      if (recorder.state !== "inactive") recorder.stop()
    } finally {
      cancelAnimationFrame(frame)
      music?.pause()
      void audio.close()
      stream.getTracks().forEach((track) => track.stop())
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
        Records the finished clips with narration and music into one file, in
        your browser. It takes as long as the film plays. Keep this tab open.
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
