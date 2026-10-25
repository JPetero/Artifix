# Higgsfield Studio template: engineering notes for Artifix

Source: `_reference/app-templates` (origin `https://github.com/higgsfield-ai/app-templates`, HEAD `2b6343a`, 2026-10-16; shallow clone, so git needs `-c core.longpaths=true` on this machine).
Audience: the engineer doing **Phase 1: strip BYOK, the device cookie and IndexedDB, and keep the `useRuns` interface**.
All paths below are relative to `_reference/app-templates/` unless they start with `docs/` or `_reference/`.

---

## 0. Quick answers

| Question | Answer (source) |
| - | - |
| LICENSE file? | **None.** The working tree has no `LICENSE*`/`COPYING*`, `git ls-tree -r HEAD` has none, `package.json` has no `license` field and sets `"private": true`, and README never mentions a license. Sibling repos *do* have licenses: `_reference/cli/LICENSE` (MIT), `_reference/skills/LICENSE` (MIT), `_reference/higgsfield-client/LICENSE` (Apache-2.0), `_reference/higgsfield-js/package.json` `"license": "MIT"`. See §10. |
| What does `registry.json` register under `studio`? | `registry:block` "Studio" with **no files of its own**. It only has `registryDependencies: ["higgsfield-ai/app-templates/studio-bare", "higgsfield-ai/app-templates/models"]`. `studio-bare` carries every file (128 entries, all `target: "~/<same path>"`, so they land at the project root), `dependencies` (`@base-ui/react@^1.8.0`, `@tanstack/react-virtual@^3.14.13`, `class-variance-authority@^0.7.1`, `zustand@^5.0.15`), `devDependencies` (`eslint@^9.39.5`), `envVars` (`HF_API_BASE_URL=https://api.higgsfield.ai`) and a post-install `docs` message. `models` comes from `include: ["generation/catalog/models/registry.json"]` (an "All models" item plus one item per model file). |
| What does `pnpm dlx shadcn@latest init -t next -n <slug> --no-monorepo -y higgsfield-ai/app-templates/studio` produce? | Going by README §"One command, new project" ("Run from a directory that is not already a project … then `cd my-studio && pnpm dev`"), **`-n <slug>` creates a new subfolder `./<slug>/`**. `-t next` uses shadcn's Next.js app template, which supplies `package.json`, `tsconfig`, `components.json`, `lib/utils.ts` and so on. `--no-monorepo` makes a single app, and `-y` accepts the defaults. The template files are then written on top at the root (no `src/`, on purpose: README §Layout). `HF_API_BASE_URL` goes into `.env.local`, and the `studio-bare` `docs` text is printed. The first `pnpm dev`/`build` runs `syncModels()` from `next.config.ts`, which generates `generation/catalog/models.generated.ts` and `generation/catalog/models/registry.json`. The registry address resolves against the GitHub default branch, and `#ref` pins a version (README). **Not run. This comes from the README and registry.json only.** |
| Files the scaffold does NOT get (not in `studio-bare.files` and not in the `models` item) | `package.json` (and its scripts `typecheck`, `test`, `models`, `registry:build`, `prebuild`), `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.prettierrc`, `.prettierignore`, `.gitignore`, `eslint.config.mjs`, `postcss.config.mjs`, `tsconfig.json`, `components.json`, `lib/utils.ts`, `app/favicon.ico`, `README.md`, `.env.example`, `registry.json`, `tests/*`. `generation/catalog/models.generated.ts` and `models/registry.json` are not shipped either; `syncModels()` writes them on the first `dev`/`build`. Whatever shadcn's `-t next` app template supplies for these is unverified. Risk: `components/ui/*.tsx` import `cn` from the **`cn` npm package** (`import { cn } from "cn"`), but `cn` is not in `studio-bare.dependencies`. Verify after scaffolding. |
| pnpm / packageManager pin | **Not pinned.** There is no `packageManager` and no `engines` in `package.json`. `pnpm-lock.yaml` is `lockfileVersion: '9.0'`. `pnpm-workspace.yaml` uses an `allowBuilds:` map (`sharp: true`, `unrs-resolver: true`, `msw: false`), which needs a recent pnpm (older versions ignore it). README: tests need Node.js 22.15+ (they use `module.registerHooks`). pnpm is not installed on this machine, but corepack 0.35.0 is. |
| Higgsfield base URL | `process.env.HF_API_BASE_URL`, read server-side only (`generation/actions.ts:87`, `app/api/upload/route.ts:40`). The default is `https://api.higgsfield.ai` (`.env.example`, `registry.json` envVars). The submit URL is `${baseUrl}/${model path}` (`generation/platform.ts:98`), with the trailing slash stripped from the base. |
| Auth header format | `Authorization: Key ${apiKey}` (`generation/credentials.ts:49-51`), where `apiKey` is one pasted string (trimmed; visible ASCII only, `/[^\x21-\x7E]/` rejects spaces and control characters). The docs require `Authorization: Key <key-id>:<key-secret>` (`_reference/hf-docs/pages/authentication.md`, `api-reference__headers.md`, `openapi.json` `securitySchemes.authKey`). The template is compatible only if the pasted string is `id:secret`, which its test also covers (`tests/credentials.test.mjs:11`). |
| npm registry | `.npmrc` → `registry=https://socket.higgsfield.xyz/npm/` (Higgsfield's internal proxy). **Delete it in Artifix.** The lockfile has no `socket.higgsfield` tarball URLs. |

---

## 1. Versions & scripts

`package.json` (template repo):

- Runtime: `next 16.3.8`, `react`/`react-dom 19.2.8`, `@base-ui/react ^1.8.0` (lock 1.8.0), `@tanstack/react-virtual ^3.14.13`, `zustand ^5.0.15`, `class-variance-authority ^0.7.1`, `cn ^0.4.0`, `lucide-react ^1.48.0`, `shadcn ^4.21.0`, `tw-animate-css ^1.4.0`.
- Dev: `tailwindcss ^4` (lock 4.3.3) with `@tailwindcss/postcss`, `typescript ^5` (lock 5.9.3), `eslint ^9.39.5` with `eslint-config-next 16.3.8` (core-web-vitals and typescript flat configs, `eslint.config.mjs`), `prettier ^3.9.6` with `prettier-plugin-tailwindcss` (`.prettierrc`: no semicolons, double quotes, es5 trailing commas, width 80, `tailwindFunctions: ["cn","cva"]`).
- Scripts: `dev` = `next dev`; `build` = `next build`, with `prebuild` = `pnpm registry:build` (= `node scripts/sync-models.mjs && shadcn build`; **drop this in Artifix**); `start`; `lint` = `eslint`; `format`/`format:check`; `typecheck` = `tsc --noEmit`; `test` = `node --test tests/*.test.mjs`; `models` = `node scripts/sync-models.mjs`.
- `tsconfig.json`: `strict`, `moduleResolution: bundler`, `paths: {"@/*": ["./*"]}` (root alias, no `src/`), `target ES2017`.
- `next.config.ts` calls `syncModels()` on every load and `watchModels()` in dev, and sets `{ agentRules: false }`.
- `components.json`: style `base-nova` (shadcn on Base UI), `rsc: true`, css `app/globals.css`, baseColor `neutral`, iconLibrary `lucide`, aliases `@/components`, `@/lib/utils`, `@/components/ui`, `@/lib`, `@/hooks`.
- `postcss.config.mjs` has only `@tailwindcss/postcss`.

## 2. Directory map

```
app/layout.tsx              next/font (Space Grotesk, Inter, IBM Plex Mono); <html data-theme="default-dark" class="dark …">; metadata "Studio"; themeColor #131416
app/page.tsx                MODELS.length === 0 ? <NoModels/> : <StudioTemplate/>
app/globals.css             tailwind + tw-animate-css + shadcn/tailwind.css + quanta + theme.css + studio/prompt-box.css; .studio-glow, .studio-tile
app/api/upload/route.ts     SERVER: POST {contentType} → Higgsfield signed upload ticket (uses cookie key)
proxy.ts                    Next 16 proxy (middleware): mints hf_device cookie (never read anywhere)
layouts/studio.tsx          StudioTemplate: the whole screen + all state wiring (555 lines)
components/studio/          building blocks (see §3); gallery/ = private internals of UserGenerations; template-picker.tsx = TemplateItem/TEMPLATES/TemplateCard/ExamplePresets
components/ui/              shadcn/Base UI primitives: button dialog dropdown-menu input label select slider tabs tooltip
generation/actions.ts       "use server": save/clear/hasPlatformCredentials, submitGeneration, getGenerationStatuses, cancelGeneration
generation/platform.ts      createPlatformClient (fetch wrapper): createUpload, submit, status, cancel; PlatformError
generation/poll.ts          client-side batched poller (watchRequest/stopWatching)
generation/upload.ts        browser: uploadMedia(file) → /api/upload → PUT to signed URL → {url}
generation/upload-contract.ts  MIME allow-list, UploadTicket parse/validate
generation/credentials.ts   api_key httpOnly cookie codec + "Key …" header builder
generation/device.ts        hf_device cookie helpers
generation/to-platform.ts   validate + map GenerationPlane → {path, body}
generation/plane.ts         assemblePlane() from stores. DEAD CODE (no importers)
generation/stores/          zustand+persist(localStorage): active.ts (surface/model/batch), settings.ts (byModel); media.ts, prompt.ts (only used by dead plane.ts); browser-storage.ts (SSR-safe localStorage adapter)
generation/catalog/         types, index (MODELS/getModel/defaultModel), mappers, media-inputs, parse-settings, defaults (imageModel/videoModel/t2v), tokens (aspect lists)
generation/catalog/models/  one file per family (28 files → 38 ModelEntry); registry.json + ../models.generated.ts are GENERATED
lib/studio/use-runs.ts      the generation controller hook (§4)
lib/studio/history.ts       RunRecord type + IndexedDB load/save ("history.v1", max 400) + aspectFromSettings
lib/studio/kv.ts            tiny IndexedDB KV (db "studio", store "kv"); memory fallback in SSR
lib/studio/projects.ts      useProjects zustand persist "hf.projects.v1"
lib/studio/uploads.ts       useUploads zustand persist "hf.uploads.v1" (max 200) + uploadAsset/kindOf + AssetSelection/AssetLibraryItem types
lib/studio/gallery-items.ts RunRecord → GalleryItem[] / AssetLibraryItem[]
lib/studio/download-media.ts  fetch→blob→<a download>, fallback open-in-tab
lib/utils.ts                export { cn } from "cn"
styles/quanta/**            vendored Quanta tokens (primitives → theme → tailwind bridge → component skins)
styles/theme.css            Quanta → shadcn variable mapping (dark only)
styles/studio/prompt-box.css  q-prompt-box-* utilities
scripts/sync-models.mjs     barrel + models registry generator / dev watcher
public/model-icons/*.svg    14 brand icons; public/presets/placeholder-{1..4}.svg (must be replaced)
tests/                      credentials, media-inputs, upload (node:test, imports .ts directly)
```

## 3. Component contracts

Rule (`components/studio/AGENTS.md`): **"Import these; do not fork or hand-roll replacements. Missing a prop? Extend the component here, backward compatible."**

### Screen: `StudioTemplate` (`layouts/studio.tsx`)
- Props: `{ title?: string = "Studio"; headline?: string = "Turn any idea into images and video" }`.
- State: `view: StudioView`, `collapsed`, `prompt`, `media: MediaItem[]`, `keyOpen`, `keyConfigured`, `canceling`, `localError`; it also reads the `useActive`/`useSettings`/`useProjects`/`useUploads` stores and `useRuns()`.
- Builds `prepared = {plane, error}` by running `toPlatform(plane)` client-side on every change (the same validation as the server) → `generateDisabled`/`disabledReason`/dock `error`.
- `generating = runs.running.length > 0`. **Only one batch can be in flight per browser.** Generate early-returns while generating, the CTA becomes Cancel, and Cancel cancels *all* running runs (`studio.tsx:377-414`). Home → after the first submit it switches to `{kind:"all"}`, and a project view tags `projectId` and `touch()`es the project.
- `HomeState` = dot field + glow + `HeroComposition` (latest 3 ready, falling back to placeholders) + h1 + inline dock + Tabs(Explore|My Projects). `FeedState` = `UserGenerations` plus a floating `skin="glass"` dock over a bottom gradient scrim (dock height measured with a ResizeObserver).

### `StudioSidebar` (`sidebar.tsx`)
- Props: `title, logo?, view, onViewChange, projects: MyProjectsProject[], onCreateProject(name), onRenameProject(id,name), onDeleteProject(id), collapsed, onCollapsedChange, keyConfigured, onOpenKey`.
- `StudioView = {kind:"home"} | {kind:"all"} | {kind:"project"; projectId}`.
- Renders: a logo tile (lime `bg-primary`) and the title, the collapse toggle (w-64 ↔ w-14, tooltips when collapsed), Home and All Generations rows, the "Projects" header with a `+` (ProjectCreateModal), project rows (cover or initial, count, hover `ProjectActions`), an empty "No projects yet.", and the **key status row** (KeyRound with a lime/red dot, "API key saved"/"Connect API key").

### `StudioPromptBox` (`studio-prompt-box.tsx`). `MAX_INLINE_SETTINGS = 1`
```ts
export interface StudioPromptBoxProps {
  surfaces: Surface[]; surface: Surface; onSurfaceChange: (surface: Surface) => void
  models: ModelEntry[]; model: ModelEntry; onModelChange: (id: string) => void
  settings: Record<string, unknown>; onSettingChange: (key: string, value: unknown) => void
  inputMode?: string; media: MediaItem[]
  onMediaAdd: (role: MediaRole | "auto", selection: AssetSelection[]) => void
  onMediaRemove: (id: string) => void
  onMediaRoleChange: (id: string, role: "reference" | "start" | "end") => void
  library: { items: AssetLibraryItem[]; onUpload: (file: File) => Promise<AssetSelection> }
  placeholder?: string; prompt: string; onPromptChange: (value: string) => void
  cost?: ReactNode            // passed to PromptBox.Generate; NOT wired by the layout today
  onGenerate: () => void; onCancel: () => void
  generating?: boolean; canceling?: boolean; generateDisabled?: boolean; disabledReason?: string
  error?: ReactNode; skin?: "plain" | "glass"; className?: string  // default "w-[830px] max-w-full"
}
```
- Renders: the mode rail (Video/Image, hidden if fewer than 2 surfaces). The body holds attached-media chips (references as 48px thumbs or audio chips with play/pause, ⋯ role menu only for images when the model has ≥2 image roles, × remove, a "clear all" when there are more than 1), a textarea (Ctrl/Cmd+Enter submits), the error line (`role="alert"`, `text-q-state-error-fg`) and an actions row: `+` ReferencePicker (AssetLibraryModal multi, disabled when no capacity), Model PillSelect (icon `/model-icons/<icon>.svg`), **one** headline enum pill (`headlineSetting()`: first enum key matching `/aspect|ratio/`, else the first enum) and the SettingsDialog pill. Next come frame/source upload tiles (`PromptBox.Upload` for `start`/`end`/`source` roles), then the Generate CTA: label "Generate" / "Cancel" / "Cancelling…", `disabled = canceling || (!generating && generateDisabled)`, `title = disabledReason`.
- Slot rule: `mediaSlots()` = roles among `start|end|source`, plus `video`/`audio` when their cap is exactly 1; everything else goes through the mixed picker.

### `PromptBox` primitive (`prompt-box.tsx`)
`PromptBox.{Root(surface?: "plain"|"glass"), ModeRail(hidden?), Mode(active?, hidden?, start?, render?), Body(surfaceClassName?), Field(textarea, rows=1), Actions, Pill(start?, end?, iconOnly?, hidden?, render?), Uploads(hidden?), Upload(label?, src?, mediaType?: "image"|"video"|"audio", alt?, hidden?, add?, render?), Generate(cost?, oldCost?, start?, children="Generate", render?)}`. `Root` hoists `ModeRail` out of the dock. `Generate` shows a Sparkle glyph plus `oldCost` (struck through) and `cost` when either is set. This matches the live site's "GENERATE 8.5 6.5" (`docs/screens/image-1440.txt`).

### `AssetLibraryModal` (`asset-library.tsx`)
- Props: `trigger: ReactElement; items: AssetLibraryItem[]; onUpload(file) => Promise<AssetSelection>; maxSelections? = 1; kindLimits?: Partial<Record<AssetKind, number>>; excludeIds?: string[] (matched against src); accept?: AssetKind[]; defaultOpen?` & exactly one of `onSelect(selection)` | `onSelectMany(selection[])`.
- Renders: an xl dialog with tabs Uploads, Images, Videos and Audio (filtered by `accept`), a count, search, a 5-column grid (first tile = Upload), drag-and-drop on the Uploads tab, per-kind limit errors and a multi-select footer ("N selected", Clear selection, Add N). Upload MIME accept: `image/jpeg,jpg,png,webp,gif`, `video/mp4`, `audio/wav,x-wav,.wav`. Closing is blocked while uploading. `commit` errors from `onSelect*` (e.g. `mergeReferences` throwing) show inline.

### `SettingsDialog` (`settings-dialog.tsx`)
- Props: `{ trigger, model, values, onChange(key, value) }`. Renders every `model.settings` entry: enum → Select, range → Slider (with value readout and `step ?? 1`), boolean → switch (`bg-q-brand-primary` when on). Shows "This model has no settings." when empty. Exports `settingLabel(key)` (camelCase/snake → "Sentence case").

### `GenerationCard` / `GenerationTile` / `CardActions` (`generation-card.tsx`)
- `GenerationCardState = "ready" | "generating" | "failed"` (no separate nsfw/canceled state: those arrive as `failed` plus a `failureLabel`).
- `GenerationTileProps`: `state?, generation?: GenerationDetail, src?, alt?, media?, title?, generatingLabel? = "Generating", failureLabel?, actions?: CardAction[], children?, openable?, openLabel?, className?, style?, onMouseEnter/Leave?, onFocus/onBlur?`.
- `generating` shows the `.studio-glow` pulsing top 45% and a `role="status"` pill (spinner + "Generating" in lime). `failed` shows a neutral tile "Generation unavailable" with the `failureLabel` underneath (default "The generation did not produce previewable media."). `ready` shows the media, an optional bottom title gradient, a full-bleed button that opens `GenerationDetailModal` (when `generation` is set and `openable !== false`) and a `CardActions` hover rail.
- `CardAction = { id, label, icon: LucideIcon, onSelect?, danger? }`. `CardActions({actions, max = 3})`: when overflowing it shows `max-1` inline plus a ⋯ dropdown. **An `id === "download"` action with no `onSelect` auto-downloads** `generation.src ?? src`.

### `GenerationDetailModal` (`generation-detail.tsx`)
- Props: `{ trigger: ReactElement; generation: GenerationDetail; rows?: GenerationDetailRow[]; actions?: ReactNode }`. `GenerationDetail = { src; mediaType?: "image"|"video"; poster?; aspectRatio?; prompt?; model?; createdAt?; settings? }`.
- A full-screen Base UI dialog: blurred backdrop, media stage (video `controls autoPlay loop`), a right panel (360px on md+) with Prompt, a details `dl` (Model, Type, Created, then every setting) and the default footer Download (lime) + Copy prompt + Share (Web Share, else copy URL).

### `UserGenerations` (`user-generations.tsx`): the only feed
- Props: `{ items: GalleryItem[]; title?; emptyState: ScreenEmptyStateContent; hasMore?; loadingMore?; onLoadMore?: () => void | Promise<unknown>; onDelete?(item) }` → `<JustifiedGallery grouped={false} …/>`. **Infinite scroll is already supported** (the layout does not use it, because useRuns loads everything).
- `GalleryItem = { id; runId; projectId?; createdAt; kind: "image"|"video"; status: "ready"|"generating"|"failed"; src (still / poster, may be ""); videoSrc?; width; height (ratio only); failureLabel?; prompt; alt; modelLabel; settings; groupId; groupLabel }` (`gallery/gallery-types.ts`).
- Gallery internals: `DENSITY_ROW_HEIGHTS = [220, 280, 360, 460, 580]`, default index 1, gap 6px, overscan 400px, load-more margin 1200px. Rows are virtualized, tiles are `memo`, and loaded media stays mounted. A video tile shows its poster and plays muted on hover/focus unless reduced motion is on. Ready tile actions: Download, Copy prompt, Share, Delete (danger). A failed tile gets only a hover trash button.

### Others
- `ScreenEmptyState({ images: [s,s,s], title, description, action?, className? })`: dot-fade backdrop plus a 3-image composition.
- `HeroComposition({ images: readonly [string,string,string], alt? })`: 372×106 three-frame hero.
- `template-picker.tsx`: `TemplateItem = { id; title; subtitle; category; kind: "image"|"video"; images: [s,s,s]; icon: LucideIcon; prompt; modelId?; settings? }`. `TEMPLATES` has 4 placeholders. `TemplateCard({ template, variant?: "single"|"triptych", onTry, tryLabel? })`, `ExamplePresets({ items, onUse, tryLabel?, className? })` (2-column grid).
- `MyProjects({ projects, generations: GalleryItem[], onCreateProject, onOpenAllGenerations, onOpenProject, className? })`: New-project card, an "All Generations" card and per-project mosaics (5 previews, "N generations • Private"). `MyProjectsProject = { id; name; generationCount; cover?; updatedAt? }`. Also exports `ProjectCard`.
- `ProjectCreateModal({ trigger, onCreate(name) })`, `ProjectActions({ projectName, onRename(name), onDelete(), className? })` (⋯ → Rename dialog / Delete confirm "Its generations stay in All Generations."). Names are trimmed, max 80 characters.
- `IconTile({ as: LucideIcon, gradient?: "blue"|"teal"|"purple"|"pink"|"orange"|"green"|"red"|"indigo"|string })`: a 24px nav tile.
- `KeyDialog({ open, onOpenChange, configured, onChange(configured) })`: password input, calls `savePlatformCredentials({api_key})` / `clearPlatformCredentials()`. **To be removed** (§7).
- `NoModels()`: shadcn install instructions shown when the catalog is empty. Replace the copy.
- `components/ui/*`: `Button` variants `default|outline|secondary|ghost|destructive|link`, sizes `default|xs|sm|lg|icon|icon-xs|icon-sm|icon-lg`. `DialogContent size: xs|sm|md|lg|xl|2xl` with `DialogHeader/Body/Footer(caption, full)/CloseButton/Title/Description`. `Input({start,end,invalid})`. `SelectTrigger({size, bare})`, `SelectContent({surface: "glass"|"solid", variant: "default"|"picker"})`. `Tabs({variant: underline|pill|segmented|soft, shape, tone})`, `TabsTrigger({start})`. `DropdownMenuItem({variant: default|destructive})`. All are Quanta-skinned (`q-*` classes).

## 4. `useRuns` interface (`lib/studio/use-runs.ts`)

The hook has **no explicit return annotation**. This is the exact inferred signature (from `return { records, running, loaded, error, submit, cancel, remove, setError }`, line 123):

```ts
export function useRuns(): {
  records: RunRecord[]                 // newest first; all history (no paging)
  running: RunRecord[]                 // records.filter(r => r.status === "running")
  loaded: boolean                      // history load finished (unused by layout)
  error: string | null                 // last submit/cancel error (shown in dock)
  submit: (plane: GenerationPlane, projectId?: string) => Promise<RunRecord | null> // null = failed, error set
  cancel: (id: string) => Promise<void>   // no-op unless status === "running"
  remove: (id: string) => void            // local delete only (no platform call)
  setError: React.Dispatch<React.SetStateAction<string | null>>   // unused by layout
}
```

```ts
// lib/studio/history.ts (verbatim)
export type RunStatus = "running" | "completed" | "failed"
export interface RunRecord {
  id: string
  /** Platform request id; running rows resume their poll from it after a reload. */
  requestId: string
  surface: Surface
  modelId: string
  modelLabel: string
  prompt: string
  settings: Record<string, unknown>
  /** Owning project, when generated from a project view. */
  projectId?: string
  /** Aspect ratio as width / height, used by the justified feed before media loads. */
  aspect: number
  status: RunStatus
  /** Result URLs: one video or N images. */
  urls: string[]
  error?: string
  createdAt: number
}
```

Behaviour to preserve:
- `submit`: `submitGeneration(plane)` (server action) → a record with `id = requestId = queued.requestId`, `status: "running"`, `aspect = aspectFromSettings(settings)` (reads `aspect_ratio ?? aspectRatio ?? ratio`), prepended, then `watch()`.
- `watch`: `watchRequest(requestId, { deadline: createdAt + 15 min })` → `settle(status)`. Settle mapping: `completed` with ≥1 URL → `{status:"completed", urls}` (images then video). `nsfw` → `failed`, "Blocked by the content filter". `canceled` → `failed`, "Canceled". Anything else → `failed` with `error.detail ?? error.message ?? error` (string) or "The generation did not produce media". A poll rejection becomes `failed` with its message.
- `cancel`: `cancelGeneration({ requestIds: [requestId] })`. On success it immediately marks `failed`, "Canceled". On a platform 400 (already processing) it sets `error` and the run keeps polling.
- Mount: `loadHistory()` → `setRecords`, `loaded = true`, re-watch every `running` record. Unmount: `stopWatching()`. An effect calls `saveHistory(records)` on every change once loaded.
- Consumers: only `layouts/studio.tsx` (`records`, `running`, `error`, `submit(...).then(record)`, `cancel(id)`, `remove(item.runId)`). `gallery-items.ts` consumes `RunRecord`.

## 5. Catalog contract (`generation/catalog/*`)

```ts
// types.ts (verbatim apart from line wrapping)
export type Surface = "image" | "video"
export type MediaKind = "image" | "video" | "audio"
export type MediaRole =
  "start" | "end" | "reference" | "video" | "audio" | "source"
export type MediaItem = { id: string; url: string; role: MediaRole; kind?: MediaKind; name?: string }
export type MediaMode = { id: string; label: string; roles: Partial<Record<MediaRole, number>>; requireAny?: boolean }
export type SettingField =
  | { type: "enum"; values: readonly string[]; default: string }
  | { type: "range"; min: number; max: number; default: number; step?: number }
  | { type: "boolean"; default: boolean }
export type PlatformPaths = { text?: string; image?: string; firstLast?: string; reference?: string }
/** Platform request: model path (appended to HF_API_BASE_URL) and JSON body. */
export type PlatformRequest = { path: string; body: Record<string, unknown> }

export type ModelEntry = {
  id: string
  surface: Surface
  label: string
  roles: Partial<Record<MediaRole, number>>
  mediaModes?: MediaMode[]
  requiredRoles?: MediaRole[]
  requirePrompt?: boolean
  settings: Record<string, SettingField>
  /** Submit paths when the shared mapper is enough. Soul, Kling 3, and Seedance keep custom maps. */
  paths?: PlatformPaths
  /** Custom mapper; wins over `paths`. */
  toPlatform?: (plane: GenerationPlane) => PlatformRequest
  /** Brand file name in /public/model-icons (without .svg). */
  icon?: string
  /** Picker order, lower first. Unset sorts last. */
  order?: number
}

export type GenerationPlane = {
  model: string
  inputMode?: string
  prompt: { text: string }
  media: Partial<Record<MediaRole, MediaItem[]>>
  settings: Record<string, unknown>
}
```

How it fits together:
- **Model files**: each `models/<name>.ts` default-exports a `ModelEntry` or a `ModelEntry[]`. `roles` are per-role caps, and `0`/absent means unsupported. Settings keys are **camelCase UI keys**, and the mapper translates them to API snake_case.
- **`index.ts`**: `MODELS` (from the generated barrel, flattened and sorted by `order`), `getModel(id)` (throws on unknown), `defaultModel()` (first video model, else the first).
- **`parseSettings(model, raw)`**: for each declared field, take the raw value if its type matches, else the default. An enum value outside `values` or a number outside `[min,max]` **throws** `Invalid <key>`. Unknown keys are dropped. It runs client-side (`studio.tsx` prepared plane) and again server-side (`actions.ts:45`).
- **`toPlatform(plane)`** (`generation/to-platform.ts`): runs `validateMedia(model, media, inputMode)`, then the `requirePrompt` check, then `model.toPlatform ?? mapByPaths(plane, model.paths)`, else throws.
- **`mapByPaths`** (`mappers.ts`): the body is `{prompt, aspect_ratio?, resolution?, duration?}` taken from `settings.aspectRatio/resolution/duration`. Path choice, in order: `firstLast` if a start or end frame is present (`first_frame_url`, `last_frame_url`); `image` if a start frame is present (`image_url`, `last_image_url`); `reference` if refs or videos are present (`image_urls`, `video_urls`); `text` (plus `image_urls` if refs); then fallbacks image → reference → firstLast. Custom mappers: `mapSeedance(plane, prefix)` (`/image-to-video` with `image_url`/`end_image_url`, `/reference-to-video` with `image_urls`/`video_urls`/`audio_urls`, `/text-to-video`; frames and refs cannot be mixed), `mapSeedanceSource` (edit/extend with `video_url`), Soul (`batch_size: Number`), Kling 3 (`sound: "on"|"off"`, `cfg_scale`, `multi_shots`), Kling motion (`keep_original_sound: "yes"|"no"`).
- **`defaults.ts`** factories: `imageModel(id,label,paths,extra)` = `roles {reference: 8}`, `aspectRatio ["auto","1:1","4:3","3:4","16:9","9:16"]` (default 1:1), `resolution ["1k","2k","4k"]`. `videoModel(id,label,roles,paths,extra)` = `aspectRatio ["16:9","9:16","1:1"]`, `resolution ["720p","1080p"]`, `duration` range 4–10 (default 5). `t2v(path)` derives `image: …/image-to-video` only when the path ends with `/text-to-video`. **These generic defaults do not come from the docs schemas (see the table below).**
- **`media-inputs.ts`**: `MEDIA_ROLES`, `ROLE_LABEL`, `ROLE_KIND` (source/video → video, start/end/reference → image, audio → audio), `REFERENCE_ROLE` (image → reference, video → video, audio → audio). `inputRoles(model, mode)` returns the mode's roles. `groupMedia`. `mergeMedia(current, role, selected, max)` replaces for single slots, de-duplicates by URL and throws when over the cap. `mergeReferences(current, selected, roles)` routes by kind and is atomic: it throws if any kind is unsupported or over its cap. `inferInputMode(model, media)` takes the mode of the first frame role, else the mode of the first item's role. `changeImageRole(model, media, id, role)` demotes the previous holder to reference. `validateMedia(...)` checks caps, URL `^https?://`, kind match, `requiredRoles` and `mediaModes.requireAny`.
- **`tokens.ts`**: `SOUL_ASPECT = 9:16,16:9,4:3,3:4,1:1,2:3,3:2`; `SEEDANCE_ASPECT = 16:9,4:3,1:1,3:4,9:16,21:9`.
- **`scripts/sync-models.mjs`**: `syncModels()` scans `models/*.ts` (not `.d.ts`) in sorted order and writes `models.generated.ts` (`import m0 from "./models/<name>"` …, `installed.flat().sort(by order)`) and `models/registry.json` (an "All models" item plus one per file, `meta.ids` and labels scraped by regex from top-level `  id:`/`  label:` or the `imageModel(`/`videoModel(` arguments, and `surface` = image if the file contains `imageModel(` or `surface: "image"`). It only writes when content changed. `watchModels()` (dev only) uses `fs.watch` with a 150ms debounce. Both are called from `next.config.ts`. **Never hand-edit `models.generated.ts`.**

### Catalog vs docs schemas (checked)
I ran every installed `ModelEntry` through the template's own `toPlatform()` with default settings, once per input scenario its roles allow, and compared the result with `docs/higgsfield-model-schemas.json` (scratch script, read-only). Summary:

| Status | Models |
| - | - |
| Paths and bodies match the docs | `soul-2`, `soul-cinema`, `seedance-2` (2.0 base), `seedance-2.5` (+edit/extend; the docs also allow `resolution: "1080p"`, which the template omits), `kling-3-turbo/std/pro/4k` |
| **Undocumented REST path** (no docs page, so we cannot send these yet) | `dop` → `higgsfield-ai/dop/lite`; `flux-2` → `flux-2-pro`; `flux-3` → `blackforestlabs/flux-3/{text,image}-to-video`; `seedance-2-fast` → `bytedance/seedance-2.0/fast/*`; `seedance-2-mini` → `bytedance/seedance-2.0/mini/*` (the CLI's `flux_2`/`seedance_2_0_mini` are job-set types, not REST paths) |
| Required input not enforced (text-only submit hits an endpoint that needs media; add `requiredRoles`) | `kling-2.5` (`image-to-video` needs `image_url`), `kling-o1` (`omni/first-last-frame` needs `first_frame_url`), `kling-3-motion-std/pro` (need `image_url` and `video_url`) |
| Sends params the endpoint does not declare | `ideogram-4` (`resolution`, `image_urls`; `additionalProperties:false`), `recraft-4.1`, `qwen-image-3` and `z-image-turbo` (`image_urls` with refs; `additionalProperties:false`), `minimax-hailuo-2.3` (`aspect_ratio`, `resolution`), `kling-2.5` (`aspect_ratio`, `resolution`), `kling-2.6`/`kling-o1`/`kling-o3` (`resolution`), `wan-2.6` t2v/i2v and `wan-2.7`/`happy-horse-*`/`pixverse-6` i2v (`aspect_ratio`), `grok-imagine-video-1.5` (`video_urls`) |
| Enum/range values the API rejects | `minimax-h3` resolution `720p` (docs: `["2K"]`) and duration 4 (docs 5–15); `minimax-hailuo-2.3` duration 5 (docs `[6,10]`); `ltx-2.5-*` duration 5 (docs `[6,8,10]`, required) and aspect `1:1`; the `imageModel` "auto" aspect and `1k/2k/4k` resolution are wrong for most image models (Ideogram, Recraft, Qwen, Z-Image reject "auto"; Grok, Qwen, Z-Image stop at `2k`; Recraft V4.1 accepts only `1k`); `wan-2.6` duration is an enum `[5,10,15]`; `kling-2.5`, `kling-2.6` and `kling-o1` (Omni first-last-frame) duration is an enum `[5,10]`, so the template's 4–10 slider sends invalid values everywhere except 5 and 10 |
| Ranges narrower than docs (harmless but incomplete) | the wan, happy-horse, pixverse, grok-video and kling-o3 durations, and minimax-h3 above 10 s (docs go to 15); many models lack documented aspect ratios or resolutions |

The docs also have **84 workflows**, many of which have no template entry (e.g. kling o3/omni image-reference, video-reference and video-edit; wan/happy-horse/minimax-h3 reference-to-video; ltx image-to-video; qwen edit; recraft pro/utility; kling 2.6 motion control; soul standard; ads/cinema/marketing studio; genjutsu).

## 6. Generation client

**`generation/platform.ts`**, server-only usage:
- `createPlatformClient({ apiKey, baseUrl, fetch? })` sends JSON with `Authorization: Key <apiKey>`. It `console.info`s the request and response (it logs request **bodies including prompts and media URLs**, and skips only the body of the upload response). Non-2xx throws `PlatformError(status, body)`, whose message is `body.detail` if it is a string, else "Platform request failed (status)". **A 422 validation error (where `detail` is a list) therefore shows only the generic message.**
- `submit(model, input)` → `POST /${model}`. `model` must match `/^[a-z0-9][a-z0-9._/-]*$/i` with no `..`. It returns `QueuedGeneration {status, requestId, statusUrl, cancelUrl}` (from `request_id`/`status_url`/`cancel_url`; `expires_after` is ignored). **There is no `Idempotency-Key`, no `hf_webhook` and no `Hf-Expires-After`.**
- `status(id)` → `GET /requests/{id}/status` → `GenerationStatus {status, requestId, images?: {url}[], video?: {url}, error?}`. **`audio`/`audios`, `expires_at` and extra artifacts are dropped.**
- `cancel(id)` → `POST /requests/{id}/cancel` with `{}` (docs: 202 with an empty body; 400 once processing has started).
- `createUpload(contentType)` → `POST /files/generate-upload-url {content_type}` → a validated `UploadTicket`.

**`generation/actions.ts`** ("use server"), the server boundary:
- `submitGeneration(plane)`: `getModel` → `parseSettings` → `toPlatform` → `client.submit(path, body)`.
- `getGenerationStatuses({requestIds})`: one `Promise.all` fan-out. Each item is `{requestId, status}` or `{requestId, error}` (`StatusResult`).
- `cancelGeneration({requestIds:[id]})`.
- `save/clear/hasPlatformCredentials` and `readCredentials()` (cookie plus `HF_API_BASE_URL`; throws `MissingCredentialsError` "Connect your Higgsfield API key").
- **No auth and no ownership check.** Any request ID can be polled or cancelled. That is fine with BYOK and an **IDOR with a shared server key.**

**`generation/poll.ts`** (client module calling the server action):
- `watchRequest(requestId, {deadline?})` returns a de-duplicated promise. A single timer runs a round every `POLL_INTERVAL_MS = 4000`, sending **one** `getGenerationStatuses` for all waiting IDs (Next serializes server actions per client, so per-run polls would block submit).
- `TERMINAL = completed|failed|nsfw|canceled`. Per-item errors reject only that waiter. `MAX_MISSES = 3` consecutive failed rounds reject all waiters. The deadline (default `POLL_DEADLINE_MS` = 10 min; useRuns passes createdAt + 15 min) rejects with "timed out waiting for the platform". `stopWatching()` drops all waiters without settling them.
- The docs recommend instead starting at 2s, multiplying by 1.5 up to 10s, adding jitter, and preferring webhooks in production (`_reference/hf-docs/pages/concepts__polling.md`).

**Upload flow** (`generation/upload.ts` → `app/api/upload/route.ts` → `platform.createUpload`):
1. In the browser, `uploadMedia(file)` checks the MIME against the allow-list (`image/jpeg|jpg|png|webp|gif`, `audio/wav|x-wav`, `video/mp4`; it matches the docs list exactly), then `POST /api/upload {contentType}`.
2. The route rejects a cross-origin `Origin` with 403, validates the type (400), reads the cookie key (401 "Connect your Higgsfield API key in the sidebar…") and `HF_API_BASE_URL` (503), then calls Higgsfield. It maps 401/403 → "rejected your API key", 429 → "rate limit", anything else → 502. It returns the ticket with `Cache-Control: no-store`.
3. `parseUploadTicket` requires https `upload_url`/`public_url` without userinfo, `content_type` equal to the requested type, `upload_headers` as an object of strings with no `authorization`/`cookie`, and the `Content-Type` header equal to the type.
4. The browser `PUT`s to `upload_url` with exactly `upload_headers`, `credentials: "omit"`, and the file as the body. On a non-OK response it throws "Reference upload failed (status)". It returns `{url: public_url}` only after success.
5. `uploadAsset(file)` (`lib/studio/uploads.ts`) wraps that into an `AssetLibraryItem {id: url, src: url, kind, name, source:"upload", createdAt}` and adds it to the persisted `useUploads` store.
- Docs: the upload URL expires after 1h, and the example headers include `x-amz-tagging: retention=temporary`, so **Higgsfield-hosted inputs are not a durable asset library.**

## 7. What to strip / replace (Phase 1)

| Thing | Files | Imported by | Phase 1 action |
| - | - | - | - |
| BYOK key dialog | `components/studio/key-dialog.tsx` | `layouts/studio.tsx` (import line 14; rendered at lines 547-552) | Delete. Replace with a sign-in prompt (Auth.js magic link) when signed out, and a "buy credits" prompt on insufficient credits. |
| Key status in layout | `layouts/studio.tsx`: `keyOpen`/`keyConfigured` state (275-276), `hasPlatformCredentials` effect (331-333), key gate in `handleGenerate` (389-392), sidebar props (517-518) | n/a | Swap for the session plus credit balance. |
| Sidebar key row | `components/studio/sidebar.tsx` props `keyConfigured`, `onOpenKey` and the row at 255-274 | `layouts/studio.tsx` | Extend backward-compatibly (e.g. `footer?: ReactNode`) or replace the row with an account/credits row. Layout rule #1 lists "the key status row" as a structural part, so keep *a* status row. |
| Credentials cookie (`api_key`) | `generation/credentials.ts` | `generation/actions.ts` (cookie name/options, codec, `MissingCredentialsError`), `generation/platform.ts` (`toAuthorizationHeader`), `app/api/upload/route.ts` (`decodeCredentials`, `PLATFORM_KEY_COOKIE`), `tests/credentials.test.mjs` | Replace with a server-only `getPlatformConfig()` that reads `HF_API_KEY_ID` + `HF_API_KEY_SECRET` (+ `HF_API_BASE_URL`) and builds `Key id:secret`. Keep the header-injection guard (`/[^\x21-\x7E]/`). Delete the cookie functions. |
| Credential server actions | `generation/actions.ts` `savePlatformCredentials`, `clearPlatformCredentials`, `hasPlatformCredentials`, `readStoredCredentials`, `readCredentials` | `key-dialog.tsx`, `layouts/studio.tsx` | Delete. Every remaining action calls `auth()` first, then checks run ownership and credits. |
| Upload route auth | `app/api/upload/route.ts` lines 33-46 | n/a | Session check instead of the cookie. Keep the response contract (`UploadTicket` shape) so `generation/upload.ts` and its tests keep working (R2 presign or the env-key Higgsfield presign; see Decisions). |
| Device cookie (`hf_device`) | `generation/device.ts`, `proxy.ts` | Only `proxy.ts` imports `device.ts`. Nothing reads the cookie. | Delete both. Reuse `proxy.ts` (Next 16 name for middleware) for Auth.js route protection if needed. |
| IndexedDB history | `lib/studio/kv.ts` (imported only by `history.ts`); `lib/studio/history.ts` (`loadHistory`/`saveHistory`; imported by `use-runs.ts`; `gallery-items.ts` imports `type RunRecord`) | n/a | Delete `kv.ts`. Keep the `RunRecord`/`RunStatus` types and `aspectFromSettings` (move them if needed). Replace load/save with server actions backed by MongoDB (user-scoped, newest first, cursor pagination). Drop the `saveHistory` effect in `useRuns`, because the server writes on submit and on status change. |
| Projects in localStorage (`hf.projects.v1`) | `lib/studio/projects.ts` (`useProjects`, `Project`) | `layouts/studio.tsx` | Same `create/rename/remove/touch` surface, backed by MongoDB (optimistic store or server actions). Note `create` is synchronous today and returns the `Project` (used for `setView`). |
| Uploads library in localStorage (`hf.uploads.v1`) | `lib/studio/uploads.ts` (`useUploads` persist) | `layouts/studio.tsx` (`useUploads`, `uploadAsset`, `AssetSelection`), `asset-library.tsx` (`kindOf`, types), `studio-prompt-box.tsx` (types), `gallery-items.ts` (type) | Keep the types, `kindOf` and the `uploadAsset(file): Promise<AssetLibraryItem>` signature. Persist the asset list in MongoDB (and the files in R2). |
| Dead code | `generation/plane.ts` (no importers), `generation/stores/media.ts` + `prompt.ts` (only used by `plane.ts`), `useActive.batch/setBatch/MAX_BATCH` (no UI) | n/a | Delete `plane.ts`, `media.ts` and `prompt.ts`. Keep `batch` if we build the live site's "1/4" batch pill. |
| Keep (per-viewer prefs) | `generation/stores/active.ts` (`hf.active.v2`), `settings.ts` (`hf.settings.v1`), `browser-storage.ts` | `layouts/studio.tsx`, `projects.ts`, `uploads.ts` | Keep. localStorage is right for the last model and settings. |
| Scaffold copy | `components/studio/no-models.tsx`, `README.md`, `app/layout.tsx` metadata, `TEMPLATES` (`components/studio/template-picker.tsx`), `/presets/placeholder-*.svg`, `app/favicon.ico`, `.npmrc`, `prebuild` script | n/a | Replace or remove (Definition of done). |
| Tests | `tests/credentials.test.mjs` (delete or rewrite for the env config), `tests/upload.test.mjs` (asserts `Authorization: Key test_api_key` on the platform client at line 42 and the BYOK "Connect your Higgsfield API key" message at lines 101–105; it calls `createPlatformClient` and `uploadMedia` directly and never exercises `app/api/upload/route.ts`; update), `tests/media-inputs.test.mjs` (keep) | n/a | Keep `node --test` (Node ≥22.15). |

## 8. Design tokens (actual values)

Theme pinning: `<html data-theme="default-dark" class="dark">` (`app/layout.tsx`). `styles/theme.css` maps Quanta to shadcn under `:root[data-theme="default-dark"]`, with resolved values from `styles/quanta/theme/color.css` and `primitives/color.css`:

| shadcn var | Quanta semantic | Value |
| - | - | - |
| `--background` | background-primary = cool-400 | `#131416` (also `viewport.themeColor`) |
| `--card`, `--sidebar` | background-secondary = cool-300 | `#1c1e21` |
| `--popover` | background-tertiary = cool-200 | `#2a2d32` |
| (secondary-strong / glass) | cool-250 / glass-dark | `#23262a` / `#23262abf` |
| `--foreground` | text-primary = grey-050 | `#ffffff` |
| `--muted-foreground` | text-secondary = grey-300 | `#828282` (tertiary grey-325 `#626262`) |
| **`--primary`**, `--ring`, `--sidebar-primary`, `--chart-1` | brand-primary / border-focus = lime-500 | **`#d1fe17`** |
| `--primary-foreground` | button-label-brand = grey-550 | `#1a1a1a` |
| `--secondary`, `--muted` | transparent-light-05 | `#ffffff0d` |
| `--accent`, `--sidebar-accent` | overlay-hover = transparent-light-05 | `#ffffff0d` |
| `--destructive` | state-error-fg = red-600 | `#fa0019` |
| `--border`, `--sidebar-border` | border-default = transparent-light-10 | `#ffffff1a` |
| `--input` | border-strong = transparent-light-20 | `#ffffff33` |
| `--chart-2..5` | brand blue / pink / orange / cyan | `#0256fe` / `#ff005b` / `#ff4f03` / `#9ce6f3` |
| `--radius` | radius-300 | `0.75rem` → sm 0.6×, md 0.8×, lg 1×, xl 1.4×, 2xl 1.8×, 3xl 2.2×, 4xl 2.6× (`globals.css`) |

- Lime alphas: `--hf-color-lime-alpha-{05..90}` = `#d1fe17` + `0d/1a/26/33/4d/66/80/99/b2/cc/e5`. The generating glow uses `transparent-lime-40` → `-15`. The lime scale runs 100 `#fbffec` … 500 `#d1fe17`, 600 `#b2d814`, 700 `#8ead10` … 1200 `#111402`.
- **Fonts** (next/font/google): Space Grotesk → `--font-space-grotesk` → `--hf-type-family-grotesk/primary` → Tailwind `--font-heading`; Inter → `--font-inter` → `--hf-type-family-secondary` → `--font-sans` (body); IBM Plex Mono 400/500 → `--font-mono`. Primitives deliberately repoint "primary" from Inter Display to Space Grotesk (`primitives/typography.css` header). Weights are 400/500/600/700/900. Letter-spacing: tight `-0.075rem`, slight `-0.025rem`, none, loose `0.00625rem`, wide `0.0125rem`.
- **Type scale** (`theme/typography.css`): sizes 050 `.625rem`, 100 `.75`, 200 `.875`, 300 `1`, 400 `1`, 500 `1.125`, 600 `1.25`, 700 `1.5`, 800 `1.75`, 900 `1.875`, 1000 `2`, 1100 `2.25`, 1200 `2.5`, 1300 `3`, 1400 `3.5rem`, stepping up at ≥768px and ≥1280px (e.g. 1400 → 4rem → 4.5rem). Utilities `text-q-{accent|display|headline|title|label|body|caption|mono}-{size}-{weight}` (`tailwind/typography.css`). Accent uses grotesk with tight tracking (the hero h1 uses `text-q-accent-lg-bold uppercase`).
- **Radii**: 0, 050 `.125rem`, 100 `.25`, 150 `.375`, 200 `.5`, 250 `.625`, 300 `.75`, 400 `1`, 500 `1.25`, 600 `1.5rem`, full `9999px` (`rounded-q-*`).
- **Spacing**: 0, 050 `.125rem`, 100 `.25`, 150 `.375`, 200 `.5`, 250 `.625`, 300 `.75`, 400 `1`, 500 `1.25`, 600 `1.5`, 650 `1.5`, 700 `1.75`, 800 `2`, 1000 `2.5`, 1200 `3`, 1400 `3.5`, 1600 `4`, 2000 `5`, 2400 `6rem`.
- **Motion**: durations instant 0, fast 100ms, normal 200, slow 300, slower 500, plus 80/120/130/150/160/180/220/260/350/400/700/800/1000/1200/1300/1400ms. Easings: in `(0.4,0,1,1)`, out `(0,0,0.2,1)`, in-out `(0.4,0,0.2,1)`, spring `(0.34,1.56,0.64,1)`, out-expo `(0.16,1,0.3,1)`, emphasized `(0.32,0.72,0,1)`, swift `(0.2,0,0,1)`, in-out-circ `(0.65,0,0.35,1)`, out-quart `(0.22,1,0.36,1)`. Studio extras: the `studio-pulse` 2600ms ease-in-out opacity runs 0.22↔0.6 (disabled under reduced motion), and the CTA transition is 140ms `cubic-bezier(0.23,1,0.32,1)`.
- **Z-index**: base 0, dropdown 10, sticky 20, overlay 30, modal 40, popover 50, toast 60, tooltip 70. **Breakpoints**: 20 / 48 / 80 / 120rem. **Opacity**: disabled 0.5, muted 0.4. **Border widths**: hairline 0.5px, thin 1, medium 1.5, thick 2.
- **Shadows**: `--hf-shadow-{inset-tile, inset-tile-hairline, modal, overlay, raised, raised-sm, sheen, thumb-soft, thumb-strong}` (composites of transparent light/dark). **Gradients**: badge blue/pink/purple, glass-sheen(-alt), special-gloss-lime `rgba(255,255,20,0)→rgb(255,255,20)`.
- **Component knobs** (`styles/quanta/components.css`): modal widths xs `21.8125rem`, sm `29.3125`, md `40`, lg `44.25`, xl `59.125`, 2xl `87rem`; `--q-sidebar-width 14.9375rem` (the studio sidebar uses its own `w-64`/`w-14`); `--q-textarea-min-height 10.25rem`.
- **Prompt dock** (`styles/studio/prompt-box.css`): rail 70px, Generate CTA **112×80px**, radius 12px, lime gradient `linear-gradient(191deg, rgba(255,255,20,0) 12.7%, #ffff14 75.8%)` over `#d1fe17`, inset `0 -3px 0 rgba(0,0,0,.32)`. Dock radius 1.5rem on background-secondary, inner surface radius 1.25rem at white 5%. Below 640px it stacks into a column with a full-width 48px CTA.
- **Atmosphere** (`layouts/studio.tsx`): `HERO_GLOW = radial-gradient(60% 80% at 50% 0%, rgba(160,164,170,.14) 0%, rgba(160,164,170,.05) 42%, transparent 72%)`, `HERO_DOTS = radial-gradient(rgba(255,255,255,.2) 1px, transparent 1px)` at 14px, masked by `HERO_DOTS_MASK`.
- Live site comparison (`docs/screens/image-1440.json`): page bg `rgb(15,17,19)` = `#0f1113` (template `#131416`); body text `#f7f7f8` (template `#ffffff`); Generate is 120×80 with a 12px radius, bg `#d1fe17` (match), label `rgb(19,21,23)` in Space Grotesk 700 12px. Section h3s are Space Grotesk 700 uppercase with -4% tracking. Body is Inter 400 16/24 (match).

## 9. Template rules we must keep (quoted briefly)

From `AGENTS.md`:
- "`generation/actions.ts` and `app/api/upload/route.ts` are the server boundaries … Authenticated platform calls stay on the server." (Keep this. Now it is the env key plus the session.)
- "Generate and Cancel both reach the platform … Do not replace cancel with 'stop polling'."
- "Models come from `generation/catalog` … Never hand-edit `generation/catalog/models.generated.ts`."
- "Preserve every installed model … Keep models visible when their live API behavior is unverified and report that limitation." (Conflicts with our docs-only rule; see Disagreements.)
- Uploads: "The browser PUTs the file with every returned upload header and no credentials. Record the public URL only after success; never log signed URLs."
- "If the product needs shared or server-side persistence, replace those modules; **keep the `useRuns` interface**."
- "Never unmount loaded media because scroll velocity is high; never filter out failed terminal runs the user already saw generating."
- "Never touch `window`, `document`, `navigator`, or storage during SSR render or at module scope."
- Definition of done: real copy and media (placeholders deleted); "Every visible control performs its named action or is removed"; "Dark theme only. No app header, no theme toggle, no `dark:` classes"; "`pnpm typecheck` and `pnpm build` pass without weakening strict TypeScript".

From `layouts/AGENTS.md`: six structural parts stay (sidebar, glow + dot atmosphere, `HeroComposition`, `StudioPromptBox` dock with "the lime Generate CTA that turns into Cancel while running", Explore/My Projects with ≥2 `TemplateItem`s, `UserGenerations` feed). "Studio is full-bleed: no `max-w-*` container on the shell." "One controlled dock state … shared by Home and feed views. Infer input mode from media; do not fork state." "View state is `{ kind: "home" | "all" | "project" }`; a project view filters `galleryItems` by `projectId`. Do not keep a second history."

From `components/studio/AGENTS.md`: import rather than fork; one mixed reference picker; frame roles only when supported; per-kind limits; settings come from the model file; `GenerationTile` is the only generation renderer; `UserGenerations` is the only feed (never import `gallery/`); `ScreenEmptyState` for empty screens; "lime `bg-primary` is reserved for the generation CTA and active states; ordinary actions use `ghost`/`outline` buttons; icons are `lucide-react`".

## 10. License status

- `_reference/app-templates` has **no license file, no SPDX field and no license statement** (§0). It is `"private": true`, with `registry.json` author "Higgsfield <https://github.com/higgsfield-ai>". The Quanta tokens are described as "vendored from @higgsfield/quanta" (Higgsfield's proprietary design system, `styles/quanta/index.css`).
- Under default copyright, public visibility on GitHub grants no reuse rights beyond GitHub's ToS (viewing and forking on GitHub). **Treat the code, the Quanta tokens and the brand icons as all rights reserved** until Higgsfield grants a license in writing.
- Contrast: `higgsfield-js` (MIT), `higgsfield-client` (Apache-2.0), `cli` and `skills` (MIT) are licensed, so SDK code is reusable with attribution.
- Brand assets in `public/model-icons/*.svg` are third-party trademarks (Kling, Flux, Grok and so on) regardless of the code license.

## 11. Disagreements to resolve (template vs docs vs Artifix plan)

1. **Auth header**: the template uses `Key <single pasted key>` from `open.higgsfield.ai/api-keys`. The docs use `Key <key-id>:<key-secret>` from `console.higgsfield.ai`, which 301-redirects to `open.higgsfield.ai` (observed 2026-10-24), so the host is the same Console and only the header format differs.
2. **Undocumented models** (`dop`, `flux-2`, `flux-3`, `seedance-2-fast`, `seedance-2-mini`): AGENTS.md says keep them visible; our rule says never send an undocumented path.
3. **Generic model defaults** send undeclared params and invalid enums for about 20 models (§5 table). The template's tests check media caps for every model, but its request-body (`toPlatform`) tests cover only Seedance.
4. **Status output**: the template ignores `audio`/`audios` (the live site has an Audio section), extra artifacts and `expires_at`. The docs keep files for only 7 days.
5. **Polling**: the template uses a fixed 4s with a 10/15 min deadline and no webhooks. The docs recommend 2s→10s backoff with jitter, plus webhooks (`hf_webhook`, Standard Webhooks signatures, `payload`-wrapped envelope).
6. **No Idempotency-Key, no estimate**: the docs recommend `Idempotency-Key` on every submit and offer `POST /estimate/<model path>` → `{"usd": "…"}`. We need both for credits.
7. **Shared-key security**: there is no ownership check on status, cancel or upload, and media URLs can be any `http(s)` URL. With one server key this is an IDOR and lets users make our account fetch arbitrary URLs. Account-wide limits (`429 account_queue_full`, `403` insufficient balance) hit every user at once.
8. **Logging**: `platform.ts` logs full request bodies (prompts, media URLs) and every response body to stdout. That is PII in our logs, and the docs say never log credentials or URLs carelessly.
9. **One run at a time**: the template blocks Generate while anything runs, and Cancel cancels all. The live site shows batch "1/4" and old/new cost.
10. **App header**: the template forbids an app header. The live higgsfield.ai has a top nav (Explore, Image, Video, Audio … Pricing, Login, Sign up), per `docs/screens/*-1440.json` `navLinks`.
11. **Colors**: the template background is `#131416` and text `#ffffff`. The live site uses `#0f1113` and `#f7f7f8`. The CTA is 112 vs 120px wide.
12. **Scaffold**: `shadcn init` pulls the default branch from GitHub (not license-cleared, unpinned) and generates a `package.json` we cannot see in this repo, so the `typecheck`/`test` scripts and the `cn` dependency are unverified.

## 12. Recommended Phase 1 defaults (summary)

- **Scaffold**: do not run `shadcn init`. Copy the snapshot at `2b6343a` file-for-file (the `studio-bare` list plus `models/`, `tsconfig.json`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `postcss.config.mjs` (Tailwind 4 needs it), `pnpm-workspace.yaml` (the `allowBuilds` map), `components.json`, `lib/utils.ts` and `tests/`; keep `pnpm-lock.yaml` as the version reference), but only after license sign-off (§10). Let `syncModels()` regenerate `models.generated.ts`. Write our own `package.json` with the template's dependency set plus an exact `"packageManager": "pnpm@<exact 10.x>"`. Delete `.npmrc` and `prebuild`.
- **Env**: `HF_API_BASE_URL=https://api.higgsfield.ai`, `HF_API_KEY_ID`, `HF_API_KEY_SECRET`, `HF_MAX_CONCURRENCY` (and later `HF_WEBHOOK_SECRET`; the full list is decisions.md 2.6). The header is `Key ${id}:${secret}`.
- **Server actions** (`generation/actions.ts`): keep the names `submitGeneration`, `getGenerationStatuses`, `cancelGeneration`. Each one does `auth()` → ownership check (the run belongs to the user in MongoDB) → credits → Higgsfield. Submit sends `Idempotency-Key = run id`. Persist `request_id` before returning.
- **`useRuns`**: keep the exact return shape (§4). `loadHistory` → `listRuns()` (MongoDB, paginated). Optionally add `hasMore`/`loadMore` (a backward-compatible addition) and wire them to `UserGenerations.onLoadMore`. Remove the `saveHistory` effect. `remove` → a server soft-delete.
- **Status**: keep the `poll.ts` batching. The server action refreshes stale runs from Higgsfield, writes their terminal state to MongoDB, copies outputs to R2 before `expires_at`, and refunds credits on `failed`/`nsfw`/`canceled`. Move to webhooks once we have a public HTTPS URL. Use docs backoff (2s → 10s).
- **Uploads**: keep the `/api/upload` ticket contract (`upload_url`, `public_url`, `content_type`, `upload_headers`) and serve it from an R2 presigned PUT (durable, user-scoped, recorded in MongoDB). Higgsfield's presign is temporary storage.
- **Catalog**: keep `ModelEntry`, one file per model and `sync-models.mjs`. Rewrite settings/paths so every model traces to `docs/higgsfield-model-schemas.json`. Hide the 5 undocumented models behind an explicit allowlist flag. Add `requiredRoles` where endpoints require media. Add the audio output mapping.
- **UI**: delete `KeyDialog`. The sidebar's key row becomes an account/credits row. Wire `cost`/`oldCost` from the estimate endpoint (converted to credits). Keep dark-only and the six structural parts.
