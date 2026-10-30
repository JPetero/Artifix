"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Check, Loader2, Mic, Square, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { encodeWav, trimSilence } from "@/lib/films/wav"
import { uploadAsset } from "@/lib/studio/uploads"

/** Longest take, seconds. */
const MAX_SECONDS = 60
/** The voiceover's sample rate: clear speech, small files (48 KB/s). */
const RATE = 24_000

type Take = { url: string; file: File; seconds: number }

const noSubscription = () => () => {}
const canRecord = () =>
  typeof MediaRecorder !== "undefined" &&
  Boolean(navigator.mediaDevices?.getUserMedia)

/**
 * Record your own voiceover for a clip (decision 13.127): the microphone
 * records a take, it is mixed to mono, trimmed of the silence around the
 * voice and saved as WAV; play it back, then keep it as the clip's
 * narration or record again. Free, in the browser.
 */
export function VoiceRecorder({ onUse }: { onUse: (url: string) => void }) {
  const [state, setState] = useState<
    "idle" | "recording" | "working" | "review" | "saving"
  >("idle")
  const [seconds, setSeconds] = useState(0)
  const [take, setTake] = useState<Take | null>(null)
  const [error, setError] = useState<string | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timer.current) window.clearInterval(timer.current)
      recorder.current?.stream.getTracks().forEach((t) => t.stop())
    },
    []
  )

  // Known only in the browser; the server renders nothing (no mismatch).
  const supported = useSyncExternalStore(noSubscription, canRecord, () => false)
  if (!supported) return null

  const finish = async (chunks: Blob[], type: string) => {
    setState("working")
    try {
      const recorded = await new Blob(chunks, { type }).arrayBuffer()
      const context = new AudioContext()
      const decoded = await context.decodeAudioData(recorded)
      void context.close()
      // Mono at RATE through the browser's own resampler.
      const offline = new OfflineAudioContext(
        1,
        Math.max(1, Math.ceil(decoded.duration * RATE)),
        RATE
      )
      const source = offline.createBufferSource()
      source.buffer = decoded
      source.connect(offline.destination)
      source.start()
      const mono = (await offline.startRendering()).getChannelData(0)
      const voice = trimSilence(mono, RATE)
      if (!voice.length) {
        setError("No voice was heard. Check the microphone and try again.")
        setState("idle")
        return
      }
      const file = new File([encodeWav(voice, RATE)], "voiceover.wav", {
        type: "audio/wav",
      })
      if (take) URL.revokeObjectURL(take.url)
      setTake({
        url: URL.createObjectURL(file),
        file,
        seconds: Math.round((voice.length / RATE) * 10) / 10,
      })
      setState("review")
    } catch {
      setError("The recording could not be read. Try again.")
      setState("idle")
    }
  }

  const start = async () => {
    setError(null)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
    } catch {
      setError("Allow the microphone for this site to record a voiceover.")
      return
    }
    const chunks: Blob[] = []
    const media = new MediaRecorder(stream)
    recorder.current = media
    media.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data)
    }
    media.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      if (timer.current) window.clearInterval(timer.current)
      void finish(chunks, media.mimeType)
    }
    media.start(250)
    setSeconds(0)
    setState("recording")
    const began = Date.now()
    timer.current = window.setInterval(() => {
      const now = (Date.now() - began) / 1000
      setSeconds(Math.floor(now))
      if (now >= MAX_SECONDS) media.stop()
    }, 250)
  }

  const use = async () => {
    if (!take) return
    setState("saving")
    setError(null)
    try {
      const item = await uploadAsset(take.file)
      onUse(item.src)
      URL.revokeObjectURL(take.url)
      setTake(null)
      setState("idle")
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the take."
      )
      setState("review")
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {state === "recording" ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => recorder.current?.stop()}
          >
            <Square aria-hidden className="fill-current text-[#ff6b6b]" />
            Stop ({seconds}s)
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={state === "working" || state === "saving"}
            onClick={() => void start()}
          >
            <Mic aria-hidden />
            {take ? "Record again" : "Record your voice"}
          </Button>
        )}
        <span
          role="status"
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          {state === "recording" ? (
            <>
              <span
                aria-hidden
                className="size-2 animate-pulse rounded-full bg-[#ff6b6b]"
              />
              Recording… up to {MAX_SECONDS}s
            </>
          ) : state === "working" ? (
            <>
              <Loader2 aria-hidden className="size-3.5 animate-spin" />
              Preparing the take…
            </>
          ) : state === "idle" ? (
            "Free · your microphone"
          ) : null}
        </span>
      </div>
      {take && (state === "review" || state === "saving") ? (
        <div className="flex flex-wrap items-center gap-2">
          <audio src={take.url} controls className="h-9 flex-1" />
          <span className="text-xs text-muted-foreground tabular-nums">
            {take.seconds}s
          </span>
          <Button
            size="sm"
            onClick={() => void use()}
            disabled={state === "saving"}
          >
            {state === "saving" ? (
              <Loader2 aria-hidden className="animate-spin" />
            ) : (
              <Check aria-hidden />
            )}
            Use this take
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Discard the take"
            onClick={() => {
              URL.revokeObjectURL(take.url)
              setTake(null)
              setState("idle")
            }}
          >
            <X aria-hidden />
          </Button>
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
