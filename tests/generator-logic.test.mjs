import assert from "node:assert/strict"
import { test } from "node:test"

// Registers the TypeScript resolver (`@/…`, extensionless imports).
import "./catalog-harness.mjs"

const L = await import("../components/generator/logic.ts")
const { toPlatform } = await import("../generation/to-platform.ts")
const { hexToRgbObject, encodeShots, shotsOf } =
  await import("../generation/catalog/structured.ts")
const { toRunRecord, RUN_MESSAGES } = await import("../lib/studio/history.ts")
const { MODELS, getModel } = await import("../generation/catalog/index.ts")

const START = {
  id: "s",
  url: "https://cdn.example.com/start.png",
  role: "start",
  kind: "image",
}

test("tabs per surface follow decision 13.7", () => {
  assert.deepEqual(
    L.surfaceTabs("video").map((t) => t.label),
    ["Create Video", "Edit Video", "Motion Control"]
  )
  assert.deepEqual(
    L.surfaceTabs("image").map((t) => t.label),
    ["Create", "Edit"]
  )
})

test("URL parameters: malformed values are dropped", () => {
  assert.deepEqual(L.parseGeneratorParams({}), { animate: false })
  assert.deepEqual(
    L.parseGeneratorParams({
      model: "kling-3",
      tab: "motion",
      preset: "neon-portrait",
      animate: "1",
      recreate: "6F1C2A1E-3B9D-4C2A-9F0E-1A2B3C4D5E6F",
    }),
    {
      model: "kling-3",
      tab: "motion",
      preset: "neon-portrait",
      animate: true,
      recreate: "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f",
    }
  )
  assert.deepEqual(
    L.parseGeneratorParams({
      model: ["../x", "kling-3"],
      tab: "upscale",
      preset: "Not A Slug",
      animate: "yes",
      recreate: "123",
    }),
    { animate: false }
  )
  assert.equal(
    L.parseGeneratorParams({ model: ["kling-3", "x"] }).model,
    "kling-3"
  )
})

test("?model= picks the model and its tab; unknown or other-surface ids fall back with a notice", () => {
  assert.deepEqual(L.initialSelection("video", { model: "kling-3" }), {
    modelId: "kling-3",
    tab: "create",
  })
  // An Edit-only entry opens the Edit tab.
  assert.deepEqual(
    L.initialSelection("video", { model: "seedance-2.5-edit" }),
    {
      modelId: "seedance-2.5-edit",
      tab: "edit",
    }
  )
  // Renamed ids resolve (kling-3-std → kling-3).
  assert.equal(
    L.initialSelection("video", { model: "kling-3-std" }).modelId,
    "kling-3"
  )
  // Genjutsu lives in Edit and Motion Control; ?tab= picks.
  assert.deepEqual(
    L.initialSelection("video", { model: "genjutsu", tab: "motion" }),
    {
      modelId: "genjutsu",
      tab: "motion",
    }
  )
  const wrong = L.initialSelection("video", { model: "soul-2" })
  assert.equal(wrong.modelId, "seedance-2.5")
  assert.match(wrong.notice, /isn't available here/)
  // No model: the remembered one, else the surface default (Seedance 2.5, Soul 2.0).
  assert.equal(
    L.initialSelection("video", { remembered: "wan-3" }).modelId,
    "wan-3"
  )
  assert.equal(
    L.initialSelection("video", { remembered: "soul-2" }).modelId,
    "seedance-2.5"
  )
  assert.equal(L.initialSelection("image", {}).modelId, "soul-2")
  // ?tab= alone opens that tab's first model.
  const motion = L.initialSelection("video", { tab: "motion" })
  assert.equal(motion.tab, "motion")
  assert.ok(getModel(motion.modelId).tabs.includes("motion"))
  // Audio opens on the first ElevenLabs model (shown only with its key, decision 13.33).
  assert.equal(L.initialSelection("audio", {}).modelId, "elevenlabs-tts")
})

test("the address bar carries ?tab= only when it is not the model's first tab", () => {
  assert.equal(
    L.generatorUrl("video", "kling-3", "create"),
    "/video?model=kling-3"
  )
  assert.equal(
    L.generatorUrl("video", "seedance-2.5-edit", "edit"),
    "/video?model=seedance-2.5-edit"
  )
  assert.equal(
    L.generatorUrl("video", "genjutsu", "motion"),
    "/video?model=genjutsu&tab=motion"
  )
})

test("sub-tabs and the panel's input mode", () => {
  const seedance = getModel("seedance-2.5")
  assert.deepEqual(
    L.subTabs(seedance, "create").map((m) => m.id),
    ["frames", "references", "extend"]
  )
  assert.equal(L.panelInputMode(seedance, "create", undefined, []), "frames")
  assert.equal(L.panelInputMode(seedance, "create", "extend", []), "extend")
  assert.equal(
    L.panelInputMode(seedance, "create", undefined, [
      { id: "r", url: "https://x/a.png", role: "reference", kind: "image" },
    ]),
    "references"
  )
  // A chosen sub-tab wins over the attachments (they are flagged instead).
  assert.equal(
    L.panelInputMode(seedance, "create", "references", [START]),
    "references"
  )
  const kling = getModel("kling-3")
  assert.deepEqual(L.subTabs(kling, "create"), [])
  assert.equal(L.panelInputMode(kling, "create", undefined, [START]), undefined)
  const genjutsu = getModel("genjutsu")
  assert.deepEqual(
    L.subTabs(genjutsu, "edit").map((m) => m.id),
    ["object-swap", "restyle"]
  )
  assert.equal(
    L.panelInputMode(genjutsu, "motion", undefined, []),
    "motion-transfer"
  )
  assert.equal(L.modeForRole(seedance, "create", "start"), "frames")
})

test("slots and the reference drop zone come from the mode's roles", () => {
  const seedance = getModel("seedance-2.5")
  const refs = seedance.mediaModes.find((m) => m.id === "references").roles
  assert.deepEqual(L.slotRoles(refs), [])
  assert.deepEqual(L.referenceKinds(refs), [
    { kind: "image", role: "reference", max: 30 },
    { kind: "video", role: "video", max: 10 },
    { kind: "audio", role: "audio", max: 10 },
  ])
  assert.equal(
    L.kindsCaption(["image", "video", "audio"]),
    "Image, Video or Audio"
  )
  assert.equal(
    L.limitsCaption(L.referenceKinds(refs)),
    "Up to 30 images, 10 videos and 10 audio clips"
  )
  const extend = seedance.mediaModes.find((m) => m.id === "extend").roles
  assert.deepEqual(L.slotRoles(extend), ["source"])
  assert.deepEqual(L.slotRoles(getModel("kling-3").roles), ["start", "end"])
  // A single video reference is a slot (Kling O3's reference clip).
  const o3 = getModel("kling-o3").mediaModes.find(
    (m) => m.id === "references"
  ).roles
  assert.deepEqual(L.slotRoles(o3), ["video"])
})

test("inline settings: duration, aspect ratio, a resolution-like select", () => {
  const scope = (entry, workflow) => ({ workflow })
  assert.deepEqual(
    L.inlineSettingKeys(getModel("seedance-2.5"), scope(0, "text-to-video")),
    ["duration", "aspectRatio", "resolution"]
  )
  // Image-to-video has no aspect ratio (rule 1).
  assert.deepEqual(
    L.inlineSettingKeys(getModel("seedance-2.5"), scope(0, "image-to-video")),
    ["duration", "resolution"]
  )
  assert.deepEqual(
    L.inlineSettingKeys(getModel("kling-3"), scope(0, "std-text-to-video")),
    ["duration", "aspectRatio", "tier"]
  )
  assert.deepEqual(L.inlineSettingKeys(getModel("soul-2"), {}), [
    "aspectRatio",
    "resolution",
  ])
})

test("prompt card extras reuse the workflow's own settings", () => {
  assert.equal(L.enhanceSettingKey(getModel("soul-2"), {}), "enhancePrompt")
  assert.equal(L.enhanceSettingKey(getModel("seedance-2.5"), {}), undefined)
  assert.deepEqual(
    L.multiShotKeys(getModel("kling-3"), { workflow: "std-text-to-video" }),
    {
      toggle: "multiShots",
      shots: "multiPrompt",
    }
  )
  // Wan 2.6 has the switch but no shot list.
  assert.deepEqual(L.multiShotKeys(getModel("wan-2.6"), {}), {
    toggle: "multiShots",
  })
  assert.equal(L.promptLimit(getModel("kling-3").workflows[0]), 2500)
})

test("Generate: cost label, Cancel while running, disabled with a reason", () => {
  assert.equal(L.costLabel(null), null)
  assert.equal(L.costLabel(undefined), null)
  assert.equal(L.costLabel(-1), null)
  assert.equal(L.costLabel(60), "60")
  assert.equal(L.costLabel(1250), "1,250")
  const base = { running: false, canceling: false, submitting: false }
  assert.deepEqual(L.generateButton({ ...base, cost: null }), {
    label: "Generate",
    cost: null,
    action: "generate",
    disabled: false,
  })
  assert.equal(L.generateButton({ ...base, cost: 80 }).cost, "80")
  const invalid = L.generateButton({
    ...base,
    invalidReason: "A prompt is required.",
    cost: 80,
  })
  assert.equal(invalid.disabled, true)
  assert.equal(invalid.cost, null, "no cost while disabled (decision 6.10)")
  assert.equal(invalid.reason, "A prompt is required.")
  assert.equal(L.generateButton({ ...base, submitting: true }).disabled, true)
  assert.deepEqual(L.generateButton({ ...base, running: true, cost: 80 }), {
    label: "Cancel",
    cost: null,
    action: "cancel",
    disabled: false,
  })
  assert.equal(
    L.generateButton({ ...base, running: true, canceling: true }).label,
    "Cancelling…"
  )
  assert.equal(
    L.isInsufficientCredits(
      "You don't have enough credits for this generation."
    ),
    true
  )
  assert.equal(L.isInsufficientCredits("Generation failed"), false)
  assert.equal(L.isInsufficientCredits(null), false)
})

test("the hover rail per tile state", () => {
  const all = { publish: true, projects: true, animate: true }
  assert.deepEqual(
    L.railActionIds({ status: "generating", kind: "image" }, all),
    []
  )
  assert.deepEqual(L.railActionIds({ status: "failed", kind: "image" }, all), [
    "reuse",
    "delete",
  ])
  assert.deepEqual(L.railActionIds({ status: "ready", kind: "image" }, all), [
    "download",
    "reuse",
    "animate",
    "publish",
    "project",
    "delete",
  ])
  assert.deepEqual(
    L.railActionIds({ status: "ready", kind: "video", isPublic: true }, all),
    ["download", "reuse", "unpublish", "project", "delete"]
  )
  // Audio is never published (Community has no audio tile); no Upscale anywhere.
  assert.deepEqual(L.railActionIds({ status: "ready", kind: "audio" }, all), [
    "download",
    "reuse",
    "project",
    "delete",
  ])
  assert.deepEqual(
    L.railActionIds(
      { status: "ready", kind: "image" },
      { publish: false, projects: false, animate: false }
    ),
    ["download", "reuse", "delete"]
  )
})

test("Reuse prompt & settings refills the panel, renamed ids included", () => {
  const fill = L.reuseFill("video", {
    modelId: "kling-3-pro",
    prompt: "A lighthouse",
    settings: { duration: 7, aspectRatio: "9:16" },
  })
  assert.equal(fill.modelId, "kling-3")
  assert.equal(fill.tab, "create")
  assert.deepEqual(fill.settings, {
    tier: "pro",
    duration: 7,
    aspectRatio: "9:16",
  })
  assert.equal(fill.prompt, "A lighthouse")
  const edit = L.reuseFill("video", {
    modelId: "seedance-2.5-edit",
    prompt: "Make it snow",
    settings: {},
    inputs: [
      { role: "source", kind: "video", url: "https://cdn.example.com/a.mp4" },
    ],
  })
  assert.equal(edit.tab, "edit")
  assert.equal(edit.media[0].role, "source")
  assert.match(
    L.reuseFill("image", { modelId: "kling-3", prompt: "", settings: {} })
      .error,
    /no longer available/
  )
})

const PRESET = {
  slug: "slow-push-in",
  title: "Slow push-in",
  surface: "video",
  modelId: "seedance-2.5",
  tab: "create",
  inputMode: "frames",
  promptTemplate: "Slow push-in on {subject}",
  settings: { duration: 6 },
  inputs: [
    { role: "start", kind: "image", label: "Your photo", required: true },
  ],
}

test("?preset= applies the effect's model, tab, mode and settings, or is ignored with a notice", () => {
  const state = L.openingState("video", {
    presetSlug: PRESET.slug,
    preset: PRESET,
  })
  assert.equal(state.modelId, "seedance-2.5")
  assert.deepEqual(state.modes, { "seedance-2.5": "frames" })
  assert.deepEqual(state.settings, { duration: 6 })
  assert.equal(state.effect.slug, "slow-push-in")
  assert.equal(state.notice, null)
  const missing = L.openingState("video", { presetSlug: "gone", preset: null })
  assert.equal(missing.effect, null)
  assert.match(missing.notice, /wasn't applied/)
  const otherSurface = L.openingState("image", {
    presetSlug: PRESET.slug,
    preset: PRESET,
  })
  assert.equal(otherSurface.effect, null)
  assert.match(otherSurface.notice, /isn't available here/)
})

test("?recreate= prefills from the generation, or is ignored with a notice", () => {
  const own = L.openingState("video", {
    recreate: {
      generationId: "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f",
      surface: "video",
      modelId: "seedance-2.5",
      settings: { duration: 8 },
      prompt: "A fox in snow",
      presetId: "slow-push-in",
      media: [
        { role: "start", kind: "image", url: "https://cdn.example.com/a.png" },
      ],
    },
  })
  assert.equal(own.prompt, "A fox in snow")
  assert.deepEqual(own.settings, { duration: 8 })
  assert.equal(own.media.length, 1)
  assert.equal(own.sourcePreset, "slow-push-in")
  assert.equal(own.modes["seedance-2.5"], "frames")
  assert.match(
    L.openingState("video", { recreate: null }).notice,
    /can't be recreated/
  )
})

test("Animate: the handed-over image becomes a video model's start frame", () => {
  const now = Date.now()
  const handoff = {
    url: "https://cdn.example.com/img.png",
    prompt: "x",
    at: now,
  }
  assert.deepEqual(L.parseAnimate(L.encodeAnimate(handoff), now), handoff)
  assert.equal(
    L.parseAnimate(L.encodeAnimate({ ...handoff, at: now - 11 * 60_000 }), now),
    null
  )
  assert.equal(
    L.parseAnimate(L.encodeAnimate({ ...handoff, url: "javascript:x" }), now),
    null
  )
  assert.equal(L.parseAnimate("{", now), null)
  const state = L.openingState("video", { animate: handoff })
  assert.equal(state.modelId, "seedance-2.5")
  assert.equal(state.tab, "create")
  assert.equal(state.modes["seedance-2.5"], "frames")
  assert.deepEqual(
    state.media.map((m) => [m.role, m.url]),
    [["start", handoff.url]]
  )
  // The viewer's video model is kept when it takes a start frame.
  assert.equal(L.animateTarget("kling-3").modelId, "kling-3")
  // Motion Control and Edit models are not Animate targets.
  assert.equal(L.animateTarget("seedance-2.5-edit").modelId, "seedance-2.5")
  assert.match(L.openingState("video", { animate: null }).notice, /Animate/)
  const plane = {
    model: state.modelId,
    inputMode: "frames",
    prompt: { text: "" },
    media: { start: state.media },
    settings: {},
  }
  assert.equal(toPlatform(plane).path, "bytedance/seedance-2.5/image-to-video")
})

test("the sign-in resume state is parsed defensively", () => {
  const parsed = L.parseResumeState({
    panel: {
      prompt: "hi",
      modelId: "kling-3",
      settings: { duration: 5 },
      media: [
        START,
        { id: "x", url: "javascript:alert(1)", role: "start" },
        { id: "y", url: "https://x/y.png", role: "admin" },
      ],
      tab: "create",
      mode: "frames",
      preset: "Bad Slug",
    },
    trigger: { label: "Add references" },
  })
  assert.deepEqual(parsed.panel.media, [START])
  assert.equal(parsed.panel.tab, "create")
  assert.equal(parsed.panel.preset, undefined)
  assert.deepEqual(parsed.trigger, { label: "Add references" })
  assert.equal(L.parseResumeState(null), null)
  assert.equal(L.parseResumeState({ panel: "x" }), null)
})

test("the picker: search and groups (the in-house maker is never named)", () => {
  const video = MODELS.filter((m) => m.surface === "video")
  const kling = L.filterModels(video, "kling turbo")
  assert.ok(kling.length >= 2 && kling.every((m) => /kling/i.test(m.label)))
  assert.deepEqual(L.filterModels(video, "zzz-none"), [])
  const groups = L.groupModels(MODELS)
  assert.ok(!groups.some((g) => /higgsfield/i.test(g.label)))
  assert.ok(groups.some((g) => g.label === "Studio"))
  assert.equal(
    groups.find((g) => g.models.some((m) => m.id === "seedance-2.5")).label,
    "Seedance"
  )
})

test("lightbox rows read settings through the catalog", () => {
  const rows = L.settingRows("kling-3", {
    tier: "4k",
    sound: true,
    multiShots: true,
    multiPrompt: encodeShots([
      { prompt: "a", duration: 3 },
      { prompt: "b", duration: 4 },
    ]),
  })
  assert.deepEqual(
    rows.map((r) => [r.label, r.value]),
    [
      ["Tier", "4K"],
      ["Sound", "On"],
      ["Multi-shot", "On"],
      ["Shots", "2 shots · 7 s"],
    ]
  )
  assert.equal(L.formatElapsed(7000), "0:07")
  assert.equal(L.formatElapsed(3723000), "1:02:03")
})

test("Recraft colours: hex in the panel, { rgb } objects in the request", () => {
  assert.deepEqual(hexToRgbObject("#1A2b3C"), { rgb: [26, 43, 60] })
  const request = toPlatform({
    model: "recraft-4.1",
    prompt: { text: "A logo" },
    media: {},
    settings: { colors: "#ff0000, #00FF00", backgroundColor: "#ffffff" },
  })
  assert.deepEqual(request.body.colors, [
    { rgb: [255, 0, 0] },
    { rgb: [0, 255, 0] },
  ])
  assert.deepEqual(request.body.background_color, { rgb: [255, 255, 255] })
  assert.throws(
    () =>
      toPlatform({
        model: "recraft-4.1",
        prompt: { text: "A logo" },
        media: {},
        settings: { colors: "#ff0000,red" },
      }),
    /colour/
  )
  const none = toPlatform({
    model: "recraft-4.1",
    prompt: { text: "A logo" },
    media: {},
    settings: {},
  })
  assert.ok(!("colors" in none.body) && !("background_color" in none.body))
  assert.deepEqual(shotsOf("not json"), [])
})

test("history: given-up outputs read as expired; cost, publish state and inputs carried", () => {
  const doc = {
    _id: "6f1c2a1e-3b9d-4c2a-9f0e-1a2b3c4d5e6f",
    surface: "image",
    modelId: "soul-2",
    prompt: "p",
    settings: {},
    status: "completed",
    outputs: [
      { kind: "image", url: "https://hf.example.com/a.png", unavailable: true },
    ],
    createdAt: new Date(0),
    cost: 12,
    isPublic: true,
    media: [
      {
        role: "reference",
        kind: "image",
        url: "https://cdn.example.com/r.png",
      },
    ],
  }
  const expired = toRunRecord(doc, "Soul 2.0")
  assert.equal(expired.status, "failed")
  assert.equal(expired.error, RUN_MESSAGES.expired)
  assert.equal(expired.cost, 12)
  assert.equal(expired.isPublic, true)
  assert.deepEqual(expired.inputs, doc.media)
  const partly = toRunRecord(
    {
      ...doc,
      outputs: [
        doc.outputs[0],
        { kind: "image", url: "https://cdn.example.com/b.png" },
      ],
    },
    "Soul 2.0"
  )
  assert.deepEqual(partly.urls, ["https://cdn.example.com/b.png"])
})

test("Generate shows the browser price and refuses unpriced configurations", () => {
  const base = { running: false, canceling: false, submitting: false }
  const ready = {
    status: "ready",
    credits: 60,
    waived: false,
    estimated: false,
  }
  assert.equal(L.priceText(ready), "60")
  assert.equal(
    L.priceText({ ...ready, credits: 96, estimated: true }),
    "from 96"
  )
  assert.equal(
    L.priceText({ ...ready, credits: 0, waived: true }),
    "Free (admin)"
  )
  assert.equal(
    L.priceText({ ...ready, status: "loading", credits: null }),
    null
  )

  assert.equal(L.generateButton({ ...base, price: ready }).cost, "60")
  const admin = L.generateButton({
    ...base,
    price: { ...ready, credits: 0, waived: true },
  })
  assert.equal(admin.cost, "Free (admin)")
  assert.equal(admin.free, true, "no ✦ before the waiver")
  const loading = L.generateButton({
    ...base,
    price: { ...ready, status: "loading", credits: null },
  })
  assert.equal(loading.cost, null, "nothing while the rules load")
  assert.equal(loading.disabled, false)
  const unavailable = L.generateButton({
    ...base,
    price: { ...ready, status: "unavailable", credits: null },
  })
  assert.equal(unavailable.disabled, true)
  assert.equal(unavailable.cost, null)
  assert.match(unavailable.reason, /isn't available/)

  assert.equal(L.expectedCostOf(ready), 60)
  assert.equal(L.expectedCostOf({ ...ready, estimated: true }), undefined)
  assert.equal(
    L.expectedCostOf({ ...ready, credits: 0, waived: true }),
    undefined
  )
  assert.equal(
    L.expectedCostOf({ ...ready, status: "unavailable", credits: null }),
    undefined
  )
})
