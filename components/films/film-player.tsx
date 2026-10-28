"use client"

import { useEffect, useRef, useState } from "react"
import { Pause, Play, SkipBack } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { FilmAspect, FilmClip } from "@/lib/films/model"

const ASPECT_CLASS: Record<FilmAspect, string> = {
  "16:9": "aspect-video",
  "9:16": "aspect-[9/16] max-h-[70vh]",
  "1:1": "aspect-square max-h-[70vh]",
}

/**
 * Plays a film's finished clips back to back (decision 13.76): one video
 * element whose source moves to the next clip when one ends. Nothing
 * autoplays; reduced motion changes nothing here because play is the user's.
 */
export function FilmPlayer({
  clips,
  aspect,
  musicUrl = null,
}: {
  clips: readonly FilmClip[]
  aspect: FilmAspect
  /** Played under the whole film, quieter than the narration. */
  musicUrl?: string | null
}) {
  const video = useRef<HTMLVideoElement>(null)
  const voice = useRef<HTMLAudioElement>(null)
  const music = useRef<HTMLAudioElement>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  // Clips can be removed while the player sits on a later one.
  const at = index < clips.length ? index : 0
  const current = clips[at]

  useEffect(() => {
    const element = video.current
    if (!element || !playing) return
    void element.play().catch(() => setPlaying(false))
    const line = voice.current
    if (line?.src) {
      line.currentTime = 0
      void line.play().catch(() => null)
    }
  }, [at, playing])

  useEffect(() => {
    const track = music.current
    if (!track) return
    track.volume = 0.35
    if (playing) void track.play().catch(() => null)
    else track.pause()
  }, [playing])

  if (!current?.videoUrl)
    return (
      <div
        className={`flex w-full items-center justify-center rounded-xl bg-white/[0.03] p-6 text-center text-sm text-muted-foreground ${ASPECT_CLASS[aspect]}`}
      >
        Finished clips play here, one after another.
      </div>
    )

  const toggle = () => {
    const element = video.current
    if (!element) return
    if (element.paused) {
      setPlaying(true)
      void element.play().catch(() => setPlaying(false))
    } else {
      element.pause()
      voice.current?.pause()
      setPlaying(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {current.narrationUrl ? (
        <audio
          ref={voice}
          key={`voice-${current.id}`}
          src={current.narrationUrl}
          preload="auto"
        />
      ) : null}
      {musicUrl ? (
        <audio ref={music} src={musicUrl} preload="auto" loop />
      ) : null}
      <video
        ref={video}
        key={current.id}
        src={current.videoUrl}
        playsInline
        preload="auto"
        className={`mx-auto w-full rounded-xl bg-black object-contain ${ASPECT_CLASS[aspect]}`}
        onEnded={() => {
          if (at + 1 < clips.length) setIndex(at + 1)
          else {
            setPlaying(false)
            setIndex(0)
            if (music.current) music.current.currentTime = 0
          }
        }}
      />
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={toggle}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          {playing ? "Pause" : "Play film"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label="Back to the first clip"
          onClick={() => {
            setIndex(0)
            if (video.current) video.current.currentTime = 0
          }}
        >
          <SkipBack aria-hidden />
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          Clip {at + 1} of {clips.length}
        </span>
      </div>
    </div>
  )
}
