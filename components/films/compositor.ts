"use client"

import {
  framesAt,
  layoutTimeline,
  musicGainAt,
  narrationSpans,
  textsAt,
  type AudioMix,
  type FrameMotion,
  type Logo,
  logoRect,
  type PipItem,
  pipRect,
  spokenWord,
  textMotion,
  spokenColor,
  TEXT_COLORS,
  TEXT_FONTS,
  type Placed,
  type TextOverlay,
  type TimelineClip,
  gradeFilter,
  isPlayable,
  isStill,
  warmthWash,
  type Grade,
  stillTransform,
} from "@/lib/films/timeline"
import { containRect } from "@/lib/films/export"
import {
  safeZone,
  type FilmPlatform,
  type SafeZone,
} from "@/lib/films/platforms"

/**
 * The Video Studio compositor (decision 13.93): one renderer for the
 * preview and the export, so what plays is what exports. Each clip has its
 * own video element; at film time t the canvas draws the clips framesAt(t)
 * names (a fading clip over the next one), then the captions textsAt(t).
 * Clip sound, narration lines and the music go through Web Audio, with the
 * music ducked under narration. For export, the canvas and the mix are also
 * offered as one MediaStream.
 */

/** A clip's media: its video, or its frame played as a still (13.95). */
type Source = {
  clip: TimelineClip
  video: HTMLVideoElement | null
  image: HTMLImageElement | null
  voice: HTMLAudioElement | null
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("A frame could not be loaded."))
    image.src = src
  })
}

const DRIFT = 0.25

function waitFor(element: HTMLMediaElement, src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    element.crossOrigin = "anonymous"
    element.preload = "auto"
    element.onloadedmetadata = () => resolve()
    element.onerror = () => reject(new Error("A clip could not be loaded."))
    element.src = src
    element.load()
  })
}

export type CompositorInput = {
  clips: readonly TimelineClip[]
  texts: readonly TextOverlay[]
  audio: AudioMix
  musicUrl: string | null
  width: number
  height: number
  /** The app the film is made for: captions keep to its safe area. */
  platform?: FilmPlatform | null
  /** The colour grade applied to the clips (not the captions). */
  grade?: Grade
  /** False for export: the mix goes to the recorder only, not the speakers. */
  speakers?: boolean
  /** A brand logo on every frame (13.129). */
  logo?: Logo | null
  /** Picture-in-picture items (13.134). */
  pip?: readonly PipItem[]
}

type PipSource = {
  item: PipItem
  video: HTMLVideoElement | null
  image: HTMLImageElement | null
}

export class Compositor {
  readonly canvas: HTMLCanvasElement
  private logoImage: HTMLImageElement | null = null
  private pips: PipSource[] = []
  private ctx: CanvasRenderingContext2D
  private input: CompositorInput
  private sources = new Map<string, Source>()
  private music: HTMLAudioElement | null = null
  private audio: AudioContext | null = null
  private musicGain: GainNode | null = null
  private out: MediaStreamAudioDestinationNode | null = null
  private placed: Placed[] = []
  private spans: { start: number; end: number }[] = []
  private frame = 0
  private origin = 0
  private from = 0
  private playing = false
  total = 0
  /** Real lengths after load: each clip's video and narration line (s). */
  videoLengths: Record<string, number> = {}
  lineLengths: Record<string, number> = {}
  onTime: ((t: number) => void) | null = null
  onEnd: (() => void) | null = null

  constructor(canvas: HTMLCanvasElement, input: CompositorInput) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")!
    this.input = input
    canvas.width = input.width
    canvas.height = input.height
  }

  /** Loads every clip's video and audio; real lengths refine the layout. */
  async load(): Promise<void> {
    const lengths: Record<string, number> = {}
    const lines: Record<string, number> = {}
    await Promise.all(
      this.input.clips.filter(isPlayable).map(async (clip) => {
        let video: HTMLVideoElement | null = null
        let image: HTMLImageElement | null = null
        if (isStill(clip)) {
          image = await loadImage(clip.frameUrl!)
          lengths[clip.id] = clip.duration
        } else {
          video = document.createElement("video")
          video.playsInline = true
          await waitFor(video, clip.videoUrl!)
          lengths[clip.id] = video.duration
        }
        let voice: HTMLAudioElement | null = null
        if (clip.narrationUrl) {
          voice = new Audio()
          await waitFor(voice, clip.narrationUrl).catch(() => {
            voice = null
          })
          if (voice) lines[clip.id] = voice.duration
        }
        this.sources.set(clip.id, { clip, video, image, voice })
      })
    )
    if (this.input.musicUrl) {
      const music = new Audio()
      music.loop = true
      await waitFor(music, this.input.musicUrl).catch(() => null)
      this.music = music.src ? music : null
    }
    if (this.input.logo)
      this.logoImage = await loadImage(this.input.logo.url).catch(() => null)
    // Picture in picture (13.134); one that fails to load is left out.
    this.pips = (
      await Promise.all(
        (this.input.pip ?? []).map(async (item): Promise<PipSource | null> => {
          try {
            if (item.kind === "image")
              return { item, video: null, image: await loadImage(item.url) }
            const video = document.createElement("video")
            video.playsInline = true
            await waitFor(video, item.url)
            return { item, video, image: null }
          } catch {
            return null
          }
        })
      )
    ).filter((pip): pip is PipSource => pip !== null)
    const clips = this.input.clips.filter((clip) => this.sources.has(clip.id))
    const layout = layoutTimeline(clips, lengths)
    this.placed = layout.placed
    this.total = layout.total
    this.spans = narrationSpans(layout.placed, clips, lines)
    this.videoLengths = lengths
    this.lineLengths = lines
    this.draw(0)
  }

  /** Routes every source through Web Audio (once, on the first play). */
  private connectAudio(): AudioContext {
    if (this.audio) return this.audio
    const audio = new AudioContext()
    this.out = audio.createMediaStreamDestination()
    const route = (element: HTMLMediaElement, gain?: GainNode) => {
      const node = audio.createMediaElementSource(element)
      const target = gain ?? audio.createGain()
      node.connect(target)
      if (this.input.speakers !== false) target.connect(audio.destination)
      target.connect(this.out!)
    }
    for (const source of this.sources.values()) {
      if (source.video) {
        // The clip's own sound level (13.122).
        const level = audio.createGain()
        level.gain.value = source.clip.volume ?? 1
        route(source.video, level)
      }
      if (source.voice) route(source.voice)
    }
    for (const pip of this.pips) {
      if (!pip.video) continue
      const level = audio.createGain()
      level.gain.value = pip.item.sound ? 1 : 0
      route(pip.video, level)
    }
    if (this.music) {
      this.musicGain = audio.createGain()
      this.musicGain.gain.value = this.input.audio.musicVolume
      route(this.music, this.musicGain)
    }
    this.audio = audio
    return audio
  }

  /** Canvas video plus the mixed sound, for the recorder. */
  stream(fps = 30): MediaStream {
    this.connectAudio()
    return new MediaStream([
      ...this.canvas.captureStream(fps).getVideoTracks(),
      ...this.out!.stream.getAudioTracks(),
    ])
  }

  play(from = this.from): void {
    if (this.playing || !this.total) return
    const audio = this.connectAudio()
    void audio.resume()
    this.from = from >= this.total ? 0 : from
    this.origin = performance.now()
    this.playing = true
    if (this.music) {
      this.music.currentTime = this.from % (this.music.duration || Infinity)
      void this.music.play().catch(() => null)
    }
    const tick = () => {
      if (!this.playing) return
      const t = this.from + (performance.now() - this.origin) / 1000
      if (t >= this.total) {
        this.pause(this.total)
        this.from = 0
        this.onEnd?.()
        return
      }
      this.sync(t)
      this.draw(t)
      this.onTime?.(t)
      this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }

  pause(at?: number): void {
    const t =
      at ??
      (this.playing
        ? this.from + (performance.now() - this.origin) / 1000
        : this.from)
    this.playing = false
    cancelAnimationFrame(this.frame)
    for (const source of this.sources.values()) {
      source.video?.pause()
      source.voice?.pause()
    }
    this.music?.pause()
    for (const pip of this.pips) pip.video?.pause()
    this.from = Math.min(t, this.total)
  }

  seek(t: number): void {
    const wasPlaying = this.playing
    this.pause(Math.max(0, Math.min(t, this.total)))
    for (const p of framesAt(this.placed, this.from)) {
      const source = this.sources.get(p.clip.id)
      if (source?.video) source.video.currentTime = p.sourceTime
    }
    for (const pip of this.pips)
      if (pip.video) pip.video.currentTime = pipTime(pip, this.from)
    this.draw(this.from)
    this.onTime?.(this.from)
    if (wasPlaying) this.play(this.from)
  }

  get isPlaying(): boolean {
    return this.playing
  }

  /** Keeps each element in step with film time t. */
  private sync(t: number): void {
    const active = new Set<string>()
    for (const p of framesAt(this.placed, t)) {
      active.add(p.clip.id)
      const source = this.sources.get(p.clip.id)
      if (!source) continue
      const video = source.video
      if (video) {
        // Clip speed (13.119); the browser keeps the voice's pitch.
        if (video.playbackRate !== p.clip.speed)
          video.playbackRate = p.clip.speed
        if (Math.abs(video.currentTime - p.sourceTime) > DRIFT * p.clip.speed)
          video.currentTime = p.sourceTime
        if (video.paused) void video.play().catch(() => null)
      }
      const voice = source.voice
      if (voice) {
        const into = t - p.clip.start
        if (voice.paused && into < voice.duration) {
          voice.currentTime = into
          void voice.play().catch(() => null)
        }
      }
    }
    for (const [id, source] of this.sources) {
      if (active.has(id)) continue
      const video = source.video
      if (!video) continue
      if (!video.paused) video.pause()
      // Prepare the next clip so it starts without a stall.
      const next = this.placed.find((p) => p.id === id)
      if (next && next.start > t && next.start - t < 1)
        video.currentTime = next.sourceStart
    }
    for (const pip of this.pips) {
      const video = pip.video
      if (!video) continue
      const on = t >= pip.item.start && t < pip.item.end
      if (!on) {
        if (!video.paused) video.pause()
        continue
      }
      const target = pipTime(pip, t)
      if (Math.abs(video.currentTime - target) > DRIFT)
        video.currentTime = target
      // A video shorter than its stretch holds its last frame.
      if (video.paused && target < video.duration - 0.05)
        void video.play().catch(() => null)
    }
    if (this.musicGain && this.audio)
      this.musicGain.gain.setTargetAtTime(
        musicGainAt(this.input.audio, this.spans, t, this.total),
        this.audio.currentTime,
        0.08
      )
  }

  /** Moves the canvas for a slide, zoom or whip (decision 13.102). */
  private place(motion: FrameMotion, filter: string): void {
    const { ctx, canvas } = this
    const blur = (motion.blur * canvas.height) / 1080
    ctx.filter =
      blur > 0.5
        ? `${filter === "none" ? "" : `${filter} `}blur(${blur.toFixed(1)}px)`
        : filter
    if (motion.x === 0 && motion.scale === 1) return
    ctx.translate(motion.x * canvas.width + canvas.width / 2, canvas.height / 2)
    ctx.scale(motion.scale, motion.scale)
    ctx.translate(-canvas.width / 2, -canvas.height / 2)
  }

  /** One clip's picture at film time t (a still or its video). */
  private drawFrame(frame: ReturnType<typeof framesAt>[number], t: number) {
    const { ctx, canvas } = this
    const source = this.sources.get(frame.clip.id)
    ctx.globalAlpha = frame.opacity
    if (source?.image && source.clip.still) {
      // A still: its frame, zoomed or panned along the clip (13.95).
      const image = source.image
      const rect = containRect(
        { width: image.naturalWidth, height: image.naturalHeight },
        canvas
      )
      const length = frame.clip.end - frame.clip.start
      const { scale, x } = stillTransform(
        source.clip.still,
        length > 0 ? (t - frame.clip.start) / length : 0
      )
      const w = rect.width * scale
      const h = rect.height * scale
      ctx.save()
      ctx.beginPath()
      ctx.rect(rect.x, rect.y, rect.width, rect.height)
      ctx.clip()
      ctx.drawImage(
        image,
        rect.x + (rect.width - w) / 2 + x * rect.width,
        rect.y + (rect.height - h) / 2,
        w,
        h
      )
      ctx.restore()
      return
    }
    const video = source?.video
    if (!video || video.readyState < 2) return
    const rect = containRect(
      { width: video.videoWidth, height: video.videoHeight },
      canvas
    )
    ctx.drawImage(video, rect.x, rect.y, rect.width, rect.height)
  }

  /** Draws film time t: clips under fades first, then the captions. */
  draw(t: number): void {
    const { ctx, canvas } = this
    ctx.globalAlpha = 1
    ctx.fillStyle = "#000"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const grade = this.input.grade
    const frames = framesAt(this.placed, t).sort(
      (a, b) => b.clip.index - a.clip.index
    )
    const filter = grade ? gradeFilter(grade) : "none"
    for (const frame of frames) {
      ctx.save()
      this.place(frame.motion, filter)
      this.drawFrame(frame, t)
      ctx.restore()
    }
    ctx.filter = "none"
    ctx.globalAlpha = 1
    const wash = grade && frames.length ? warmthWash(grade) : null
    if (wash) {
      ctx.save()
      ctx.globalCompositeOperation = "soft-light"
      ctx.globalAlpha = wash.alpha
      ctx.fillStyle = wash.color
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.restore()
    }
    const zone = safeZone(this.input.platform ?? null)
    for (const pip of this.pips)
      if (t >= pip.item.start && t < pip.item.end) drawPip(ctx, pip, zone)
    if (this.logoImage && this.input.logo)
      drawLogo(ctx, this.logoImage, this.input.logo, zone)
    for (const text of textsAt(this.input.texts, t))
      drawText(ctx, text, zone, t)
  }

  /**
   * The clip picture at film time t as a PNG, at the video's own size,
   * without captions or grade (13.125, freeze frame). Null for a still or
   * a video not ready to draw.
   */
  async grabFrame(t: number): Promise<{ id: string; blob: Blob } | null> {
    const frame = framesAt(this.placed, t).sort(
      (a, b) => a.clip.index - b.clip.index
    )[0]
    const video = frame && this.sources.get(frame.clip.id)?.video
    if (!frame || !video) return null
    if (Math.abs(video.currentTime - frame.sourceTime) > 0.02) {
      const seeked = new Promise((resolve) =>
        video.addEventListener("seeked", resolve, { once: true })
      )
      video.currentTime = frame.sourceTime
      await seeked
    }
    if (video.readyState < 2 || !video.videoWidth) return null
    const canvas = document.createElement("canvas")
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext("2d")?.drawImage(video, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    )
    return blob ? { id: frame.clip.id, blob } : null
  }

  destroy(): void {
    this.pause()
    for (const source of this.sources.values()) {
      source.video?.removeAttribute("src")
      source.voice?.removeAttribute("src")
    }
    this.music?.removeAttribute("src")
    for (const pip of this.pips) pip.video?.removeAttribute("src")
    void this.audio?.close()
  }
}

/** One caption, scaled to the canvas, with an outline so it reads on any shot. */
/** Where a picture-in-picture video is at film time t (held at its end). */
function pipTime(pip: PipSource, t: number): number {
  const into = Math.max(0, t - pip.item.start)
  const length = pip.video?.duration
  return length && Number.isFinite(length)
    ? Math.min(into, Math.max(0, length - 0.05))
    : into
}

/** A picture-in-picture item in its box, cover-cropped, round or plain. */
function drawPip(
  ctx: CanvasRenderingContext2D,
  pip: PipSource,
  zone: SafeZone
): void {
  const media = pip.video ?? pip.image
  if (!media) return
  const width = pip.video ? pip.video.videoWidth : pip.image!.naturalWidth
  const height = pip.video ? pip.video.videoHeight : pip.image!.naturalHeight
  if (!width || !height || (pip.video && pip.video.readyState < 2)) return
  const rect = pipRect(ctx.canvas, { width, height }, pip.item, zone)
  // Cover: the media fills the box, its middle kept.
  const scale = Math.max(rect.width / width, rect.height / height)
  const sw = rect.width / scale
  const sh = rect.height / scale
  ctx.save()
  ctx.beginPath()
  if (pip.item.shape === "circle")
    ctx.arc(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
      rect.width / 2,
      0,
      Math.PI * 2
    )
  else ctx.rect(rect.x, rect.y, rect.width, rect.height)
  ctx.clip()
  ctx.drawImage(
    media,
    (width - sw) / 2,
    (height - sh) / 2,
    sw,
    sh,
    rect.x,
    rect.y,
    rect.width,
    rect.height
  )
  ctx.restore()
}

/** The film's logo in its corner, inside the platform's safe area (13.129). */
export function drawLogo(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  logo: Logo,
  zone: SafeZone = safeZone(null)
): void {
  const rect = logoRect(
    ctx.canvas,
    { width: image.naturalWidth, height: image.naturalHeight },
    logo,
    zone
  )
  ctx.save()
  ctx.globalAlpha = logo.opacity
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height)
  ctx.restore()
}

export function drawText(
  ctx: CanvasRenderingContext2D,
  text: TextOverlay,
  zone: SafeZone = safeZone(null),
  t = text.start
): void {
  const { width, height } = ctx.canvas
  // Captions stay inside the safe area: clear of the app's bottom UI, its
  // right-hand button column and its header (decision 13.98).
  const left = width * 0.05
  const right = width * (1 - Math.max(0.05, zone.right))
  const centre = (left + right) / 2
  const short = Math.min(width, height)
  const size =
    text.style === "title"
      ? short * 0.085
      : text.style === "label"
        ? short * 0.035
        : text.style === "words"
          ? short * 0.065
          : short * 0.05
  // Colour and typeface (13.130); white sans when unset.
  const colors = TEXT_COLORS[text.color ?? "white"]
  ctx.font = `${text.style === "label" ? 600 : 800} ${Math.round(size)}px ${TEXT_FONTS[text.font ?? "sans"]}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  // Word by word spaces its words wider, so it wraps a little sooner.
  const lines = wrap(
    ctx,
    text.text,
    (right - left) * (text.style === "words" ? 0.85 : 1)
  )
  // Word by word (13.103): bold, the spoken word in yellow and a size up.
  const spoken = text.style === "words" ? spokenWord(text, t) : -1
  let wordIndex = 0
  const lineHeight = size * 1.2
  const block = lines.length * lineHeight
  const top =
    text.position === "top"
      ? height * zone.top
      : text.position === "center"
        ? (height - block) / 2
        : height * (1 - zone.bottom) - block
  // The caption's entrance (13.124): opacity, size about its middle, rise.
  const motion = textMotion(text, t)
  if (motion.alpha <= 0) return
  ctx.save()
  ctx.globalAlpha *= motion.alpha
  if (motion.scale !== 1 || motion.rise !== 0) {
    const middle = top + block / 2 + motion.rise * height
    ctx.translate(centre, middle)
    ctx.scale(motion.scale, motion.scale)
    ctx.translate(-centre, -(top + block / 2))
  }
  lines.forEach((line, i) => {
    const y = top + lineHeight * (i + 0.5)
    if (text.style === "label") {
      const w = ctx.measureText(line).width + size
      ctx.fillStyle = "rgba(0,0,0,0.6)"
      ctx.fillRect(centre - w / 2, y - lineHeight / 2, w, lineHeight)
      ctx.fillStyle = text.color === "black" ? "#fff" : colors.fill
      ctx.fillText(line, centre, y)
      return
    }
    ctx.lineJoin = "round"
    ctx.lineWidth = Math.max(2, size * 0.14)
    ctx.strokeStyle = colors.outline
    if (text.style === "words") {
      const words = line.split(" ")
      const space = ctx.measureText(" ").width * 1.5
      const widths = words.map((word) => ctx.measureText(word).width)
      let x =
        centre -
        (widths.reduce((sum, w) => sum + w, 0) + space * (words.length - 1)) / 2
      ctx.textAlign = "left"
      words.forEach((word, k) => {
        const on = wordIndex++ === spoken
        ctx.save()
        if (on) {
          ctx.translate(x + widths[k]! / 2, y)
          ctx.scale(1.08, 1.08)
          ctx.translate(-(x + widths[k]! / 2), -y)
        }
        ctx.strokeText(word, x, y)
        ctx.fillStyle = on ? spokenColor(text.color) : colors.fill
        ctx.fillText(word, x, y)
        ctx.restore()
        x += widths[k]! + space
      })
      ctx.textAlign = "center"
      return
    }
    ctx.strokeText(line, centre, y)
    ctx.fillStyle = colors.fill
    ctx.fillText(line, centre, y)
  })
  ctx.restore()
}

function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number
): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > max && line) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines.slice(0, 3)
}
