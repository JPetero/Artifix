"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { MouseEvent as ReactMouseEvent } from "react"
import { useRouter } from "next/navigation"
import {
  Clapperboard,
  Download,
  FolderPlus,
  Globe,
  GlobeLock,
  RotateCcw,
  Trash2,
} from "lucide-react"

import {
  useAuthGate,
  useAuthResume,
  type PendingResume,
} from "@/components/auth/auth-gate"
import { AuthResumeNotice } from "@/components/auth/auth-resume-notice"
import { UpgradeModal } from "@/components/billing/upgrade-modal"
import { GeneratorCanvas } from "@/components/generator/canvas"
import { GeneratingLabel } from "@/components/generator/elapsed"
import { ProjectPicker } from "@/components/generator/project-picker"
import {
  ANIMATE_STORAGE_KEY,
  enhanceSettingKey,
  encodeAnimate,
  expectedCostOf,
  generateButton,
  generatorUrl,
  inlineSettingKeys,
  multiShotKeys,
  openingState,
  panelInputMode,
  parseAnimate,
  parseResumeState,
  promptLimit,
  promptPlaceholder,
  railActionIds,
  reuseFill,
  settingRows,
  subTabs,
  surfaceEntry,
  surfaceTabs,
  tabFor,
  type AnimateHandoff,
  type PanelFill,
  type PanelSnapshot,
  type PresetSeed,
  type RecreateSeed,
  type RailActionId,
  type ResumeState,
} from "@/components/generator/logic"
import { MediaInputs } from "@/components/generator/media-inputs"
import { ModelCard } from "@/components/generator/model-card"
import { useGeneratorPrefs } from "@/components/generator/prefs"
import {
  useGenerationCost,
  useUnpricedModelIds,
} from "@/components/generator/pricing"
import { PromptCard } from "@/components/generator/prompt-card"
import { SettingsRow } from "@/components/generator/settings-row"
import type { CardAction } from "@/components/studio/generation-card"
import type { GalleryItem } from "@/components/studio/gallery/gallery-types"
import { NoModels } from "@/components/studio/no-models"
import { PromptBox } from "@/components/studio/prompt-box"
import type { TileDetail } from "@/components/studio/user-generations"
import { Button } from "@/components/ui/button"
import { DialogClose } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { entryTabs, getModel, modelsForSurface } from "@/generation/catalog"
import type {
  GenerationPlane,
  GeneratorTab,
  MediaRole,
  ShotsField,
  Surface,
} from "@/generation/catalog"
import {
  findWorkflow,
  normalizeSettings,
  settingsFor,
  workflowsForMode,
} from "@/generation/catalog/mappers"
import {
  groupMedia,
  inputRoles,
  mergeMedia,
  mergeReferences,
  missingTabInput,
} from "@/generation/catalog/media-inputs"
import { fieldLabel } from "@/generation/catalog/parse-settings"
import { useSettings } from "@/generation/stores/settings"
import { toPlatform } from "@/generation/to-platform"
import { BILLING_ERROR_CODES } from "@/lib/billing/errors"
import { refreshPricingRules } from "@/lib/billing/use-pricing"
import { publishGeneration, unpublishGeneration } from "@/lib/community/actions"
import { moveToProject } from "@/lib/library/actions"
import { applyPromptTemplate } from "@/lib/presets/template"
import { unwrap } from "@/lib/studio/action-result"
import { listGenerations } from "@/lib/studio/actions"
import { downloadMedia } from "@/lib/studio/download-media"
import {
  runToGalleryItems,
  runToLibraryItems,
} from "@/lib/studio/gallery-items"
import type { RunRecord } from "@/lib/studio/history"
import { useProjects } from "@/lib/studio/projects"
import {
  kindOf,
  uploadAsset,
  useUploads,
  type AssetSelection,
} from "@/lib/studio/uploads"
import { useLookups } from "@/lib/studio/use-lookups"
import { useRuns } from "@/lib/studio/use-runs"
import { cn } from "@/lib/utils"

/**
 * GeneratorLayout — the generator page of decision 13.7 (`/image`, `/video`,
 * and `/audio` once a verified audio model exists): a left control panel
 * (`--gen-panel-w`, own scroll, sticky Generate footer) and the right canvas
 * (History / How it works, the surface's feed). One controlled state: model,
 * tab, sub-tab, prompt, media and the model's settings (layouts/AGENTS.md).
 * Below 768px the panel stacks above the feed and Generate is a bottom bar.
 *
 * Per-viewer preferences hydrate after mount (generator prefs, settings), so
 * the workspace renders only on the client; the server sends the frame.
 */

export interface GeneratorLayoutProps {
  surface: Surface
  /** `?model=` */
  initialModel?: string
  /** `?tab=` */
  initialTab?: GeneratorTab
  /** `?preset=`: the requested slug, and the effect when it is active. */
  presetSlug?: string
  preset?: PresetSeed | null
  /** `?animate=1`: take the image Animate handed over. */
  animate?: boolean
  /**
   * `?recreate=`: the generation to prefill from (getRecreateSource);
   * null when it was requested but is unavailable, absent when not asked.
   */
  recreate?: RecreateSeed | null
  /**
   * Called when the server refuses a run for lack of credits
   * (INSUFFICIENT_CREDITS). The layout opens the upgrade modal itself; the
   * panel's error line shows the message as well.
   */
  onInsufficientCredits?: () => void
}

export function GeneratorLayout(props: GeneratorLayoutProps) {
  const hydrated = useGeneratorPrefs((state) => state.hydrated)
  useEffect(() => {
    void useGeneratorPrefs.persist.rehydrate()
  }, [])
  if (!modelsForSurface(props.surface).length) return <NoModels />
  return (
    <div className="flex min-h-full flex-col gap-2 p-2 [--gen-panel-w:20rem] md:h-full md:min-h-0 md:flex-row">
      {hydrated ? (
        <GeneratorWorkspace
          key={[
            props.initialModel,
            props.initialTab,
            props.presetSlug,
            props.animate,
            props.recreate === undefined
              ? ""
              : (props.recreate?.generationId ?? "missing"),
          ].join("|")}
          {...props}
        />
      ) : (
        <>
          <div
            aria-hidden
            className="h-[640px] shrink-0 animate-pulse rounded-[20px] bg-(--panel-bg) motion-reduce:animate-none md:h-auto md:w-(--gen-panel-w)"
          />
          <div
            aria-hidden
            className="min-h-[50dvh] flex-1 rounded-[20px] border border-white/10 bg-(--panel-bg)"
          />
        </>
      )}
    </div>
  )
}

const PANEL = "[data-generator-panel]"

/** The image Animate handed over, or null (missing, blocked or expired). */
function readAnimate(): AnimateHandoff | null {
  try {
    return parseAnimate(
      window.sessionStorage.getItem(ANIMATE_STORAGE_KEY),
      Date.now()
    )
  } catch {
    return null
  }
}

const ACTION_META: Record<
  RailActionId,
  { label: string; icon: CardAction["icon"]; danger?: boolean }
> = {
  download: { label: "Download", icon: Download },
  reuse: { label: "Reuse prompt & settings", icon: RotateCcw },
  animate: { label: "Animate", icon: Clapperboard },
  publish: { label: "Publish to Community", icon: Globe },
  unpublish: { label: "Unpublish from Community", icon: GlobeLock },
  project: { label: "Add to project", icon: FolderPlus },
  delete: { label: "Delete", icon: Trash2, danger: true },
}

function message(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

function GeneratorWorkspace({
  surface,
  initialModel,
  initialTab,
  presetSlug,
  preset,
  animate,
  recreate,
  onInsufficientCredits,
}: GeneratorLayoutProps) {
  const gate = useAuthGate()
  const router = useRouter()
  const runs = useRuns({ surface })
  const projectsStore = useProjects()
  const uploads = useUploads((s) => s.items)
  const uploadsError = useUploads((s) => s.error)
  const clearUploadsError = useUploads((s) => s.clearError)
  const rememberModel = useGeneratorPrefs((s) => s.setModel)
  const view = useGeneratorPrefs((s) => s.view)
  const setView = useGeneratorPrefs((s) => s.setView)
  const isAdmin = gate.viewer?.role === "admin"
  const unpriced = useUnpricedModelIds()
  const settingsByModel = useSettings((s) => s.byModel)
  const setSetting = useSettings((s) => s.set)

  // The page's parameters, read once: the layout remounts this workspace
  // when they change (its `key`). GeneratorLayout renders it only for a
  // surface with models, so there is always an opening state.
  const [opening] = useState(() =>
    openingState(surface, {
      model: initialModel,
      tab: initialTab,
      remembered: useGeneratorPrefs.getState().models[surface],
      presetSlug,
      preset,
      recreate,
      animate: animate ? readAnimate() : undefined,
    })!
  )
  const [selection, setSelection] = useState<{
    modelId: string
    tab: GeneratorTab
  }>({ modelId: opening.modelId, tab: opening.tab })
  const [modeChoice, setModeChoice] = useState(opening.modes)
  const [prompt, setPrompt] = useState(opening.prompt)
  // The effect a recreated run was made with: kept for submit (the run
  // records its effect once submitGeneration takes one, Phase 6c).
  const [sourcePreset, setSourcePreset] = useState(opening.sourcePreset)
  const [media, setMedia] = useState(opening.media)
  const [effect, setEffect] = useState(opening.effect)
  const [canceling, setCanceling] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [notice, setNotice] = useState(opening.notice)
  const [resumeGenerate, setResumeGenerate] = useState(false)
  const [resumeTrigger, setResumeTrigger] = useState<string | null>(null)
  // Publish and project changes made here, until the next history load.
  const [published, setPublished] = useState<Record<string, boolean>>({})
  const [projectTarget, setProjectTarget] = useState<RunRecord | null>(null)
  const [moved, setMoved] = useState<Record<string, string | null>>({})
  // The media picker's generations from every surface (an image run is a
  // video's start frame): one page, beside this surface's history.
  const [libraryRuns, setLibraryRuns] = useState<RunRecord[]>([])
  // The INSUFFICIENT_CREDITS failure whose upgrade modal was closed.
  const [upgradeClosed, setUpgradeClosed] = useState<object | null>(null)

  const model = useMemo(() => getModel(selection.modelId), [selection.modelId])
  const tab = tabFor(model, selection.tab)
  const settings = useMemo(
    () => settingsByModel[model.id] ?? {},
    [settingsByModel, model.id]
  )
  const tabs = useMemo(() => surfaceTabs(surface), [surface])
  // Models without a price are hidden (decision 13.28); all show while the
  // rules load. The selected one stays, with Generate disabled.
  const models = useMemo(
    () =>
      modelsForSurface(surface, tab).filter(
        (entry) => !unpriced?.has(entry.id)
      ),
    [surface, tab, unpriced]
  )
  const modes = subTabs(model, tab)
  const inputMode = panelInputMode(model, tab, modeChoice[model.id], media)
  const grouped = useMemo(() => groupMedia(media), [media])
  const workflow = useMemo(
    () => findWorkflow(model, { inputMode, media: grouped, settings }),
    [grouped, inputMode, model, settings]
  )
  const scope = useMemo(
    () => ({ workflow: workflow?.id, inputMode }),
    [inputMode, workflow?.id]
  )
  const roles = inputMode ? inputRoles(model, inputMode) : model.roles
  const normalized = useMemo(
    () => normalizeSettings(model, settings, workflow),
    [model, settings, workflow]
  )

  // --- Library ---------------------------------------------------------------

  useEffect(() => {
    if (!gate.signedIn) return
    void useProjects.getState().load()
    void useUploads.getState().load()
    let live = true
    listGenerations({ limit: 60 })
      .then(unwrap)
      .then((page) => {
        if (live) setLibraryRuns(page.records)
      })
      .catch(() => {
        // The picker still lists this surface's runs and the uploads.
      })
    return () => {
      live = false
    }
  }, [gate.signedIn])

  const lookupSources = useMemo(
    () =>
      settingsFor(model, scope).flatMap(([, field]) =>
        field.type === "lookup" ? [field.source] : []
      ),
    [model, scope]
  )
  const { lookups, messages: lookupMessages } = useLookups(
    lookupSources,
    gate.signedIn
  )

  // useRuns loads this surface's history only (listGenerations' surface).
  const records = runs.records
  const recordById = useMemo(
    () => new Map(records.map((record) => [record.id, record])),
    [records]
  )
  const items = useMemo(() => records.flatMap(runToGalleryItems), [records])
  const libraryItems = useMemo(() => {
    const seen = new Set(records.map((record) => record.id))
    return [
      ...uploads,
      ...records.flatMap(runToLibraryItems),
      ...libraryRuns
        .filter((record) => !seen.has(record.id))
        .flatMap(runToLibraryItems),
    ]
  }, [libraryRuns, records, uploads])

  // Until the feed has a screenful, a few more pages are fetched (bounded),
  // then pages load on scroll.
  const autoPages = useRef(0)
  useEffect(() => {
    if (
      !runs.loaded ||
      !runs.hasMore ||
      runs.loadingMore ||
      items.length >= 24 ||
      autoPages.current >= 5
    )
      return
    autoPages.current += 1
    void runs.loadMore()
  }, [items.length, runs])

  // --- The request ------------------------------------------------------------

  const effectivePrompt = effect
    ? applyPromptTemplate(effect.promptTemplate, prompt, effect.subjectHint)
    : prompt
  const takesPrompt = workflow?.prompt !== null
  const prepared = useMemo(() => {
    try {
      const plane: GenerationPlane = {
        model: model.id,
        ...(inputMode ? { inputMode } : {}),
        prompt: { text: takesPrompt ? effectivePrompt.trim() : "" },
        media: grouped,
        settings: normalized,
      }
      toPlatform(plane)
      return { plane, error: null }
    } catch (caught) {
      return { plane: null, error: message(caught) }
    }
  }, [effectivePrompt, grouped, inputMode, model.id, normalized, takesPrompt])

  const tabInputError = missingTabInput(model, tab, media)
  const running = runs.running.filter((run) => run.surface === surface)
  const price = useGenerationCost(model, normalized, media, {
    inputMode,
    isAdmin,
    // Per-character rules (text to speech) price the prompt as typed.
    textLength: prompt.trim().length,
  })
  const invalidReason = prepared.error ?? tabInputError
  const cta = generateButton({
    running: running.length > 0,
    canceling,
    submitting: runs.submitting,
    invalidReason,
    price,
  })
  // A missing required input is said by Generate's reason; anything else
  // wrong with attached media shows on the error line.
  const missingRequired =
    (workflow?.requiredRoles ?? model.requiredRoles)?.some(
      (role) => !media.some((item) => item.role === role)
    ) ||
    ((workflow ? workflow.prompt?.required : model.requirePrompt) &&
      !effectivePrompt.trim())
  const errorLine =
    localError ??
    runs.error ??
    projectsStore.error ??
    uploadsError ??
    (!missingRequired && media.length > 0 ? prepared.error : null)

  // Billing refusals, by the action's code (decision 13.28): too few
  // credits opens the upgrade modal; a moved price reloads the rules, so
  // Generate shows the new one, and the error line says why.
  const failure = runs.lastError
  const insufficient =
    failure?.code === BILLING_ERROR_CODES.INSUFFICIENT_CREDITS
  const upgradeOpen = insufficient && upgradeClosed !== failure
  useEffect(() => {
    if (insufficient) onInsufficientCredits?.()
  }, [insufficient, onInsufficientCredits])
  useEffect(() => {
    if (failure?.code === BILLING_ERROR_CODES.PRICE_CHANGED)
      void refreshPricingRules()
  }, [failure])

  // --- Selection ----------------------------------------------------------------

  const select = useCallback(
    (next: { modelId: string; tab?: GeneratorTab }) => {
      const entry = surfaceEntry(surface, next.modelId)
      if (!entry) return
      setSelection({ modelId: entry.id, tab: tabFor(entry, next.tab) })
    },
    [surface]
  )

  // The viewer's model for this surface is remembered (decision 5.4).
  useEffect(() => {
    rememberModel(surface, model.id)
  }, [model.id, rememberModel, surface])

  // Once on mount: store the effect's settings, and consume the Animate
  // hand-off (sessionStorage) so a reload doesn't apply it again.
  useEffect(() => {
    if (opening.settings) setSetting(opening.modelId, opening.settings)
    if (animate)
      try {
        window.sessionStorage.removeItem(ANIMATE_STORAGE_KEY)
      } catch {
        // Storage blocked: nothing to consume.
      }
  }, [animate, opening, setSetting])

  const clearErrors = () => {
    setLocalError(null)
    runs.setError(null)
    clearUploadsError()
    projectsStore.clearError()
  }

  const changeTab = (next: GeneratorTab) => {
    clearErrors()
    if (entryTabs(model).includes(next))
      select({ modelId: model.id, tab: next })
    else {
      const first = modelsForSurface(surface, next)[0]
      if (first) select({ modelId: first.id, tab: next })
    }
  }

  const fill = useCallback(
    (panel: PanelFill) => {
      select({ modelId: panel.modelId, tab: panel.tab })
      if (Object.keys(panel.settings).length)
        setSetting(panel.modelId, panel.settings)
      if (panel.mode) {
        const mode = panel.mode
        setModeChoice((current) => ({ ...current, [panel.modelId]: mode }))
      }
      setPrompt(panel.prompt)
      setMedia(panel.media)
      setEffect(null)
      setSourcePreset(null)
    },
    [select, setSetting]
  )

  // The address bar follows the panel (shareable, reload-safe).
  useEffect(() => {
    const current = new URL(window.location.href)
    let next = generatorUrl(surface, model.id, tab)
    if (effect) next += `&preset=${encodeURIComponent(effect.slug)}`
    const resume = current.searchParams.get("resume")
    if (resume) next += `&resume=${encodeURIComponent(resume)}`
    if (`${current.pathname}${current.search}` !== next)
      window.history.replaceState(window.history.state, "", next)
  }, [effect, model.id, surface, tab])

  // --- Sign-in gate and resume ------------------------------------------------

  const snapshot = useCallback(
    (): PanelSnapshot => ({
      prompt,
      modelId: model.id,
      settings,
      media,
      tab,
      ...(modeChoice[model.id] ? { mode: modeChoice[model.id] } : {}),
      ...(effect || sourcePreset
        ? { preset: effect?.slug ?? sourcePreset ?? undefined }
        : {}),
    }),
    [effect, media, modeChoice, model.id, prompt, settings, sourcePreset, tab]
  )

  useAuthResume((pending: PendingResume) => {
    const resume = parseResumeState(pending.state)
    if (!resume) return
    const { panel } = resume
    const target = surfaceEntry(surface, panel.modelId)
    if (target) {
      select({ modelId: target.id, tab: panel.tab })
      if (Object.keys(panel.settings).length)
        setSetting(target.id, panel.settings)
      const mode = panel.mode
      if (mode) setModeChoice((current) => ({ ...current, [target.id]: mode }))
    }
    setPrompt(panel.prompt)
    setMedia(panel.media)
    if (panel.preset && preset?.slug === panel.preset) setEffect(preset)
    else if (panel.preset) setSourcePreset(panel.preset)
    if (pending.kind === "generate") setResumeGenerate(true)
    else if (resume.trigger) setResumeTrigger(resume.trigger.label)
  })

  const presetId = effect?.slug ?? sourcePreset ?? undefined
  const expectedCost = expectedCostOf(price)
  const submitNow = useCallback(() => {
    if (!prepared.plane || running.length || runs.submitting) return
    setLocalError(null)
    clearUploadsError()
    void runs
      .submit(prepared.plane, {
        ...(expectedCost !== undefined ? { expectedCost } : {}),
        ...(presetId ? { presetId } : {}),
      })
      .then((record) => {
        if (record) setView("history")
      })
  }, [
    clearUploadsError,
    expectedCost,
    prepared.plane,
    presetId,
    running.length,
    runs,
    setView,
  ])

  // Signed out, Generate opens sign-in before any server call and keeps the
  // panel for after it (decisions 6.7, 8.7).
  const handleGenerate = useCallback(() => {
    if (cta.action !== "generate" || !prepared.plane) return
    gate.requireAuth(submitNow, {
      kind: "generate",
      state: { panel: snapshot() } satisfies ResumeState,
    })
  }, [cta.action, gate, prepared.plane, snapshot, submitNow])

  const handleCancel = useCallback(() => {
    if (!running.length || canceling) return
    setCanceling(true)
    void Promise.all(running.map((run) => runs.cancel(run.id))).finally(() =>
      setCanceling(false)
    )
  }, [canceling, running, runs])

  useEffect(() => {
    if (!resumeGenerate) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot resume after sign-in.
    setResumeGenerate(false)
    if (!prepared.plane || running.length) return
    setNotice("Continuing your generation…")
    submitNow()
  }, [prepared.plane, resumeGenerate, running.length, submitNow])

  // Re-open the picker clicked before signing in (file choosers need a click of their own).
  useEffect(() => {
    if (!resumeTrigger) return
    const frame = window.requestAnimationFrame(() => {
      setResumeTrigger(null)
      document
        .querySelector<HTMLElement>(
          `${PANEL} [data-gate-label="${CSS.escape(resumeTrigger)}"]`
        )
        ?.click()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [resumeTrigger])

  // Upload pickers need an account: a signed-out click opens sign-in instead.
  const handleGateCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (gate.signedIn || !(event.target instanceof Element)) return
    const trigger = event.target.closest<HTMLElement>('[data-gate="upload"]')
    if (!trigger) return
    event.preventDefault()
    event.stopPropagation()
    const label = trigger.dataset.gateLabel ?? "Add references"
    gate.requireAuth(() => undefined, {
      kind: "upload",
      state: { panel: snapshot(), trigger: { label } } satisfies ResumeState,
    })
  }

  // --- Media ------------------------------------------------------------------

  const addMedia = (role: MediaRole | "auto", selection: AssetSelection[]) => {
    const selected = selection.map((item) => ({
      id: item.id,
      url: item.src,
      kind: item.kind,
      name: item.name,
    }))
    const next =
      role === "auto"
        ? mergeReferences(media, selected, roles)
        : mergeMedia(
            media,
            role,
            selected.map((item) => ({ ...item, role })),
            roles[role] ?? 0
          )
    setLocalError(null)
    setMedia(next)
  }

  const dropFiles = (files: File[]) => {
    if (!gate.signedIn) {
      gate.requireAuth(() => undefined, {
        kind: "upload",
        state: { panel: snapshot() } satisfies ResumeState,
      })
      return
    }
    if (uploading) return
    setUploading(true)
    setLocalError(null)
    void (async () => {
      let current = media
      try {
        for (const file of files) {
          kindOf(file)
          const uploaded = await uploadAsset(file)
          current = mergeReferences(
            current,
            [
              {
                id: uploaded.id,
                url: uploaded.src,
                kind: uploaded.kind,
                name: uploaded.name,
              },
            ],
            roles
          )
          setMedia(current)
        }
      } catch (caught) {
        setLocalError(message(caught))
      } finally {
        setUploading(false)
      }
    })()
  }

  const isRequired = (role: MediaRole): boolean => {
    try {
      const flows = workflowsForMode(model, inputMode)
      return (
        flows.length > 0 &&
        flows.every((flow) => flow.requiredRoles?.includes(role))
      )
    } catch {
      return false
    }
  }

  // --- Feed actions -------------------------------------------------------------

  const animateItem = (item: GalleryItem) => {
    try {
      window.sessionStorage.setItem(
        ANIMATE_STORAGE_KEY,
        encodeAnimate({ url: item.src, prompt: item.prompt, at: Date.now() })
      )
    } catch {
      setLocalError(
        "Your browser blocked the hand-off. Allow site storage and try again."
      )
      return
    }
    router.push("/video?animate=1")
  }

  const togglePublish = (record: RunRecord, publish: boolean) => {
    setLocalError(null)
    void (publish ? publishGeneration : unpublishGeneration)({
      id: record.id,
    }).then(
      (result) => {
        if (!result.ok) {
          setLocalError(result.error)
          return
        }
        setPublished((current) => ({ ...current, [record.id]: publish }))
        setNotice(publish ? "Published to Community." : "Taken off Community.")
      },
      (caught: unknown) => setLocalError(message(caught))
    )
  }

  // The rail and lightbox call the latest handlers through a ref, so their
  // callbacks stay stable while the panel changes (tiles are memoized).
  const runAction = (id: RailActionId, item: GalleryItem) => {
    const record = recordById.get(item.runId)
    switch (id) {
      case "download":
        void downloadMedia(
          item.kind === "video"
            ? (item.videoSrc ?? item.src)
            : item.kind === "audio"
              ? (item.audioSrc ?? item.src)
              : item.src
        )
        return
      case "reuse": {
        if (!record) return
        const result = reuseFill(surface, record)
        if ("error" in result) {
          setLocalError(result.error)
          return
        }
        clearErrors()
        fill(result)
        setNotice("Prompt and settings are back in the panel.")
        return
      }
      case "animate":
        animateItem(item)
        return
      case "publish":
      case "unpublish":
        if (record) togglePublish(record, id === "publish")
        return
      case "project":
        if (record) setProjectTarget(record)
        return
      case "delete":
        runs.remove(item.runId)
        return
    }
  }
  const latestAction = useRef(runAction)
  useEffect(() => {
    latestAction.current = runAction
  })

  const actionIds = useCallback(
    (item: GalleryItem): RailActionId[] =>
      railActionIds(
        {
          status: item.status,
          kind: item.kind,
          isPublic:
            published[item.runId] ??
            recordById.get(item.runId)?.isPublic === true,
        },
        {
          publish: gate.signedIn,
          projects: gate.signedIn,
          animate: surface === "image",
        }
      ),
    [gate.signedIn, published, recordById, surface]
  )

  const tileActions = useCallback(
    (item: GalleryItem): CardAction[] =>
      actionIds(item).map((id) => ({
        id,
        label: ACTION_META[id].label,
        icon: ACTION_META[id].icon,
        ...(ACTION_META[id].danger ? { danger: true } : {}),
        onSelect: () => latestAction.current(id, item),
      })),
    [actionIds]
  )

  const tileDetail = useCallback(
    (item: GalleryItem): TileDetail => {
      const record = recordById.get(item.runId)
      const rows = [
        { id: "model", label: "Model", value: item.modelLabel },
        {
          id: "type",
          label: "Type",
          value:
            item.kind === "video"
              ? "Video"
              : item.kind === "audio"
                ? "Audio"
                : "Image",
        },
        {
          id: "created",
          label: "Created",
          value: new Date(item.createdAt).toLocaleString(),
        },
        ...(record?.cost
          ? [
              {
                id: "cost",
                label: "Cost",
                value: `✦ ${record.cost.toLocaleString("en-US")}`,
              },
            ]
          : []),
        ...settingRows(record?.modelId ?? "", item.settings),
      ]
      const actions = (
        <div className="flex w-full flex-wrap gap-2">
          {actionIds(item).map((id) => {
            const meta = ACTION_META[id]
            const Icon = meta.icon
            const wide = id === "download"
            const button = (
              <Button
                key={id}
                variant={meta.danger ? "destructive" : "outline"}
                size={wide ? "default" : "icon"}
                aria-label={meta.label}
                title={meta.label}
                className={cn(wide && "flex-1")}
                onClick={() => latestAction.current(id, item)}
              >
                <Icon />
                {wide ? meta.label : null}
              </Button>
            )
            // Everything but Download leaves the lightbox.
            return wide ? button : <DialogClose key={id} render={button} />
          })}
        </div>
      )
      return { rows, actions }
    },
    [actionIds, recordById]
  )

  const generatingLabel = useCallback(
    (item: GalleryItem) => {
      const phase = recordById.get(item.runId)?.phase
      if (phase === "sending") return "Sending…"
      if (phase === "finishing") return "Finishing up…"
      return <GeneratingLabel since={item.createdAt} />
    },
    [recordById]
  )

  // --- Render ---------------------------------------------------------------------

  const enhanceKey = enhanceSettingKey(model, scope)
  const shotKeys = multiShotKeys(model, scope)
  const shotsField = shotKeys.shots
    ? (settingsFor(model, scope).find(
        ([key]) => key === shotKeys.shots
      )?.[1] as ShotsField | undefined)
    : undefined
  const inlineKeys = inlineSettingKeys(model, scope)
  const limit = promptLimit(workflow)

  return (
    <>
      {/* The page heading for assistive tech: the panel and feed have only
       * section headings (axe page-has-heading-one). */}
      <h1 className="sr-only">
        {surface.charAt(0).toUpperCase() + surface.slice(1)} generator
      </h1>
      <aside
        data-generator-panel
        aria-label="Generator controls"
        onClickCapture={handleGateCapture}
        className="relative flex shrink-0 flex-col overflow-hidden rounded-[20px] border border-(--hairline) bg-(--panel-bg) md:min-h-0 md:w-(--gen-panel-w)"
      >
        {tabs.length > 1 ? (
          <Tabs
            value={tab}
            onValueChange={(next) => changeTab(next as GeneratorTab)}
            className="shrink-0 px-4 pt-2 [--q-tabs-label-padding-x:0px]"
          >
            <TabsList aria-label="Generator" className="w-full !gap-3">
              {tabs.map((option) => (
                <TabsTrigger key={option.value} value={option.value}>
                  {option.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : null}
        <div className="flex min-h-0 flex-1 [scrollbar-width:none] flex-col gap-2 p-2 md:overflow-y-auto [&::-webkit-scrollbar]:hidden">
          <ModelCard
            model={model}
            models={models}
            pickerTitle={
              tab === "edit"
                ? "Choose an editing model"
                : tab === "motion"
                  ? "Choose a motion model"
                  : "Choose a model"
            }
            onSelect={(id) => {
              clearErrors()
              select({ modelId: id, tab })
            }}
          />
          {modes.length ? (
            <Tabs
              variant="segmented"
              value={inputMode}
              onValueChange={(mode) => {
                setLocalError(null)
                setModeChoice((current) => ({
                  ...current,
                  [model.id]: String(mode),
                }))
              }}
            >
              <TabsList fullWidth aria-label="Input mode">
                {modes.map((mode) => (
                  <TabsTrigger key={mode.id} value={mode.id}>
                    {mode.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : null}
          <MediaInputs
            model={model}
            tab={tab}
            inputMode={inputMode}
            roles={roles}
            isRequired={isRequired}
            media={media}
            library={{ items: libraryItems, onUpload: uploadAsset }}
            uploading={uploading}
            hints={effect?.inputs}
            onAdd={addMedia}
            onRemove={(id) => {
              setLocalError(null)
              setMedia((current) => current.filter((item) => item.id !== id))
            }}
            onDropFiles={dropFiles}
          />
          <PromptCard
            prompt={prompt}
            onPromptChange={setPrompt}
            placeholder={
              effect?.subjectHint
                ? `Your subject, e.g. ${effect.subjectHint}`
                : promptPlaceholder(surface, tab, takesPrompt)
            }
            maxLength={effect ? undefined : limit}
            takesPrompt={takesPrompt}
            required={Boolean(workflow?.prompt?.required) && !effect}
            effect={
              effect
                ? { title: effect.title, onRemove: () => setEffect(null) }
                : null
            }
            enhance={
              enhanceKey
                ? {
                    label: "Enhance prompt",
                    checked: normalized[enhanceKey] === true,
                    onChange: (checked) =>
                      setSetting(model.id, { [enhanceKey]: checked }),
                  }
                : null
            }
            multiShot={
              shotKeys.toggle
                ? {
                    label: fieldLabel(
                      shotKeys.toggle,
                      settingsFor(model, scope).find(
                        ([key]) => key === shotKeys.toggle
                      )?.[1]
                    ),
                    checked: normalized[shotKeys.toggle] === true,
                    onChange: (checked) =>
                      setSetting(model.id, { [shotKeys.toggle!]: checked }),
                  }
                : null
            }
            shots={
              shotKeys.shots && shotsField
                ? {
                    field: shotsField,
                    value: settings[shotKeys.shots],
                    onChange: (value) =>
                      setSetting(model.id, { [shotKeys.shots!]: value }),
                  }
                : null
            }
            onSubmitShortcut={handleGenerate}
          />
          <SettingsRow
            model={model}
            keys={inlineKeys}
            values={settings}
            onChange={(key, value) => setSetting(model.id, { [key]: value })}
            workflow={workflow?.id}
            inputMode={inputMode}
            lookups={lookups}
            lookupMessages={lookupMessages}
            exclude={shotKeys.shots ? [shotKeys.shots] : undefined}
          />
        </div>
        <footer className="fixed inset-x-0 bottom-(--consent-inset) z-30 flex flex-col gap-2 border-t border-white/10 bg-(--panel-bg)/95 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:static md:z-auto md:border-t-0 md:bg-transparent md:px-2 md:pt-1 md:pb-3 md:backdrop-blur-none">
          {errorLine ? (
            <p
              role="alert"
              className="line-clamp-3 px-1 text-xs leading-4 text-destructive"
            >
              {errorLine}
            </p>
          ) : null}
          <PromptBox.Generate
            layout="bar"
            cost={cta.cost ?? undefined}
            start={cta.free ? false : undefined}
            aria-disabled={cta.disabled || undefined}
            aria-describedby={cta.reason ? "generate-reason" : undefined}
            title={cta.reason}
            onClick={() => {
              if (cta.action === "cancel") handleCancel()
              else if (cta.action === "generate") handleGenerate()
            }}
          >
            {cta.label}
          </PromptBox.Generate>
          {cta.reason ? (
            <span id="generate-reason" className="sr-only">
              {cta.reason}
            </span>
          ) : null}
        </footer>
      </aside>
      <GeneratorCanvas
        surface={surface}
        tab={tab}
        view={view}
        onViewChange={setView}
        signedIn={gate.signedIn}
        loaded={runs.loaded}
        items={items}
        hasMore={runs.hasMore}
        loadingMore={runs.loadingMore}
        onLoadMore={runs.loadMore}
        onSignIn={() => gate.openSignIn()}
        tileActions={tileActions}
        tileDetail={tileDetail}
        generatingLabel={generatingLabel}
      />
      {/* Room for the fixed Generate bar on phones. */}
      <div aria-hidden className="h-28 shrink-0 md:hidden" />
      <ProjectPicker
        open={projectTarget !== null}
        onOpenChange={(open) => {
          if (!open) setProjectTarget(null)
        }}
        projects={projectsStore.projects}
        currentProjectId={
          projectTarget
            ? ((projectTarget.id in moved
                ? moved[projectTarget.id]
                : projectTarget.projectId) ?? undefined)
            : undefined
        }
        onCreate={(name) => projectsStore.create(name)}
        onPick={async (projectId) => {
          if (!projectTarget) return
          const result = await moveToProject({
            ids: [projectTarget.id],
            projectId,
          })
          if (!result.ok) throw new Error(result.error)
          if (result.failed.length)
            throw new Error(result.error ?? "Could not move this generation.")
          setMoved((current) => ({ ...current, [projectTarget.id]: projectId }))
          // The store, not this render: a project created a moment ago is in it.
          const name = useProjects
            .getState()
            .projects.find((project) => project.id === projectId)?.name
          setNotice(
            projectId
              ? `Added to ${name ?? "the project"}.`
              : "Removed from the project."
          )
          if (projectId) projectsStore.touch(projectId)
        }}
      />
      <UpgradeModal
        open={upgradeOpen}
        onOpenChange={(open) => {
          if (!open) setUpgradeClosed(failure)
        }}
        needed={failure?.details?.needed}
        cost={failure?.details?.cost}
      />
      <AuthResumeNotice message={notice} onDone={() => setNotice(null)} />
    </>
  )
}
