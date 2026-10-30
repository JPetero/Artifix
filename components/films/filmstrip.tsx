"use client"

import { useEffect, useState } from "react"

import { stripInRange, stripTimes } from "@/lib/films/timeline"

/**
 * Track filmstrips (decision 13.104): frames sampled from a clip's video
 * once per URL in this tab, one video at a time, as small JPEGs. Trimming
 * shows the frames inside the kept part, so nothing is sampled again.
 */
type Strip = { times: number[]; images: string[] }

const strips = new Map<string, Promise<Strip | null>>()
let queue: Promise<unknown> = Promise.resolve()

const HEIGHT = 72

function once(target: EventTarget, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      target.removeEventListener(name, done)
      target.removeEventListener("error", fail)
      resolve()
    }
    const fail = () => {
      target.removeEventListener(name, done)
      target.removeEventListener("error", fail)
      reject(new Error("The video could not be read."))
    }
    target.addEventListener(name, done)
    target.addEventListener("error", fail)
  })
}

async function sample(url: string): Promise<Strip | null> {
  const video = document.createElement("video")
  video.crossOrigin = "anonymous"
  video.muted = true
  video.preload = "auto"
  video.playsInline = true
  try {
    const loaded = once(video, "loadeddata")
    video.src = url
    await loaded
    const times = stripTimes(video.duration)
    if (!times.length || !video.videoWidth) return null
    const canvas = document.createElement("canvas")
    canvas.height = HEIGHT
    canvas.width = Math.round((video.videoWidth / video.videoHeight) * HEIGHT)
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    const images: string[] = []
    for (const time of times) {
      const seeked = once(video, "seeked")
      video.currentTime = time
      await seeked
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      images.push(canvas.toDataURL("image/jpeg", 0.6))
    }
    return { times, images }
  } catch {
    return null
  } finally {
    video.removeAttribute("src")
    video.load()
  }
}

function stripFor(url: string): Promise<Strip | null> {
  let strip = strips.get(url)
  if (!strip) {
    strip = queue.then(() => sample(url))
    queue = strip
    strips.set(url, strip)
  }
  return strip
}

/** The frames of a clip's kept part, side by side; nothing until sampled. */
export function ClipStrip({
  url,
  from,
  to,
}: {
  url: string
  from: number
  to: number
}) {
  const [strip, setStrip] = useState<{ url: string; strip: Strip } | null>(null)
  useEffect(() => {
    let live = true
    void stripFor(url).then((result) => {
      if (live && result) setStrip({ url, strip: result })
    })
    return () => {
      live = false
    }
  }, [url])
  if (strip?.url !== url) return null
  const shown = stripInRange(strip.strip.times, from, to)
  return (
    <span aria-hidden className="absolute inset-0 flex">
      {shown.map((i) => (
        <span
          key={i}
          className="h-full min-w-0 flex-1 bg-cover bg-center"
          style={{ backgroundImage: `url("${strip.strip.images[i]}")` }}
        />
      ))}
    </span>
  )
}
