# Studio components

Import these; do not fork or hand-roll replacements. Missing a prop? Extend
the component here, backward compatible.

- **`PromptBox`** (`prompt-box.tsx`): composition primitive
  (`Root / ModeRail / Mode / Body / Field / Actions / Pill / Uploads /
  Upload / Generate`). `Generate layout="bar"` is the generator panel's
  full-width 48px CTA (decision 13.7); the default is the 112×80 dock CTA.
  Use one mixed reference picker with compact thumbnails/audio chips. Frame and
  source slots appear only when the model takes them. Preserve every
  attachment, with removal, and block incompatible payloads.
- **`AssetLibraryModal`** behind every "+" / add-media action: uploads tab plus
  supported image/video/audio tabs. Dispatch mixed selections by kind using
  catalog capacities; enforce per-kind limits, not only the combined count.
  Single frame/source slots replace one file.
- **`SettingsDialog`** renders every setting of the active workflow from the
  catalog: enum → Select, range → Slider, boolean → switch, text → textarea
  with a counter, seed → number + randomize, lookup → Select, `shots` →
  `ShotEditor`, `palette` / `color` → `PaletteInput` / `ColorInput`
  (`color-inputs.tsx`). A `dependsOn` setting shows only while its
  dependency holds; `exclude` leaves keys to the page (the generator renders
  the shot list in its prompt card). Add settings in the model file, not here.
- **`ShotEditor`** (`shot-editor.tsx`): the multi-shot list (prompt with a
  count, whole-second stepper, add / remove, total) for a `shots` setting.
- **`GenerationTile`** is the only renderer for one generation (feed, hero,
  wizard result). Busy = `state="generating"` (`generatingLabel` can carry
  the elapsed time), failed = `state="failed"` (with `actions`, a failed tile
  gets its own rail, never Download), lightbox = `GenerationDetailModal`
  (`detailRows` / `detailActions`), hover rail = `CardActions` (≤3 visible,
  rest in ⋯). A `download` action with no `onSelect` downloads the media.
- **`UserGenerations`** is the only feed of the user's generations;
  `gallery/` is its private internals — never import it directly. Optional
  `tileActions`, `tileDetail` and `generatingLabel` give a page its own rail,
  lightbox and generating pill; `selection` is the library's multi-select.
- **`ScreenEmptyState`** for every empty screen: dot-fade backdrop, three
  representative images, real title/description and an optional action; with
  `steps` it is the generator's "how it works" (big uppercase headline and
  three step cards).
- **`ExamplePresets` / `TemplateCard`** for pick-one preset grids. Each
  `TemplateItem` carries the prompt (and optional model/settings) it applies.
- **`MyProjects`, `ProjectCreateModal`, `ProjectActions`** own project UI.
- No component collects a platform key. Artifix calls Higgsfield with one
  server-side key (`HF_CREDENTIALS`, decision 13.3); signed-out users get
  the sign-in modal instead (Phase 2).

Design invariants: dark only; the brand primary (cerulean, decision 13.20) via
`bg-primary` is reserved for the Generate CTA and active states; ordinary
actions use `ghost`/`outline` buttons; icons are `lucide-react`; every visible
control works end to end.
