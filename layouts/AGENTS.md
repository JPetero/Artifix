# Generator layout contract

`generator.tsx` is the generator page of decision 13.7, used by `/image`,
`/video` and `/audio` (once a verified audio model exists, decision 13.21).
It sits inside the `(app)` layout's `<main>` under the site's global header
(AGENTS.md "Routes") and adds no header or app shell of its own. The pages
render it through `components/generator/generator-page.tsx`, which reads the
URL parameters and the effect or generation to recreate on the server.

Structure (keep these parts; replace their content, not their presence):

1. **Left control panel** (`[data-generator-panel]`), `--gen-panel-w`
   (default 20rem / 320px) wide at ≥768, its own scroll and a sticky footer:
   1. surface tabs from `surfaceTabs` (Video: Create Video / Edit Video /
      Motion Control; Image: Create / Edit);
   2. `ModelCard` (placeholder art until Phase 7 media) with Change →
      `ModelPicker` (search, groups, badges, "from ✦N" via
      `useModelPriceFrom`);
   3. sub-tabs (the tab's `mediaModes`, only when there are two or more);
   4. `MediaInputs`: frame / source slots only when the mode takes them, the
      "Add references" drop zone (`AssetLibraryModal`, per-kind limits,
      drag and drop), removable chips;
   5. `PromptCard`: count against the documented limit, the workflow's
      enhance switch, Multi-shot with the `ShotEditor`;
   6. `SettingsRow`: duration / aspect / resolution tiles and More →
      `SettingsDialog`;
   7. the footer: the error line and `PromptBox.Generate layout="bar"`
      ("Generate ✦ cost" via `useGenerationCost`, Cancel while a run of this
      surface is in flight, disabled with its reason as `title`).
2. **Right canvas** (`GeneratorCanvas`): History / How it works, the
   explainer (also the empty state: signed out, or no history for this
   surface) or `UserGenerations` for this surface with the generator's hover
   rail (`railActionIds`) and lightbox rows and actions.
3. **Phones (<768)**: the panel stacks above the canvas and the footer is a
   fixed bottom bar above `--consent-inset` and the safe area. No second
   shell, no bottom tab bar.

Rules:

- One controlled state: model, tab, sub-tab, prompt, media and the model's
  settings (`useSettings`). Settings shown and sent are the active
  workflow's (`findWorkflow` + `normalizeSettings`); the plane is checked with
  `toPlatform` before Generate is enabled.
- The page's parameters (`?model=`, `?tab=`, `?preset=`, `?recreate=`,
  `?animate=1`) are read once into `openingState`; the layout remounts the
  workspace when they change. The address bar follows the panel through
  `history.replaceState` (`generatorUrl`).
- Per-viewer preferences (`components/generator/prefs.ts`, the settings
  store) hydrate after mount, so the workspace renders on the client only.
- Signed out, Generate and the upload pickers (`data-gate="upload"`) open
  sign-in and keep the panel (`parseResumeState`); Generate resumes after
  sign-in, pickers re-open.
- Pure rules live in `components/generator/logic.ts` with tests in
  `tests/generator-logic.test.mjs`. Add behaviour there first.
- Phase 5 seams: `useGenerationCost` / `useModelPriceFrom`
  (`components/generator/pricing.ts`, null until pricing reaches the
  browser) and the layout's `onInsufficientCredits` prop.
