"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import type { GenerationPlane } from "@/generation/catalog"
import { watchGeneration } from "@/generation/poll"
import { useAuthGate } from "@/components/auth/auth-gate"
import type { StudioRunner } from "@/components/studios/use-studio-runner"
import {
  runClipFinish,
  runCutout,
  runVideoCutout,
  runReframe,
  runStabilize,
  runReverse,
  readEngineFeatures,
  runTranscribe,
  engineHasH3,
  readVramGb,
  runLocalJob,
  type LocalProgress,
  type VideoBackground,
} from "@/lib/engines/comfy-browser"
import type { ClipFinish } from "@/lib/engines/clip-finish"
import type { EngineFeature } from "@/lib/engines/features"
import type { Word } from "@/lib/clipper/transcript"
import { localJobFor, resolvePower } from "@/lib/engines/local-plan"
import { useEnginePrefs } from "@/lib/engines/prefs"
import { normalizeEngineUrl } from "@/lib/engines/local-plan"
import { uploadAsset } from "@/lib/studio/uploads"

export type LocalResult = {
  id: string
  url: string
  kind: "image" | "video"
  label: string
}

/** A finished run: its output URL, or why there is none. */
export type Outcome = { url: string | null; error: string | null }

export type LocalRun = { label: string; step: LocalProgress | "saving" }

const STEP_LABELS: Record<LocalRun["step"], string> = {
  uploading: "Sending the reference to your PC…",
  queued: "Queued on your PC…",
  running: "Your PC is generating…",
  downloading: "Bringing it back…",
  saving: "Saving to your library…",
}

export function localStepLabel(step: LocalRun["step"]): string {
  return STEP_LABELS[step]
}

/**
 * The engine a Cast or film page generates with (decision 13.81): the
 * viewer's choice, the Your PC runs (one at a time, a hardware queue, not a
 * limit) and their results, which are uploaded to the user's library so
 * they are owned media like any other. `runAndWait` gives the film flow one
 * call per step on either engine.
 */
export function useEngine(runner: StudioRunner) {
  const prefs = useEnginePrefs()
  const gate = useAuthGate()
  const [results, setResults] = useState<LocalResult[]>([])
  const [run, setRun] = useState<LocalRun | null>(null)
  const [error, setError] = useState<{ source: string; text: string } | null>(
    null
  )
  const [source, setSource] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!useEnginePrefs.getState().hydrated)
      void useEnginePrefs.persist.rehydrate()
  }, [])
  useEffect(() => () => abort.current?.abort(), [])

  const engine = prefs.hydrated ? prefs.engine : "higgsfield"
  const base = normalizeEngineUrl(prefs.url)

  /** One plane on the user's PC; answers the uploaded result's URL. */
  const runLocal = useCallback(
    async (
      plane: GenerationPlane,
      surface: "image" | "video",
      aspect: string,
      label: string,
      from: string
    ): Promise<Outcome> => {
      if (!gate.signedIn) {
        gate.openSignIn("Sign in to save what your PC makes.")
        return { url: null, error: "Sign in first." }
      }
      setSource(from)
      setError(null)
      const fail = (text: string): Outcome => {
        setError({ source: from, text })
        return { url: null, error: text }
      }
      if (!base) return fail("Enter your PC's ComfyUI address.")
      // A PC without the H3 model uses Wan (13.144).
      const videoModel =
        surface === "video" &&
        prefs.videoModel !== "wan" &&
        !(await engineHasH3(base))
          ? "wan"
          : prefs.videoModel
      // Auto power follows the card ComfyUI reports (13.155).
      const power = resolvePower(
        prefs.power,
        prefs.power === "auto" ? await readVramGb(base) : null
      )
      const job = localJobFor(plane, {
        surface,
        aspect,
        quality: prefs.quality,
        videoModel,
        power,
      })
      if ("error" in job) return fail(job.error)
      const controller = new AbortController()
      abort.current = controller
      try {
        setRun({ label, step: "queued" })
        const file = await runLocalJob(base, job, {
          signal: controller.signal,
          onProgress: (step) => setRun({ label, step }),
        })
        setRun({ label, step: "saving" })
        const item = await uploadAsset(file)
        const result: LocalResult = {
          id: item.id,
          url: item.src,
          kind: surface,
          label,
        }
        setResults((current) => [result, ...current].slice(0, 24))
        return { url: result.url, error: null }
      } catch (caught) {
        if (controller.signal.aborted) return { url: null, error: "Canceled." }
        return fail(
          caught instanceof Error ? caught.message : "Your PC run failed."
        )
      } finally {
        if (abort.current === controller) abort.current = null
        setRun(null)
      }
    },
    [base, gate, prefs.quality, prefs.videoModel, prefs.power]
  )

  /**
   * A job on the user's PC that answers a file (clip finishing 13.101,
   * background removal 13.111): saved to the library, listed in results.
   */
  const runPcTask = useCallback(
    async (
      kind: LocalResult["kind"],
      label: string,
      from: string,
      work: (
        base: string,
        options: {
          signal: AbortSignal
          onProgress: (step: LocalProgress) => void
        }
      ) => Promise<File>
    ): Promise<Outcome> => {
      if (!gate.signedIn) {
        gate.openSignIn("Sign in to save what your PC makes.")
        return { url: null, error: "Sign in first." }
      }
      setSource(from)
      setError(null)
      const fail = (text: string): Outcome => {
        setError({ source: from, text })
        return { url: null, error: text }
      }
      if (!base) return fail("Enter your PC's ComfyUI address.")
      const controller = new AbortController()
      abort.current = controller
      try {
        setRun({ label, step: "queued" })
        const file = await work(base, {
          signal: controller.signal,
          onProgress: (step) => setRun({ label, step }),
        })
        setRun({ label, step: "saving" })
        const item = await uploadAsset(file)
        const result: LocalResult = { id: item.id, url: item.src, kind, label }
        setResults((current) => [result, ...current].slice(0, 24))
        return { url: result.url, error: null }
      } catch (caught) {
        if (controller.signal.aborted) return { url: null, error: "Canceled." }
        return fail(
          caught instanceof Error ? caught.message : "Your PC run failed."
        )
      } finally {
        if (abort.current === controller) abort.current = null
        setRun(null)
      }
    },
    [base, gate]
  )

  /** Upscales or slows a made clip on the user's PC (decision 13.101). */
  const finishClip = useCallback(
    (mode: ClipFinish, videoUrl: string, label: string, from: string) =>
      runPcTask("video", label, from, (pc, options) =>
        runClipFinish(pc, mode, videoUrl, options)
      ),
    [runPcTask]
  )

  /** Replaces a clip's background on the user's PC (decision 13.112). */
  const cutoutVideo = useCallback(
    (
      videoUrl: string,
      background: VideoBackground,
      pictureUrl: string | null,
      label: string,
      from: string
    ) =>
      runPcTask("video", label, from, (pc, options) =>
        runVideoCutout(pc, videoUrl, background, pictureUrl, options)
      ),
    [runPcTask]
  )

  /** Crops a clip to the film's shape, following its subject (13.118). */
  const reframe = useCallback(
    (
      videoUrl: string,
      aspect: "16:9" | "9:16" | "1:1",
      label: string,
      from: string
    ) =>
      runPcTask("video", label, from, (pc, options) =>
        runReframe(pc, videoUrl, aspect, options)
      ),
    [runPcTask]
  )

  /** Steadies a shaky clip on the user's PC (decision 13.120). */
  const stabilize = useCallback(
    (videoUrl: string, label: string, from: string) =>
      runPcTask("video", label, from, (pc, options) =>
        runStabilize(pc, videoUrl, options)
      ),
    [runPcTask]
  )

  /** Reverses or boomerangs a clip on the user's PC (decision 13.123). */
  const reverse = useCallback(
    (
      videoUrl: string,
      mode: "reverse" | "boomerang",
      label: string,
      from: string
    ) =>
      runPcTask("video", label, from, (pc, options) =>
        runReverse(pc, videoUrl, mode, options)
      ),
    [runPcTask]
  )

  /** Removes a picture's background on the user's PC (decision 13.111). */
  const cutout = useCallback(
    (imageUrl: string, label: string, from: string) =>
      runPcTask("image", label, from, (pc, options) =>
        runCutout(pc, imageUrl, options)
      ),
    [runPcTask]
  )

  /** Speech to text for a clip on the user's PC (decision 13.117). */
  const transcribe = useCallback(
    async (
      mediaUrl: string,
      label: string
    ): Promise<{ words: Word[] } | { error: string }> => {
      if (!gate.signedIn) {
        gate.openSignIn("Sign in to use your PC's engine.")
        return { error: "Sign in first." }
      }
      if (!base) return { error: "Enter your PC's ComfyUI address." }
      const controller = new AbortController()
      abort.current = controller
      try {
        setRun({ label, step: "queued" })
        const words = await runTranscribe(base, mediaUrl, {
          signal: controller.signal,
          onProgress: (step) => setRun({ label, step }),
        })
        return { words }
      } catch (caught) {
        if (controller.signal.aborted) return { error: "Canceled." }
        return {
          error:
            caught instanceof Error ? caught.message : "Speech to text failed.",
        }
      } finally {
        if (abort.current === controller) abort.current = null
        setRun(null)
      }
    },
    [base, gate]
  )

  // What the engine can run (13.121), read once per address when a panel
  // that offers its tools first shows; refreshed on demand.
  const [features, setFeatures] = useState<{
    base: string
    list: EngineFeature[] | null
  } | null>(null)
  const loadFeatures = useCallback(
    async (fresh = false) => {
      if (!base || (!fresh && features?.base === base)) return
      const list = await readEngineFeatures(base)
      setFeatures({ base, list })
    },
    [base, features?.base]
  )

  const cancelLocal = useCallback(() => abort.current?.abort(), [])

  /** One plane on Artifix cloud (Higgsfield, credits), waited for. */
  const runCloud = useCallback(
    async (
      plane: GenerationPlane,
      surface: "image" | "video" | "audio",
      label: string,
      from: string
    ): Promise<Outcome> => {
      setSource(from)
      setError(null)
      const record = await runner.runs.submit(plane)
      if (!record) {
        const text = "It was not accepted. Check your credits and try again."
        setError({ source: from, text })
        return { url: null, error: text }
      }
      const item = await watchGeneration(record.id).catch(() => null)
      const url =
        item?.status === "completed"
          ? (item.outputs.find((output) => output.kind === surface)?.url ??
            null)
          : null
      if (url) return { url, error: null }
      const text = item?.error ?? `${label} did not finish.`
      setError({ source: from, text })
      return { url: null, error: text }
    },
    [runner.runs]
  )

  /**
   * Runs a plane on the chosen engine and waits for its first output URL
   * (null with the reason when it failed or was refused).
   */
  const runAndWait = useCallback(
    async (
      plane: GenerationPlane,
      surface: "image" | "video",
      aspect: string,
      label: string,
      from: string
    ): Promise<Outcome> =>
      engine === "local"
        ? runLocal(plane, surface, aspect, label, from)
        : runCloud(plane, surface, label, from),
    [engine, runCloud, runLocal]
  )

  return {
    engine,
    prefs,
    base,
    results,
    run,
    error,
    source,
    runLocal,
    cancelLocal,
    finishClip,
    cutout,
    cutoutVideo,
    reframe,
    stabilize,
    reverse,
    features: features?.base === base ? features.list : null,
    loadFeatures,
    transcribe,
    runAndWait,
    runCloud,
    clearError: () => setError(null),
  }
}

export type Engine = ReturnType<typeof useEngine>
