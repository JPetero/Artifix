# Artifix UI inventory (UX reference: higgsfield.ai)

Captured 2026-10-24 (four review captures added 2026-10-25), signed out, cookies declined, at 1440×900 and 390×844 (DPR 1, dark scheme); one capture is 590 wide (`route-asset-mobile-preview-590`). Five researchers covered: chrome and Explore; Video; Image and Audio; Effects and Community; Pricing, Auth and Assets/History. This document merges their findings. Screens live in [`screens/`](screens/). Most PNGs have a matching `.json` outline (computed styles, boxes, links, open dialogs' HTML, CSS vars) and a `.txt` with the visible text. Exceptions: the `--full.png` captures share the base file's outline, and 18 PNGs have **no** outline or text file (`home-cookie-banner-{1440,390}`, `home-footer-1440`, `home-footer-390`, `home-footer-bottom-390`, `home-nav-hover-1440`, and every `home-section-*`); values quoted for those are visual or come from `home-1440.json` / `home-390.json`. Outline boxes are page coordinates (scroll offset included), not viewport coordinates.

Related docs: [template-notes.md](template-notes.md) (template component contracts and tokens), [model-catalog.md](model-catalog.md) and [higgsfield-model-schemas.json](higgsfield-model-schemas.json) (models, params, enums), [higgsfield-api.md](higgsfield-api.md) (REST behaviour).

**Lead review (2026-10-25).** Lines marked "Artifix:" are proposals. Where they conflict with [decisions.md](decisions.md) §13, the decision log wins. The main conflicts:
- Every generator uses the brief's left-control-panel layout (13.7).
- The mobile nav is a sheet, not a bottom tab bar (13.8).
- Ads Studio is an Image picker entry, and Soul ID is v2 (13.9).
- The pricing page follows the brief's plans and has a top-up section (13.14).
- Our accent is **cerulean `#1DACD6`** (13.20). The lime values below are observations of the live site; map them onto our cerulean tokens.
- Audio is visible (13.21).

---

## 1. Purpose and how to use this doc

**What we copy.** Layout, information architecture, interaction patterns, state handling, and the visual language (spacing, radii, type roles, surface layering, motion).

**What we never copy.** Higgsfield's name, logo, wordmarks, brand art (chrome frames, "SELECTED" badge, laurels/ribbons, "COMMUNITY" wordmark), media, testimonials, model counts, prices or marketing copy. Copy is described here by its shape (for example "2-line uppercase headline, ~6 words"), not quoted, except for short functional UI labels such as "Generate" or "Hide failed".

**What drives controls.** Every model, endpoint, parameter and enum in the UI comes from [higgsfield-model-schemas.json](higgsfield-model-schemas.json) or the template model files, never from what Higgsfield's UI shows. Where the live UI shows a control with no documented parameter, this doc says so and the control is not built.

**Conventions**

| Notation | Meaning |
|---|---|
| `[x,y,w,h]` | Bounding box in CSS px at the stated viewport |
| `white/5`, `black/30`, `lime/10` | `rgba(255,255,255,.05)`, `rgba(0,0,0,.30)`, `rgba(209,254,23,.10)` |
| `r12` | `border-radius: 12px` |
| `14/20 500` | font-size 14px, line-height 20px, weight 500 |
| SG / Inter | Space Grotesk / Inter |
| (visual) | Read off a PNG rather than computed styles |
| **(template)** | Not observable signed out; taken from `_reference/app-templates/components/studio/*` or `styles/*` |
| Artifix: | A build decision or proposal for our clone, not an observation |

Breakpoints on the live site (Tailwind): `sm` 640, `md` 768, `lg` 1024, `xl` 1280. "Mobile" means <768.

---

## 2. Visual language

The live site and the template's Quanta tokens share one palette (Quanta is vendored from Higgsfield's design system; see the license caveat in [template-notes.md §10](template-notes.md)). Where a live value has an exact Quanta token, use the token. Where it does not, the table says "none" and we add an Artifix token.

### 2.1 Colour

| Role | Live value | Where seen | Quanta token → shadcn var (template) |
|---|---|---|---|
| Page bg, desktop | `#0F1113` rgb(15,17,19) | html/body ≥768 on `/`, `/ai/*`, `/audio`, `/effects/use`, `/pricing`, `/asset/all`; sticky header; legal bar (all pages); "Explore more" | none. Template `--background` is cool-400 `#131416` |
| Page bg, mobile | `#131517` | `body` <768 **on Explore `/` only**. At 390 `/ai/*`, `/mobile/audio`, `/pricing` and `/asset/all` keep `#0F1113`; `/effects/use` is `#000`; effect detail is `#131416` (outlines) | none |
| Page bg, black | `#000` | `/effects`, `/effects/examples/*`, `/auth/sign-in`, the 404 page, the `/community` scroll container, some banners | grey-600 / transparent-dark-100 |
| Studio / deep bg | `#131416` (also rgb(19,20,22)) | `/generate` body, `/community` body (under the `#000` scroll container), effect detail at 390, effects canvas, deep promo banner, shot-lightbox base, audio help circle | **cool-400** → background-primary → `--background` |
| Panel (page-primary) | `#131517` | video control panel, auth modal, audio canvas, voice library, bottom tab bar, segmented controls, Filters button | none |
| Card | `#1C1E21` | preset/project cards, cookie card, image dock shell, audio left panel, shot placeholder, example aside | **cool-300** → background-secondary → `--card`, `--sidebar` |
| Surface-primary | `#1C1E20` | mega-menu panel, chips, sign-up block, feed loading cover, video compact controls, picker search input | cool-300 (1 step off; treat as the same) |
| Surface-secondary | `#23262A` | tool-card inner, icon tiles, "New" badge, skeleton bars, voice-card header, tool switcher menu, Filter active bg | **cool-250** → background-secondary-strong, button-secondary |
| Glass menu | `rgba(35,38,42,.75)` + `backdrop-filter: blur(40px)` | language menu, image settings menus, shot-lightbox panel, effects glass panel | **glass-dark** `#23262abf` → background-glass; `--hf-gradient-glass-sheen` adds a sheen |
| Raised neutral | `#2A2D32` rgb(42,45,50) | compare-table "Get Plan", Veo segmented active | **cool-200** → background-tertiary → `--popover` |
| Dock inner | `#27292C` | image prompt surface | none |
| Section card | `#18191C` | audio "how it works" step cards | **cool-350** → background-elevated-end |
| Secondary button | rgb(46,48,49) | "Add your voice", Motion segmented active | none |
| Disabled button | bg rgb(41,43,44), text rgb(115,116,117) | auth "Continue" while empty | none (template opacity-disabled .5) |
| Avatar fallback | `#383E46` | project-card initials | **cool-150** → background-elevated-start |
| Switch off | `#5C626A` (effects), rgb(94,99,110) (Kling multi-shot) | toggles | **cool-050** → button-tertiary |
| Switch on (green) | `#00C314` rgb(0,195,20) | pricing compare table, Motion "Scene control" | none (closest green-600 `#009919`) |
| Text primary | `#F7F7F8`; pure `#FFF` on titles and pill labels | body | text-primary = grey-050 `#ffffff` (template uses #fff) |
| Text secondary | `#898A8B` (most places); `#828282` (labels, studio sidebar, effects, audio) | subtitles, descriptions, inactive icons | **text-secondary = grey-300 `#828282`** |
| Text tertiary | `#737475` | auth "OR", input labels | text-tertiary grey-325 `#626262` (darker) |
| Nav inactive | `#A8A8A8` | top nav links | **grey-200** |
| Inactive tab text | white/60 (studio underline tabs), white/50 (segmented), white/30 (community tabs) | | transparent-light-60 / -50 / -30 |
| Brand lime | `#D1FE17` rgb(209,254,23) | CTAs, active nav, section titles, footer panel, promo bar, slider handles, NEW badges | **lime-500** → brand-primary, button-brand, border-focus, text-brand → `--primary`, `--ring` |
| Lime 3D edge | `#829B19` (`inset 0 -3px 0`) | lime CTAs, mobile Generate tab | none (template dock CTA uses `inset 0 -3px 0 rgba(0,0,0,.32)`) |
| Lime gloss | `linear-gradient(180deg, rgba(255,255,20,0) → #FFFF14)` over lime | marketing-primary buttons, audio Generate | **`--hf-gradient-special-gloss-lime`** (and `-angled` 191deg in `prompt-box.css`) |
| Lime glow blob | `#CDFF00`, blur 41.5px, `mix-blend-mode: plus-lighter` | inside image Generate | none |
| Text on lime | `#1A1A1A` (most); `#131517` (image Generate, promo bar); `#1B1B1B` / rgb(27,27,27) (marketing CTA, audio Generate); rgb(20,21,26) (video Generate) | | **button-label-brand = grey-550 `#1a1a1a`** → `--primary-foreground` |
| Lime tints | 5% (picker load-more), 8% (Login button), 10% (brand-soft button, auth promo strip, "Add features"), 14% (AI Influencer tab), 24% (brand-alpha "View all", free-gens badge, "See why") | | lime-alpha-05, -10 exact; 8/14/24% none |
| Pink accent | `#FF005B` | TOP badge, "Get Max", struck-through prices, discount stickers | **pink-500** → brand-pink → `--chart-3` |
| Discount badge | `radial-gradient(… #F920D1 0% → #ED1572 100%)`, white text | Pricing pill sticker | `--hf-gradient-badge-pink` (ends `#ED1572`; start colour differs) |
| Blue accents | TOP blue variant, BEST VALUE, Business-tab badge, For Teams card, Scale CTA, shortlist ribbon | not in the outlines (gradient backgrounds). PNG pixel samples (approximate, gradients): BEST VALUE badge ~`#228CF8`→`#2F9DF1`; Business-tab badge ~`#167BFF`→`#61ABFF`; For Teams "Explore Plans" CTA ~`#1544ED`; picker TOP badge ~`#3B8BFC` | brand-blue `#0256fe` / `--hf-gradient-badge-blue` (closest) |
| Cyan glow | `rgba(139,213,244,.24)`, blur 50px | model picker background blobs | none |
| Promo/banner tints | `#C5D9A2` (Supercomputer subtitle), `#D3FFF8` (Canvas H2 gradient end), Photodump `#A0AAB7 → #2E343A` | Explore banners | none (banner-specific; do not reuse brand art) |
| Error | not measured live (media-error overlay is a dark red tint) | | red-600 `#FA0019` → state-error-fg → `--destructive` |
| White overlays | white 2 / 3 / 4 / 5 / 8 / 10 / 15 / 20 / 24% | fills, hover, borders, active pills | transparent-light-05 (overlay-hover, border-subtle, `--secondary`, `--muted`, `--accent`), -10 (border-default, `--border`), -15, -20 (border-strong, `--input`); 2/3/4/8/24% none |
| Hairlines | `rgba(217,217,217,.04)` on popups, panels, cards; separator white/10 | | none for the 217-grey hairline |
| Dark scrims | black/20 (mute toggles), black/30 (pills on media), black/40 (rail buttons), black/60 (pricing close), black/80 (lightbox overlay) | | transparent-dark-20 / -30 / -40 / -60 / -80 |

Artifix: define `--page-bg: #0F1113` (a `<768` override of `#131517` only if we copy the Explore page exactly; the app pages do not use it), keep Quanta for everything that matches, and add tokens for `#131517`, `#27292C`, `#829B19` and the 217-grey hairline. Swap the lime for our own accent only if branding requires; the structure stays.

### 2.2 Typography

**Families.**
- Inter for all UI and body text (body default 400 16/24, `#F7F7F8`).
- Space Grotesk for display: uppercase, negative tracking (−2% to −4%), weights 700 (and 500 on a few headings). Also used for the image Generate label and cost, plan names and skewed badges.
- Space Mono only for avatar initials (600 10/14).
- Template mapping: Space Grotesk = `--hf-type-family-primary` and `-grotesk` (`--font-heading`), Inter = `-secondary` (`--font-sans`), mono = IBM Plex Mono. Utilities are `text-q-{accent|display|headline|title|label|body|caption|mono}-{size}-{weight}`; the template hero h1 uses `text-q-accent-lg-bold uppercase`.

**Display scale (Space Grotesk 700 uppercase unless noted)**

| Size | Spec | Where |
|---|---|---|
| 98 | 98/100 ("404") + SG 400 24/32 sub | 404 page |
| 96 | 96/100, ls −3.84px, lime | `/effects` H1 (24/28 at 390) |
| 72 | 72/72, ls −2.88px | effect detail H1 (24/28 at 390) |
| 56 | 56/58.8, lime | Supercomputer banner H2 (36/40 mobile) |
| 48 | 48/50 (Canvas banner), 48/56 ("Explore more", 28/36 at 390) | Explore banners |
| 44 | 44/44, ls −4% (Photodump); SG **500** 44/52.8, ls −1.76px (Shots hero, gradient-clipped) | Explore, Community |
| 40 | 40/48, ls −4% (generator "how it works" H1; audio ls −1.6px); 40/48 ls −0.8px (auth carousel); SG **500** 40/48 ls −2% (footer H2, 24/30 at 390); 40/36 gradient text (`/generate` H1) | generators, auth, footer |
| 36 | 36/36 ls −0.56px (image empty headline, 20/20 at 390); 36/40 ls −1.44px (sign-up block headline, pricing promo); 36/44 (FAQ heading) | image, Explore, pricing |
| 28 | 28/32–36, ls −1.2px / −2%, lime (Explore section titles, 16/24 at 390); 28/36 (video Edit showcase title) | Explore, video |
| 24 | 24/28, ls −0.96px (plan names); 24/28 ls −1.2px lime (effect card H1 in generator); 24/28 (community section H2); 24/32 (voice library sheet title) | pricing, effects, community, audio |
| 20 | 20/28 (step titles, preset card titles, banner titles); 20/24 lime (effect card in example modal) | generators, effects |
| 16 | 16/24, ls −4% (hero card title) | Explore |
| 12–14 | 12/18 (image "GENERATE" label, skewed badges); 500 12/16 (cost row); 14/20 (Photodump tag, plan section H3) | badges, CTAs |
| 10 | 10/16 (PREMIUM/NEW in model picker, `skewX(-12deg)`) | model picker |

**UI scale (Inter)**

| Spec | Where |
|---|---|
| 700 32/36, ls −1.2px | Community Discovery hero H1 |
| 600 30/36 (28/36 ls −0.56px mobile) | auth H1 |
| 600 40/48–50, ls −1/−1.2px; 700 36/40 gradient text | pricing section H2s, pricing promo band |
| 600 18/24, ls −0.4px | md marketing button, audio Generate |
| 600 16/24 | video Generate, Supercomputer CTA |
| 500 16/24, ls −1% | footer links, "Explore more" chips |
| 400 16/24 | body, image empty sub-line |
| 500 14/20, ls .1px | nav items, menu items, setting values |
| 600 14/20 | OAuth buttons, cookie buttons, tool-card title (14/24) |
| 400 14/20 | prompt text, descriptions, legal bar |
| 500 12/16–18 | setting labels, segmented tabs, chips, filter buttons |
| 400 12/18 | sub-captions, hero-card subtitle |
| 500/400 10/14 | spec chips, bottom tab-bar labels, model descriptions |
| 500 10/12, ls .1px | "New" nav badge |

Mobile rule of thumb: section titles drop to 16/24, page H1s to 24/28, and banner H2s by about a third.

### 2.3 Radii

| Live radius | Used for | Quanta token |
|---|---|---|
| 2 | model-picker badges | radius-050 |
| 4 | spec chips, skewed TOP/NEW badges | radius-100 |
| 6 | compact controls (Kling chips, Model row), Photodump tag, Reset chip, input thumbnails, stepper buttons, lime count badge | radius-150 |
| 8 | nav items, compact-header buttons (24px tall), dock pills, menu items, small buttons, effects gallery tiles, tabs, Change chip, preset-card Recreate chip | radius-200 |
| 10 | marketing-header buttons (36px tall), chips, soft CTAs, shot/project cards, Filter/View, cookie buttons | radius-250 |
| 12 | setting tiles, Generate, inputs, OAuth buttons, menus, prompt card, model rows, segmented controls | radius-300 (= `--radius`) |
| 16 | preset/picker cards, model dropdown, canvases, cookie card, dock inner, upload slot, voice library | radius-400 |
| 20 | control panels, side panels, sign-up block, image dock shell, lightbox panels | radius-500 |
| 24 | modals, Explore banners, pricing cards, audio panel, mega-menu | radius-600 |
| 28 / 32 / 36 | pricing bottom-sheet top / Photodump card and effects free-gens pill / mobile audio sheet top | none |
| 9999 | pills, avatars, tab pills, "Learn now" | radius-full |

### 2.4 Spacing and layout grid

- `container` has 16px side padding: content is 1408px wide at 1440. Studio max width 1920px, centred.
- `body` is a CSS grid with named areas `header-promotion` / `header` / `main` / `footer` / `header-mobile`.
- Common gaps: 4 (pill rows, segmented padding), 8 (masonry gutters, chip rows, setting tiles), 12 (tool grid, panel stacks, CTA rows), 16 (Shots grid), 20 (hero carousel, projects grid), 24 (canvas gap on audio, MyProjects grid).
- Vertical rhythm on Explore: 24–40px between blocks (`mb-6`, `mt-6`); "Explore more" py80 (py40 mobile). Main column starts 12px below the header.
- Quanta spacing scale (template): 2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96px (`--hf-space-050 … -2400`). All live gaps above are on this scale.

### 2.5 Shadows, glows and glass

| Effect | Value | Where |
|---|---|---|
| Lime CTA, 3D | `inset 0 -3px 0 #829B19`, `0 6px 4px black/25`, `0 32px 24px black/15` + gloss gradient | sign-up block CTA, audio Generate, marketing-primary |
| White CTA, 3D | `inset 0 -3px 0 black/32` (or `#C7C7C7`), `0 9px 22px black/15` | banner CTAs, "Learn more" |
| Promo bar glow | `0 0 12px rgba(209,254,23,.5)` + bottom border white/20 | promo bar |
| Lime outer glow | `0 0 60px -12px rgba(209,254,23,.45)` | Supercomputer banner |
| Mega-menu | `0 20px 25px -5px black/30, 0 8px 10px -6px black/30` | nav panels |
| Auth modal | `inset 0 0 32px black/20` + 1px `rgba(217,217,217,.04)` border | auth dialog |
| Image dock | shell `0 32px 24px black/15`; Generate `0 10px 34px 24px black/15` stack | image dock |
| Pill sheen | `inset 0 1.5px 3px white/5`; Login `inset 0 2px 3px white/3`; icon tile `inset 0 2px 3px white/3` | header pills, model-picker icon tiles |
| Menu ring | `0 0 0 1px white/5` | glass menus |
| Generating glow | `.studio-glow`: radial lime-40 → lime-15 → transparent over the top 45%, `studio-pulse` 2600ms opacity .22↔.6 (static .7 under reduced motion) **(template)** | generating tiles |
| Blur levels | 8 (brand-alpha button), 12 (author chip), 32 (model picker), 40 (menus, pills on media, glass panels), `blur-3xl` (lightbox backdrop) | |

Template shadow tokens (`--hf-shadow-inset-tile`, `-modal`, `-overlay`, `-raised`, `-raised-sm`, `-sheen`, `-thumb-*`) cover the sheen/raised cases; the 3D CTA and glows need Artifix tokens.

### 2.6 Motion

| Behaviour | Timing | Where |
|---|---|---|
| Collapse | `grid-template-rows: 1fr → 0fr`, 300ms ease-out | promo bar |
| Reveal | `animate-slide-in-up` | promo bar content |
| Row hover | 200ms | mega-menu rows |
| Card grow | border → transparent, padding 2 → 0, inner 14 → 16, 300ms ease-out | Explore tool cards |
| Media cover fade | 300ms | feed tiles once the poster loads |
| CTA fade | `opacity .2s cubic-bezier(0,0,.2,1)` | effects gallery hover CTA |
| Hover zoom | `scale(1.02)`, 300ms ease-out-quint | Shots cards; project cards ~5% |
| Hover rail | opacity 0 → 1, 150ms **(template)** | generation tiles |
| Lightbox | 150ms backdrop fade **(template)** | detail modal |
| Pulse | 2600ms ease-in-out **(template)** | generating glow |
| Ambient | 8s linear gradient band, blur 35px | Explore "release" tool card |
| Press | `brightness(.6)` (rows, cards); `scale(.97)` (video Generate); opacity .6 + `translateY(2px)` (tab bar); image Generate hover .9 / active .8; audio Generate hover 1.05 / active .95 | |
| Carousels | auto-advancing slides with story progress bars | auth modal media pane |
| Like | "like-burst" animation | Shots like pill |

Quanta durations (fast 100, normal 200, slow 300, slower 500 and steps) and easings (`ease-out (0,0,.2,1)`, `out-quart (.22,1,.36,1)` and others) cover all of these. Artifix: honour `prefers-reduced-motion` for autoplay, pulse and carousels (the template already does for video tiles and the glow).

### 2.7 Iconography

- Sizes: 16 (pill icons, menu checks, chevrons, glyphs in model tiles), 20 (tool-card icon, close X, flags, check marks), 24 (mega-menu tile icons, nav IconTiles). Tiles around icons are 36, 38, 40 or 48px.
- Close X uses stroke 1.5. Icon tiles are `#23262A` r12 (mega-menu) or white/5 r8 (model picker).
- Recurring glyphs: sparkle (Generate, credits, featured), diamond (resolution, Pricing), clock (duration), frame shape (aspect, drawn at the ratio), speaker (audio), wand (enhance), @ (elements), folder/book (History / How it works), heart, download, share, ⋯.
- Provider glyphs (lime bars for Seedance, ring for Kling, "G" for Google) and `public/model-icons/*.svg` in the template are third-party trademarks.
- Badges: TOP / NEW / PREMIUM are skewed −11° to −12°, uppercase SG 700.
- Template rule: icons are `lucide-react` (`Loader2`, `EllipsisVertical`, `Grid3x3`, `AudioLines`, `KeyRound` appear in studio components).

### 2.8 Button family

| Variant | Spec | Where |
|---|---|---|
| Lime 3D (marketing primary) | lime + gloss + 3D edge; sm 40 (14/500, r10, pad 8/16/10), md 48 (18/600, ls −.4px, r12, pad 16) | Explore CTAs, banners, audio Generate |
| Lime flat | lime, `#1A1A1A` text, r10, 14/500, px12 | header Sign up, cookie Accept, pricing CTAs |
| White 3D | white, `#1B1B1B` text, inset −3px black/32 | banner CTAs, Explore "Learn more" |
| White flat | white, `#131517` or `#1A1A1A` text | "Get Basic", "Learn now", assets "Start generating" |
| Brand-soft | lime text on lime/10, r12 | "Explore community", "Try for free" hover CTA |
| Brand-alpha | lime text on lime/24, 2px black/9 border, `backdrop-blur 8`, r12, 48px, ↗ icon | "View all …" |
| Pill | white/5, inset sheen, r10, 36px | Pricing, Enterprise, globe |
| Outline | transparent, 1px white/10 | cookie Preferences, OAuth, View, "Not sure which plan?" |
| Pink | `#FF005B` | "Get Max", "Get Pro Annual" |
| Dark neutral | `#2A2D32`, r12 | compare-table "Get Plan" |
| Disabled | opacity .5 + white/10 (auth Continue), or rgb(41,43,44)/rgb(115,116,117) | |

Template conflict: `components/studio/AGENTS.md` reserves lime `bg-primary` for the generation CTA and active states and uses `ghost`/`outline` for ordinary actions, while the live site also uses lime for Sign up and marketing CTAs. Artifix: lime for Generate, Sign up and the single primary CTA per screen; everything else ghost/outline.

---

## 3. Global chrome

### 3.1 Which chrome each page gets

| Page | Promo bar | Top nav ≥768 | Mobile top bar | Bottom tab bar | Footer |
|---|---|---|---|---|---|
| Explore `/` | rendered, collapsed (`data-expanded="false"`) | **marketing** 52px, sticky | yes, scrolls away | yes | lime panel + legal bar |
| Image `/ai/image`, Video `/ai/video` | **expanded** (45px) | **compact** 36px | yes | yes | none (fixed-height app screen) |
| Audio `/audio` | none | compact | none: 390 redirects to `/mobile/audio`, a full-screen composer sheet | none | none |
| Effects gallery `/effects` | none | compact, sticky | yes | **none** (no tab bar at 390) | **legal bar only** (no lime panel; [effects-gallery-1440--full](screens/effects-gallery-1440--full.png) bottom) |
| Effect detail `/effects/examples/<slug>` | none | compact | yes | yes | none observed |
| Effects generator `/effects/use` | none | compact | none: "EFFECTS ⌄" bar + close × | none | none |
| Community | none | compact + 52px sub-nav | none: tabs become a scroll strip | none | none observed (inner scroll container) |
| Pricing | none | marketing 52px, sticky | none: fixed round close (mobile-UA paywall page) | none | legal bar |
| Assets `/asset/all` | none | compact | yes, above the "mobile access coming soon" gate | yes | none |
| `/auth/sign-in`, `/auth/sso` | none | none (full page) | none | none | none |

Promo bar, tab bar and footer presence were read from the outlines (`header` box height, the tab bar's 66×44 lime "Generate" button at y≈795, legal-bar links) and the PNGs.

**Header height: two densities, verified from the outlines.**
- **Marketing header** (Explore `/`, `/pricing`): **52px** (`header#header-visual`), 32px logo tile at (16,10), nav items h28 at y12, right controls **36px** tall at y8 with r10 (Pricing 95×36, Enterprise 118×36, globe 36×36, Login 61×36, Sign up 74×36).
- **Compact app header** (`/ai/image`, `/ai/video`, `/audio`, `/effects`, `/effects/examples/*`, `/effects/use`, `/community/*`, `/asset/all`, the 404 page): **36px**, 20px logo at (16,8), the same nav items (h28, Inter 500 14/20) at y4, right controls **24px** tall with **r8**: Pricing 89×24 (sticker still overlapping its bottom edge), Enterprise 92×24, globe 24×24, Login 57×24, Sign up 70×24 (`image-1440.json`, `audio-1440.json`, `effects-gallery-1440.json`, `community-1440.json`, `route-asset-1440.json`). Under the 45px promo bar everything shifts down 45px (image nav at y49, canvas at y89 after an 8px gap); the community sub-nav starts at y36.
- The earlier "44–45px nav" readings were the promo bar (45px) or the header plus the 8px main gap.

### 3.2 Promo bar (`#header-promotion`)

Screens: [image-1440](screens/image-1440.png), [video-1440](screens/video-1440.png), [image-390](screens/image-390.png).

- **Purpose:** a one-line sign-up discount nudge above the nav, shown expanded only on generator pages.
- **Desktop:** full width, 45px measured (class `min-h-11`, 44px minimum), lime bg, `#131517` text, glow `0 0 12px rgba(209,254,23,.5)`, bottom border white/20.
  - Centred content: 16px tag icon, 8px gap, one sentence in Inter 600 14/20, then a CTA chip.
  - CTA chip: h24, px10, r6, white bg, 12/600, shadow `0 2px 4px black/20`.
  - The whole bar is a `<button>` that opens the sign-up modal (see "Click result" below).
  - Close: 28×28 r8 at right 16, 20px X (stroke 1.5).
  - Collapse: `grid-template-rows: 1fr → 0fr`, 300ms ease-out; content enters with `animate-slide-in-up`.
- **Mobile:** `sticky top-0 z-60`, 52–53px, left-aligned text wrapping to 2 lines. CTA chip hidden (`hidden md:inline-flex`), **no close button**.
- **Click result** ([image-promo-bar-click-1440](screens/image-promo-bar-click-1440.png), captured in review): the bar opens the **standard sign-up modal** (§4.8, with the Terms/Privacy/18+ checkbox), identical to the header Sign up; there is no separate discount flow. The bar stays visible, dimmed, behind the backdrop.
- Dismissal persistence was not verified.

Artifix: optional `header-promotion` grid row, only on generator pages, only when signed out with an active Stripe promotion. Add a close button on mobile too and persist dismissal per browser.

### 3.3 Top nav, desktop (≥768)

Screens: [home-1440](screens/home-1440.png), [home-nav-hover-1440](screens/home-nav-hover-1440.png), [home-nav-language-1440](screens/home-nav-language-1440.png).

**Layout**
- Wrapper `.area-[header]` is `position: sticky; top: 0; z-index: 51` at ≥768; it stays pinned on scroll (Explore and Pricing captures).
- `header#header-visual`: 52px on Explore/Pricing (36px compact density on app pages, §3.1), bg `#0F1113`, no border or shadow. Inner row `container flex items-center gap-12px`, padding 0/16.
- Left to right: logo tile 32×32 r8 at x16/y10 (links to `/`); `nav[aria-label=Main]` scroll host (x60, w930, h28 at 1440); right actions (`.hfnav-actions`, gap 12, starting x1002).

**Overflow**
- The link list is `overflow-x:auto` with a hidden scrollbar: `scrollWidth` 1957 vs `clientWidth` 930 at 1440.
- 72px right-edge fade mask `linear-gradient(to right, #000, #000 72px, #000 calc(100% - 72px), transparent)`; `data-scroll-start/end` toggle the edge fades.
- **No arrow buttons.** Items past roughly the 11th can only be reached by trackpad or shift-scroll.

**Nav item**
- `inline-flex`, gap 4, padding 4/8, h28, r8, Inter 500 14/20, ls .1px, inactive `#A8A8A8`.
- Active (`aria-current=page`): lime text. Hover: white text on white/5. Open dropdown: trigger keeps white/5.
- Focus: browser default `outline: 1px auto rgb(16,16,16)`, offset 1px, **effectively invisible** on the dark bg (verified with Tab).
- "New" badge: Inter 500 10/12, ls .1px, padding 2/6, r6, bg `#23262A`, text `#898A8B`, 4px after the label.
- Two labels use a shimmer sweep on the text (`--shimmer-text-highlight`).

**Items, in order:** Explore (link, active on `/`); Image, Video, Audio (links that also open mega-menus on hover); MCP (small menu); API (external, new tab); a 1×12 white/10 separator; then 17 plain links to other features (studios, Effects, Community, Canvas, plugins, etc.; three carry a "New" badge).

**Right actions (1440, marketing header; the compact header uses the same order at 24px tall, r8, see §3.1)**

| Control | Box | Style | Action |
|---|---|---|---|
| Pricing pill | `[1002,8,95,36]` | r10, white/5, inset sheen, diamond icon + "Pricing" 500 14/20 | `/pricing` |
| Discount sticker | `[1021,36,58,16]` | absolute, overlaps the pill bottom (top 28px); Inter 700 10/10, padding 2/6, r6, pink radial gradient, white text | text differs by viewport: "30% OFF" at 1440, "21% OFF" at 390 |
| Enterprise | `[1102,8,118,36]` | same pill, sparkle icon | external, new tab; desktop only |
| Globe | `[1224,8,36,36]` | icon only, r10, white/5 | language menu |
| Separator | 1px | white/10 | |
| Login | `[1285,8,61,36]` | lime text on lime/8, r10, px12, inset `0 2px 3px white/3` | auth modal (login); desktop only |
| Sign up | `[1350,8,74,36]` | lime bg, `#1A1A1A` text, r10, px12 | auth modal (sign-up) |

**Mega-menus** (Radix NavigationMenu, open on hover). Screens: [image](screens/home-nav-image-dropdown-1440.png), [video](screens/home-nav-video-dropdown-1440.png), [audio](screens/home-nav-audio-dropdown-1440.png), [mcp](screens/home-nav-mcp-dropdown-1440.png).
- Panel `.hfnav-viewport` at top 48, aligned to the container's left edge (x16) for Image/Video/Audio; MCP sits under its trigger (x296).
- Width follows content: ~894 (Image), ~915 (Video), ~926 (Audio), ~357 (MCP). `max-height: 800px`, scrolls with hidden scrollbar; Image and Video lists clip at the viewport bottom.
- r24, bg `#1C1E20`, border `rgba(217,217,217,.04)`, shadow (§2.5), padding 12.
- Two columns "Features" (~393) and "Models" (~476), each with a label row (Inter 14/20 `#898A8B`, px8). MCP has one column of 5 rows.
- Row `<a>`: grid `48px 1fr`, gap 12, padding 8, h64, r16. Hover bg `#131517`; active `brightness(.6)`; 200ms.
  - Icon tile 48×48 r12 `#23262A`, 1px transparent border (coloured when badged), 24px icon.
  - Title SG 500 14/20 `#F7F7F8`; description Inter 400 14/20 `#898A8B`, one line.
  - Badge at the tile's top-left, skewed −12°: TOP (`#FF005B`, white text; one blue variant) or NEW (lime, `#131517` text).
- Counts: Image 12 features + 12 models; Video 12 + 12; Audio 3 + 7. Clicking a trigger still navigates.

Artifix: build the Models column from our catalog (only callable models; TOP/NEW as catalog metadata). Keep the overflow mechanics but list only features we can back (Explore, Image, Video, Audio only if we ship it, Effects, Community, Pricing).

**Language menu** ([home-nav-language-1440](screens/home-nav-language-1440.png)): Base-UI dropdown, bottom-end under the globe, `[1036,52,224,242]` (`w-56`), r12, `rgba(35,38,42,.75)` + blur 40, ring white/5, padding 8, gap 8. Items h36 r8 padding 8: 20px round flag, native name 500 14/20, 16px check on the selected row (white/5 bg). 6 locales. The footer repeats the selector.

### 3.4 Mobile chrome (<768)

Screens: [home-390](screens/home-390.png), [home-390--full](screens/home-390--full.png), [home-mobile-generate-tap-390](screens/home-mobile-generate-tap-390.png), [audio-create-menu-390](screens/audio-create-menu-390.png).

**Top bar**
- 52px, bg `#0F1113`, wrapper `position: relative`: **not sticky**, it scrolls away ([home-section-banners-390](screens/home-section-banners-390.png)).
- Logo (32px) + wordmark (SG 700 18/18, visible only <md; 128×32 together on the image page), Instagram icon link 36×36, Pricing pill 95×36 with sticker, Sign up 74×36 r10.
- Hidden: Login, Enterprise, globe, every nav link (`max-md:hidden`).
- **There is no hamburger and no menu sheet.** Primary navigation is the bottom tab bar plus footer links.
- The nearest thing to a menu sheet is the composer's tool switcher on `/mobile/audio` and `/effects/use`: tapping the "CREATE AUDIO ⌄" / "EFFECTS ⌄" title opens a ~240px menu (r16, `#23262A` + blur) with a FEATURED list (active row white/5), an ALL list, and a floating 56px round × below it.

**Bottom tab bar (`#header-mobile`)**
- `sticky; bottom: -1px; z-50`, 57px (padding 4 + `env(safe-area-inset-bottom)`), bg `#131517`, top border, blurred dark glow behind (`h-45 blur-[2.25rem]`).
- 5 equal columns (~76px). Items 76×48 r12, padding 6, icon + label Inter 500 10/14. Active (`data-active=true`, route patterns like `/gallery/**`) white; inactive `#898A8B`; pressed opacity .6 + `translateY(2px)`.
- Tabs: **Home** (`/`), **Community** (`/community`), centre **Generate**, **Library** (`/gallery/all`), **Profile** (`/profile`).
- Generate: 66×44, r12, lime, inset `0 -3px 0 #829B19`, shadow `0 32px 12px black/15`, sparkle icon. It goes to `/generate`, which on mobile shows a **desktop-only gate**: centred uppercase 2-line SG 700 title, grey sentence, bordered "Got it" button.
- Signed out, tapping Library ended on the same gate ([library-tab-signedout-390](screens/library-tab-signedout-390.png)); Profile opened `/auth/sign-in` ([auth-profile-tab-390](screens/auth-profile-tab-390.png)).

Artifix: copy the tab bar, but the centre tab opens our working mobile composer (or an Image/Video create sheet), never a dead-end gate. Library → our assets; Profile → `/account` (auth modal or `/login` when signed out); Community only if v1 ships a public gallery.

### 3.5 Cookie banner

Screens: [home-cookie-banner-1440](screens/home-cookie-banner-1440.png), [home-cookie-banner-390](screens/home-cookie-banner-390.png).

- Third-party consent manager, `role=dialog`, **fixed bottom-right** `[1024,557,400,327]` (16px from the right and bottom edges); mobile x12, w366, bottom-anchored.
- r16, bg `#1C1E21`, padding 16. Title "Cookie Notice" 18/600 (also a link); body 14/20, 4–5 lines with an inline policy link.
- Three stacked full-width buttons 368×40, r10, Inter 600 14, gap 8: **Reject** non-essential (white/10), **Accept all** (lime, `#1A1A1A`), **Preferences** (transparent, 1px white/10, sliders icon, `aria-haspopup=dialog`).
- It can appear **several seconds after load** and can cover the bottom-right area (e.g. the History Filter popover and the canvas on [history-filter-popover-1440](screens/history-filter-popover-1440.png)). A second late banner (`.cc-window`) appears on some pages.
- **Preferences dialog** ([footer-cookie-preferences-1440](screens/footer-cookie-preferences-1440.png), captured in review): the legal-bar "Cookie Settings" button opens it **directly** (not the banner). `role=dialog aria-modal`, centred 640×732, r≈24, `#1C1E21`-ish, page dimmed. Header: title 600 ~18 + 24px round close (white/5). 4-line intro with an underlined policy link. "Select All" / "Unselect All" chips (24px, r6, white/10, 500 12/16). Then one card per category (r≈16, slightly raised): lime 28×16 switch + 600 16 title + "Learn more ›" chip (24px, r6, white/10), and a 14/20 grey description. Categories: Essential (on, locked), Performance & Functionality (on), Advertising (off), Analytics & Customization (off); the list scrolls inside the dialog. Pinned footer: lime "Save Changes" 133×40 r10, 600 14/16 `#1A1A1A`.

Artifix: our own lightweight card with the same three choices, Reject first and equal weight, non-essential off by default, loaded before analytics, positioned so it never covers the primary CTA. Our Preferences dialog copies the category-card pattern (switch + title + description, Essential locked on) with only the categories we actually use, and the legal-bar "Cookie settings" link opens it directly.

### 3.6 Footer

Screens: [home-footer-1440](screens/home-footer-1440.png), [home-footer-390](screens/home-footer-390.png), [home-footer-bottom-390](screens/home-footer-bottom-390.png).

- **Lime panel** (`footer#footer-landing`): bg lime, text `#131517`, `container py36 px16`, gap 72 between blocks.
  - Top: 2-line H2 (3 words) SG 500 40/48 uppercase, max-w 384, beside a link-group grid of 5 columns at xl (~157 wide, gap 48), 3 at md, 2 below.
  - 10 groups; heading Inter 500 16/24 at 48% alpha (14/20 at 390); links Inter 500 16/24, ls −1%, 12 apart; **hover opacity .6**.
  - Bottom row: street address left, 5 social text links right (gap ~32); at 390 socials form 2 columns above the address.
- **Legal bar** (`footer.area-[footer]`): bg `#0F1113`, padding 24, Inter 400 14/20 white/60. Left: ©. Right: language selector, Help center, Cookie Notice, **Cookie Settings** (button → Preferences dialog, §3.5), Terms, Privacy, Report a vulnerability (white 14/500). At 390 it is centred in 3 lines with © last.
- Which pages carry which part is in §3.1: the lime panel appears only on Explore; `/effects` and `/pricing` end with the legal bar alone.

### 3.7 Auth entry points

| Entry | Result (signed out) | Screen |
|---|---|---|
| Header Login (desktop only) | auth modal, login variant | [home-login-modal-1440](screens/home-login-modal-1440.png) |
| Header Sign up (desktop and mobile) | auth modal, sign-up variant; full screen <md | [auth-signup-1440](screens/auth-signup-1440.png), [home-signup-modal-390](screens/home-signup-modal-390.png) |
| Promo bar (whole bar) | the standard sign-up modal (with consent checkbox) | [image-promo-bar-click-1440](screens/image-promo-bar-click-1440.png) |
| Explore sign-up block | auth modal | [home-1440](screens/home-1440.png) |
| Image dock `+` and `@` | auth modal | [image-references-click-1440](screens/image-references-click-1440.png) |
| Image Generate | fake "In progress" tile, then full-canvas sign-up gate | [image-generate-signedout-later-1440](screens/image-generate-signedout-later-1440.png) |
| `/generate` sidebar "Log in" | auth flow | [route-library-1440](screens/route-library-1440.png) |
| Mobile Profile tab | full page `/auth/sign-in` | [auth-profile-tab-390](screens/auth-profile-tab-390.png) |
| Pricing plan CTAs | require sign-in (not clicked) | |
| Video "Add references" / Upload file | **no gate**: asset picker and OS file chooser open | [video-upload-file-signedout-1440](screens/video-upload-file-signedout-1440.png) |
| Video / Effects Generate | not clicked; gate unverified | |

Details of the modal and pages are in §4.8.

### 3.8 Signed-in header

Avatar, credit balance and account menu cannot be seen signed out, and the template has no header at all (it uses a left `StudioSidebar`; see §4.9). Artifix: an original design in the pill style (36px, r10, white/5): credits pill + avatar menu (Account, Billing → Stripe portal, Sign out).

---

## 4. Pages

### 4.1 Explore (home) `https://higgsfield.ai/`

Screens: [home-1440](screens/home-1440.png), [home-1440--full](screens/home-1440--full.png) (first 5000px), [home-390](screens/home-390.png), [home-390--full](screens/home-390--full.png), [home-preset-card-hover-1440](screens/home-preset-card-hover-1440.png), [home-feed-tile-open-1440](screens/home-feed-tile-open-1440.png), and the per-section captures listed with each block.

**Purpose:** a marketing landing that doubles as a content hub: featured tools, a sign-up nudge, promo banners, community presets and projects, and per-model public feeds. Everything is public content; there is no empty state.

Blocks, top to bottom:

#### 4.1.1 Hero feature carousel

- Horizontal scroller, hidden scrollbar, px16; `ul` flex gap 20. Card width **312 (base) / 400 (md) / 512 (xl)**; ~2.8 cards visible at 1440 (third cut at the edge), ~1.1 at 390 (swipe only).
- Card: 16:9 `figure` (512×288), r8, inset hairline highlight, `<video preload=none muted loop>` with poster. 12px below: title SG 700 16/24 uppercase ls −4% (truncated) and subtitle Inter 12/18 (14/20 at xl) `#898A8B`. Whole card is a link overlay.
- **Hover** ([home-feature-card-hover-1440](screens/home-feature-card-hover-1440.png)): title turns lime, video plays, a 40×40 round "next" arrow fades in at the right edge (white/5, blur 40, lg+ only). **Active:** `brightness(.6)`.
- **Skeleton:** un-hydrated slots (5 of 10 at load) render a `#23262A` bar, r6, ~⅔ card width × 48px, in place of the text block.

#### 4.1.2 Sign-up block + tool-card grid

One row at lg (`flex-col` → `lg:flex-row`, gap 20; 12 on mobile).

- **Sign-up block** (signed out only): 640×272 at 1440 (`lg:w-[48%] max-w-160 min-h-66`; `aspect 351/197` below lg). One `<button>` opening the auth modal: r20 (r8 mobile), bg `#1C1E20`, `ring-1 inset white/20`, hover opacity .95.
  - Background: looping video + image under a left-to-right scrim `black/85 → /70 (38%) → /25 (70%) → /15`.
  - Content padding 22 at lg (12 base, 24 at ≥700): 2-line uppercase headline (line 1 white→`#999` vertical gradient fill, line 2 lime gradient fill); 3 checklist bullets 12/18 white/60 with 16px check icons (3rd hidden <430px); CTA at the bottom, 48px (40 below lg), min width 258, r10, lime 3D, label 16/600 `#1B1B1B` (long label at lg+, 3-word label below; full width <430px).
- **Tool cards:** `grid-cols-3`, gap 12, `auto-rows-fr` at lg (241×130 each); 2 columns gap 8 below lg (175×134 at 390).
  - Outer `<a>` r16, 1px white/5 border, padding 2; inner panel r12 `#23262A`, padding 14, flex-col justify-between: 20px icon; title Inter 600 14/24 white + optional skewed lime NEW (inline after the title at lg; **below lg it moves to the card's top-right corner**, [home-390](screens/home-390.png)); description 12/18 `#898A8B` (14/20 below lg).
  - **Hover** ([home-tool-card-hover-1440](screens/home-tool-card-hover-1440.png)): border → transparent and outer padding 2 → 0 (card grows 2px per side), inner padding 14 → 16, 300ms ease-out.
  - One "release" variant: dark bg with an animated green→blue gradient band (8s linear, blur 35px) and a dodge-blend border.
  - 390 shows 4 cards (the release card and one other are `hidden lg:flex`).

#### 4.1.3 Promo banners

- **Banner A, "perspective wall"** ([home-section-banners-1440](screens/home-section-banners-1440.png), [-390](screens/home-section-banners-390.png)): `section` h400 at md+ (min-h 360 mobile), r24, border white/15, bg `#000`. Video panels tilted in 3D perspective on both sides; centre column (max-w 660, gap 24): logo + wordmark image, glowing lime badge graphic, 2 lines of 14/20 copy (white/60, then white bold), lime sm CTA. At 390 the content stacks over a dimmed wall.
- **Banner B, release** (md+ only, `hidden md:flex`): h352, r24, bg `#131416` with a white/3 top gradient, `clip-path: inset(0 round 24px)`. Centre: wordmark graphic, 2-line caption 14/20 500 white/60, white sm CTA (40px, 14/600, r10, inset −3px black/32). Decorative UI vignettes left and right.
- **Supercomputer banner** ([home-section-supercomputer-1440](screens/home-section-supercomputer-1440.png)): block link, aspect **1408/429 at lg**, 5/2 at sm, 343/361 mobile; r24, `#000`, lime outer glow, lime perspective grid floor. Centre (gap 36): icon cluster, H2 SG 700 56/58.8 lime (36/40 mobile), subtitle Inter 500 16/24 `#C5D9A2`, white CTA (50px, r12, 16/600, padding 12/20/14, inset −3px `#C7C7C7`, shadow `0 9px 22px black/15`). Floating glass cards (r16, white/10 + blur) with white and lime status pills.
- **Canvas banner** ([home-section-canvas-1440](screens/home-section-canvas-1440.png); md+ only): ~1408×300, r24, teal→blue gradient. Left: SG 700 16/16 eyebrow (ls 2.56px, white shimmer fill), 2-line H2 48/50 (white→`#D3FFF8`), 2 lines white/70, white sm CTA with sparkle. Right: collage of canvas nodes.
- **Photodump banner** ([home-section-photodump-1440](screens/home-section-photodump-1440.png)): link card 1408×280, r32 md (r20 mobile), vertical gradient `#A0AAB7 → #2E343A`, shadow `0 4px 4px black/25`, **hover opacity .8**. Left: skewed lime tag (SG 700 14/20, px12, r6, `skewX(-11deg)`), 2-line H2 SG 700 44/44 white/90, one line of copy, white CTA 48px r12. Right: fanned stack of rotated photos.

#### 4.1.4 Community presets masonry

[home-section-community-presets-1440](screens/home-section-community-presets-1440.png)

- Header (`flex-wrap justify-between items-end gap-16`): lime title link SG 700 28/32 uppercase + 1-line subtitle 14/20 `#898A8B`; right: 2 md buttons 48px r12 Inter 600 18/24 (lime "Start generating", white "Learn more").
- Body: CSS-columns masonry, **6 columns × 228px**, gap 8 at 1440; 1 column (358×636 tiles) at 390.
- Cards: `article`, 9:16 (some shorter), r12, `#1C1E21`, lazy poster, full-card "Open preset" button. Some tiles carry a type chip top-left.
- **Hover** ([home-preset-card-hover-1440](screens/home-preset-card-hover-1440.png), captured in review; the overlay buttons are in the DOM for every card and fade in on hover): top-right "More options" ⋯ 28×28 circle (white/5, 8px inset), plus an "Expand example" 28×28 circle above it on some cards; bottom row 8px inset: **Like pill** 28px tall, full radius, white/8, heart + count Inter 600 14/20 white (left) and a lime **"Recreate"** chip 104×28, r8, Inter 500 14/16 `#1A1A1A` with a copy icon (right).
- Container clipped at **max-h 1024** with a **208px bottom fade** to page bg; centred "View all presets" brand-alpha lg button.

#### 4.1.5 Community projects grid

[home-section-projects-1440](screens/home-section-projects-1440.png), [home-project-card-hover-1440](screens/home-project-card-hover-1440.png), [home-section-projects-390](screens/home-section-projects-390.png)

- Header: lime H2 SG 700 28/32 uppercase (24/28 at 390) + subtitle.
- Grid `grid-cols-4` gap 20 at lg (337×191 cards); 2 columns gap 8 below sm.
- Card (`article.community-project-card`): r10, cover ratio 1.7647, `#1C1E21`, top shade `black/.52 → .31 (50%) → transparent`; top-right award ribbon 32×40 (gradient variants, tooltip button); bottom row padding 8 with author chip (28px pill, black/30, blur 12, 24px avatar with gradient ring) and likes pill (28px, heart + count Inter 500 12/16, black/30, blur 40). Full-card link.
- **Hover:** title appears top-left (Inter 500 16/20, up to 2 lines), username slides out of the author chip, likes pill shown, sheen (`130deg white/20 → 0`) and radial glow fade in, cover zooms ~5%. **Press:** black/30 overlay. **Touch (390):** likes pills always visible.
- Row 3 is cut by a 240px fade (`transparent → #0F1113 at 73%`) with a centred brand-soft md "Explore community" button.

#### 4.1.6 Per-model community feeds (6) with interleaved banners

[home-section-model-feed-1440](screens/home-section-model-feed-1440.png), [home-section-model-feed-390](screens/home-section-model-feed-390.png), [home-feed-tile-hover-1440](screens/home-feed-tile-hover-1440.png)

- Order: feed (flagship video model) → Supercomputer banner → feed (image model) → Canvas banner (md+) → feed (studio) → feed (previous video model) → Photodump banner → feed (photo model 1) → feed (photo model 2).
- Section `section#<slug>-community`, `scroll-mt-20`. Header px16 mb20: lime title link SG 700 28/36 uppercase ls −2% (16/24 at 390) + subtitle 14/20.
- Body: **fixed height `h-224` (896px)**, overflow hidden; masonry **2 columns (base, md), 3 (lg), 4 (xl)**; at 1440 columns are 344px with 8px gutters (`pr-2`, `space-y-2`). Tiles are `aside`, r12, native media aspect. Bottom fade + "View all of {model}" brand-alpha lg button.
- Tile states: **loading** = `#1C1E20` cover that fades out over 300ms once the poster loads (poster `alt` reads as a loading message; unloaded tiles are empty dark blocks); **video** = `preload=none`, plays on hover, black while buffering; **hover** (desktop) = full-tile gradient `black/60 → black/20` + header row (padding 8) with 28px avatar, username Inter 500 14 (hover lime) and a **Like pill** (40px, fully rounded, white/8, heart + count 14/600, hover white/24, `aria-pressed`). Whole tile is a button: clicking it **navigates to `/publications/<uuid>`** (URL and document title change) and renders the full-screen publication detail (§4.6.5, [home-feed-tile-open-1440](screens/home-feed-tile-open-1440.png)).

#### 4.1.7 "Explore more" chip cloud and footer

[home-section-explore-more-1440](screens/home-section-explore-more-1440.png), [-390](screens/home-section-explore-more-390.png)

- `section` bg `#0F1113`, py80 md (py40 mobile). H2 centred SG 700 48/56 uppercase, mb32 (28/36 at 390).
- ~40 SEO link chips, `flex-wrap justify-center`, gap 8: h32, px12, **r8 at md, fully rounded on mobile**, bg `#1C1E20`, text `#898A8B` Inter 500 16/24. Hover `#23262A`; active button-primary bg.
- Then the footer (§3.6).

**Artifix notes (Explore)**
- Keep the section skeleton: hero carousel → sign-up block + 3×2 tool cards → one or two promo banners (our own art) → community masonry → per-model feeds (896px fixed height, 2/3/4 columns, fade + "View all") → chip cloud → footer.
- Feeds come from our own MongoDB/R2 published generations; use `ScreenEmptyState` when a model has no public items; hide the sign-up block when signed in.
- Copy the media strategy: posters, `preload=none`, hover-to-play on desktop, lazy images, 300ms cover fade. Add IntersectionObserver autoplay (or poster-only) on touch.

---

### 4.2 Image generator `/ai/image?model=<slug>`

Screens: [image-1440](screens/image-1440.png), [image-1440--full](screens/image-1440--full.png), [image-pill-hover-1440](screens/image-pill-hover-1440.png), [image-390](screens/image-390.png), plus popovers below.

**Purpose:** single-surface prompt-to-image. The canvas below the nav *is* the history (the user's feed when signed in, an empty hero when signed out). Prompting happens in a floating bottom dock. **No left panel, no Create/Edit tabs, no History tab.** Default model on the live site: `?model=gpt_image_2`.

**Layout (1440)**
- Canvas `[0,89,1440,811]`, full bleed, no page scroll signed out.
- **"View"** button `[1345,89,79,32]` (16px gutter): `q-button-outline xs`, 1px white/10, r8, 500 14/16, grid icon. Opens the View menu (below).
- **Academy banner pill**, centred ~`[491,131,458,58]`, fully rounded, white/5: 38px circular book tile; 2-line text (14px semibold white / 12px secondary); white "Learn now" pill `[812,141,85,38]` (bg `#FFF`, text `#1A1A1A`, 600 12/16, shadow `0 2px 4px black/10`); close circle 38px (white/5, icon `#828282`).
- **Empty hero**, centred: four tilted overlapping photos ~136–158px (one circular, light frame); headline at y=425, 539px wide, SG 700 **36/36** uppercase ls −0.56px, line 1 white (3 words), line 2 lime naming the featured model; sub-line Inter 400 16/24 secondary (~12 words).
- **Prompt dock**: `position: fixed; bottom: 16px; left: 50%; translateX(-50%)`, `hidden md:flex`.
  - Outer shell `[280,760,880,124]`: `#1C1E21`, r20, padding 4, shadow `0 32px 24px black/15`.
  - Inner `[284,764,872,116]`: `#27292C`, r16, padding 12, `flex gap-12 items-end`. Prompt column 716 wide.
  - Field `[300,780,708,20]`: contenteditable Inter 400 14/20, grey placeholder; grows upward, hidden scrollbar.
  - Pill row at y=836: every pill **32px**, gap 4. Generate at the right `[1024,788,120,80]`.

**Dock controls (GPT Image 2 default)**

| Control | Box | Look | Action |
|---|---|---|---|
| `+` References | `[296,836,32,32]` | icon-only, grouped with `@` in one white/5 r8 group with a 1px divider; hover `neutral-reverted-10`, active `-20`; focus 2px lime inset ring | reference upload; **signed out: auth modal** |
| `@` Elements | `[329,836,32,32]` | same | pick saved elements (mentions); signed out: auth modal ([image-elements-click-1440](screens/image-elements-click-1440.png)) |
| Model pill | `[365,836,160,32]` | white/5, r8, 16px provider glyph, name 500 14, chevron; **hover: chevron turns lime**; open: white/10 | model picker |
| Aspect "Auto" | `[529,836,75,32]` | `h-8 px-3 py-1.5`, r8, white/5; hover / `data-popup-open` white/10; focus-visible 2px lime outline (−2 offset); disabled opacity .4 | aspect menu |
| Quality "High" | `[608,836,75,32]` | gem icon + label | quality menu |
| Resolution "2K" | `[687,836,62,32]` | gem icon + label | resolution menu |
| Batch "1/4" | `[754,836,98,32]` | white/5 r12; `−`/`+` 16px icons `#898A8B` → white on hover, disabled opacity .4 at the limits; "1" 600 14 white, "/4" secondary | images per run 1–4 |
| Scroll ‹ › | 28×28, r8, white/5 | appear at the row edges only when pills overflow | scroll the pill row |

**Generate** `[1024,788,120,80]`: lime, r12 (inner 14), bottom 3px border `rgba(217,217,217,.04)`, shadow stack from `0 10px 34px 24px black/15`, blurred `#CDFF00` glow blob. Label "GENERATE" SG 700 12/18 uppercase `#131517`; cost row SG 500 12/16: sparkle, old price struck at opacity .4, current price. Hover `brightness(.9)`, active `.8`, disabled opacity .4 + `not-allowed`. **Enabled even with an empty prompt.** Cost changes with model and settings (GPT Image 2 High/2K/×1: 8.5 → 6.5; Nano Banana Pro 1K: 2; Soul 2.0 2k: 0.125; signed-out visitors see the promo strike-through).

**Settings menus** (Base UI `role="menu"`, `q-dropdown-popup`): open **upward** (`data-side="top"`) anchored to the pill; wider ones use `side="right" align="end"`. Container `rgba(35,38,42,.75)` + blur 40, r12, padding 8, gap 2, ring white/5. Group label 500 12/16 white/50 (padding 8). Items r8, padding 8, gap 8, 500 14/20 white, ls .1px; optional description 400 12/16 white/50. Checked = white/5 + trailing ✓; hover and keyboard focus = white/5.

| Menu | Box | Contents |
|---|---|---|
| Aspect ([image-aspect-popover-1440](screens/image-aspect-popover-1440.png)) | `[529,442,200,390]` | Auto ✓, 1:1, 3:2, 2:3, 16:9, 9:16, 4:3, 3:4, 21:9; 36px rows with an outline glyph drawn at each ratio |
| Quality ([image-quality-popover-1440](screens/image-quality-popover-1440.png)) | `[687,652,300,216]` | Low, Medium, High ✓; 54px two-line rows |
| Resolution ([image-resolution-popover-1440](screens/image-resolution-popover-1440.png)) | ~`[754,652,300,216]` | 1K (1024px), 2K ✓ (2048px), 4K (4096px) |
| View ([image-view-menu-1440](screens/image-view-menu-1440.png)) | ~`[1236,128,188,254]`, below the button | "Layout": Square, Masonry ✓; "Split by date" switch (off); "Card size" segmented slider; the View button gets white/20 while open |
| Tooltip | `[576,802,112,26]` | Radix tooltip, side top, `shadow-md` (e.g. "Prompt enhance") |

**Model picker** ([image-model-picker-1440](screens/image-model-picker-1440.png), [image-model-picker-all-models-1440](screens/image-model-picker-all-models-1440.png)): the shared picker in §5.2, opened side top / align start at `[365,190,402,642]`. Live lists: 15 "Featured" + 22 "All models" rows (including PREMIUM/NEW badges and one ✓ selected). Search typing was not exercised.

**Per-model differences**

| Model | Pills | Extras | Screen |
|---|---|---|---|
| GPT Image 2 | `+` `@` · Model · Aspect Auto · Quality High · Resolution 2K · Batch | none | [image-1440](screens/image-1440.png) |
| Soul 2.0 (`?model=soul-v2`) | `+` only (no `@`) · Model · Aspect 3:4 · Resolution "2k" · Prompt-enhance toggle (wand, "Off", tooltip) · Batch · "Color Transfer" (NEW, via ›) | prompt field narrows to 496px; CHARACTER slot (~80×80, "+", 11px uppercase label) and Style card (~120×80, preset image + lime uppercase name, glass "✎ Change" pill `[929,794,83,24]` r8); model-specific empty state (logotype over an image marquee + outline "Learn about…" 194×48 r12) | [image-soul-v2-1440](screens/image-soul-v2-1440.png) |
| Soul 2.0 style picker | n/a | ~878×536 panel above the dock: promo header with lime CTA and collage; pill tabs Curated / My Moodboards; "Search presets…"; 5-column grid of ~165px preset images with centred 600 12 labels; × | [image-soul-v2-style-picker-1440](screens/image-soul-v2-style-picker-1440.png) |
| Nano Banana Pro | `+` `@` · Model · 3:4 · 1K · Batch · "Draw" | "Draw" leaves for `/ai/video?image-inpaint=true…` (Draw-to-Edit / Draw-to-Video modal) | [image-nano-banana-pro-1440](screens/image-nano-banana-pro-1440.png), [-draw](screens/image-nano-banana-pro-draw-1440.png) |

**Signed-out Generate** ([image-generate-signedout-1440](screens/image-generate-signedout-1440.png), [-later](screens/image-generate-signedout-later-1440.png); clicked with an empty prompt): immediately the empty hero, the Academy pill and the View button disappear and a centred 672×378 (16:9) tile appears at `[384,105]` with an animated grey pixel-noise mosaic and a top-left glass chip (lime spinner + "In progress"). Within ~20s a full-viewport gate (not `role=dialog`) replaces the canvas: heavily blurred gradient backdrop, ~28px/600 white title (create an account to see the result), 16px muted sub-line, lime "Sign up for free" 320×48 r12 Inter 600 16/24, "Already have an account? Sign in", ~40px round close (white/20) top-right over the promo bar. The dock stays usable underneath; nothing is generated.

**Mobile (390)** ([image-390](screens/image-390.png), [image-create-sheet-390](screens/image-create-sheet-390.png), [image-generate-signedout-390](screens/image-generate-signedout-390.png)): **the dock is hidden** (no way to prompt). Promo bar wraps (52px). View `[295,105,79,32]` stays; Academy pill goes full width with truncated text; collage shrinks to ~210px; headline SG 700 20/20. Bottom tab bar present; centre button → `/generate` "mobile access coming soon". Footer hidden.

**Artifix notes (Image)**
- Copy the canvas + bottom dock pattern (template `StudioPromptBox` / `PromptBox`; live dock is 880 wide vs template default 830).
- Pills are schema-driven: render a pill only if the selected model has the property, with options from the schema enum (Soul resolution is 720p/1080p, Grok quality low/medium, Recraft resolution 1k only, Ideogram `rendering_speed`). The live GPT-Image controls (aspect, quality low/medium/high, resolution 1k/2k/4k, enhance) match the documented `marketing-studio/image` schema; label those models by their docs names, never "GPT".
- Batch: Soul schemas declare `batch_size` enum [1,4] only; most other image schemas have no batch parameter. Show the stepper only where it exists, or implement N parallel submissions (each billed and recorded). Decision pending.
- Soul extras map to `enhance_prompt`, `style_id`/`style_strength`, `custom_reference_id`/`custom_reference_strength`. Do not build "Color Transfer" or "Draw" (no documented params).
- Picker lists only documented image endpoints (see [model-catalog.md](model-catalog.md)).
- Signed out: open the auth modal on Generate before any server call; persist the draft prompt and settings through sign-in.

---

### 4.3 Video generator `/ai/video`

Screens: [video-1440](screens/video-1440.png), [video-1440--full](screens/video-1440--full.png), [video-hover-states-1440](screens/video-hover-states-1440.png), plus popovers below.

**Purpose:** a fixed-height app screen (no page scroll at 1440) with a **320px control panel on the left** and a flexible canvas on the right.

**Routes and URL state**

| URL | Renders |
|---|---|
| `/ai/video` | rewrites to `?model=seedance_2_5` ([video-nomodel-1440](screens/video-nomodel-1440.png)) |
| `/ai/video?model=<slug>` | Create Video tab for that model; slug styles are mixed (`seedance_2_5`, `kling3_0`, `veo-3-1-preview`); document title changes per model |
| `…&select=preset&for=motion` | preset/model picker open in the canvas |
| `/ai/video/edit` | Edit Video tab; choosing a tool adds `?model=seedance_2_5_edit` |
| `/ai/video/motion?model=kling-3-motion-control` | Motion Control tab |
| `?model=seedance_2_5_extend` | Extend Video sub-tab |

**Grid (1440×900):** `grid-cols-[20rem_1fr]`, gap 8, 16px sides, 8px bottom, max width 1920, centred. Panel x16–336; canvas x344–1424 (1080 wide). Both fill below the header: ~778px tall with the promo bar, 828 without.

**Left panel (Create Video, Seedance 2.5)**
- Card: `#131517`, 1px `rgba(217,217,217,.04)`, r20, overflow hidden, `self-start`.
- **Mode tabs** Create Video / Edit Video / Motion Control: underline tabs 36px, gap 12, padding 16 sides / 12 top, Inter 500 14/20; active `#fff` + 2px white bottom border; inactive white/60. They switch routes.
- Scroll column: padding 8, 8px vertical gap, hidden scrollbar. **The Generate footer is outside the scroll area and pinned** (8px sides, 12px bottom). At 900px tall the Quality/Bitrate tiles sit under the footer; opening one scrolls the column ~46px.
- **Preset banner**: `<figure role=button>` 302×130, r12, looping muted video; bottom-left lime SG bold uppercase preset name ("GENERAL") over the model name Inter 12/18 white/80. Top-right **Change** chip 81×24, r8, `rgba(27,27,27,.3)`, 1px white/6, Inter 500 12, pencil; turns lime with black text while the picker is open. **Media-error state:** uppercase "error while loading the media" over a dark red tint ([video-tab-edit-1440](screens/video-tab-edit-1440.png)).
- **Input-mode segmented** References / Extend Video: 302×40, white/5, 1px white/10, r12, padding 4, gap 4; tabs 144×32 r8 Inter 500 12/16 with icons; active white text on a raised dark pill, inactive white/50.
- **"Add references" drop zone**: wrapper white/5 r12 padding 4; inner 160px (148 below md), r8, dashed 1px white/5 (dash 4 4); three overlapping 36px glass circles (image/video/audio icons, −8px overlap); title Inter 600 14/16; caption 12/16 `#828282`. Invisible full-cover `<button aria-label="Add references">`; focus = 1px inset ring. Signed out it opens the asset picker (no login gate).
- **Prompt card**: 302 wide, 160–256px (`min-h-40 max-h-64`), white/5, r12. Label "Prompt" Inter 500 14/16 at 12/12. Lexical contenteditable (`role=textbox`, `aria-placeholder`) Inter 14/20, padding 12 (36 top); placeholder ~2 lines with examples and an "@" hint. Footer chips: **@ Elements** 85×26 r8 white/5 600 12/18 (opens the asset picker on Elements); **Audio** toggle (speaker + "On"; Off = muted icon + dimmed text; [video-audio-off-1440](screens/video-audio-off-1440.png)).
- **Model row** 302×54, r12, white/5 (hover/open white/8), padding 8×12: label 500 12/16 white/60, value 500 14/20 + family glyph, chevron → model dropdown.
- **Setting tiles**: 2-column grid of 147×54, gap 8, same styling. Seedance 2.5: Duration 5s, Aspect 16:9, Quality 1080p, Bitrate High.
- **Generate** 302×48, r12, 1px border, lime with radial highlight (`rgb(239,254,23)` at 40%), darker bottom edge via 2px bottom padding; Inter 600 16/24 `rgb(20,21,26)`: "Generate" + sparkle + credits; `active: scale(.97)`. Not clicked.

**Setting popovers** (Radix, side right, align end; float over the canvas)
- **Duration** ([video-duration-popover-1440](screens/video-duration-popover-1440.png)): 262 wide, glass bg, blur 40, subtle ring, padding 2. Header caption "Total duration" + bold value. `role=slider` 4–30 step 1, arrow/Home/End keys, `aria-valuetext` "5 seconds". Track 24px white/5, fill white/20, dot ticks labelled 4 · 10 · 15 · 20 · 30 (10px). Handle = lime 2px bar, 12 → 16px on hover/drag; lime outline on focus.
- **Aspect** ([video-aspect-popover-1440](screens/video-aspect-popover-1440.png)): ~160 wide, 6 rows ~38px: 21:9, 16:9, 4:3, 1:1, 3:4, 9:16; selected = white/~8 + ✓.
- **Quality** ([video-quality-popover-1440](screens/video-quality-popover-1440.png)): 480p, 720p, 1080p.
- **Bitrate** ([video-bitrate-popover-1440](screens/video-bitrate-popover-1440.png)): High (sparkle; less compression, larger) / Standard (bolt; more compression, smaller), each with a subtitle.
- **Direction** (Extend only; [video-extend-direction-1440](screens/video-extend-direction-1440.png)): Sequel (default) / Prequel.

**Credit cost as displayed (signed out; reference only, never copy numbers)**

| Settings | Cost | Screen |
|---|---|---|
| Seedance 2.5 · 5s · 1080p · High | 80 | [video-1440](screens/video-1440.png) |
| · 10s · 1080p | 160 | [video-duration-10s-cost-1440](screens/video-duration-10s-cost-1440.png) |
| · 30s · 1080p | 480 | [video-duration-30s-cost-1440](screens/video-duration-30s-cost-1440.png) |
| · 5s · 720p | 35 | [video-bitrate-popover-1440](screens/video-bitrate-popover-1440.png) |
| · 5s · 480p · High or Standard | 15 | [video-480p-high-cost-1440](screens/video-480p-high-cost-1440.png), [video-480p-standard-cost-1440](screens/video-480p-standard-cost-1440.png) |
| · audio Off | 80 (unchanged) | [video-audio-off-1440](screens/video-audio-off-1440.png) |
| Kling 3.0 General · 5s · 16:9 · 4K | 30 | [video-kling3-1440](screens/video-kling3-1440.png) |
| Kling 3.0 named preset | old "14" dimmed, then "10" | [video-kling3-selected-1440](screens/video-kling3-selected-1440.png) |
| Veo 3.1 · 720p · 16:9 · 8s | 80 | [video-veo31-1440](screens/video-veo31-1440.png) |
| Kling 3.0 Motion Control · 720p | 7 | [video-tab-motion-1440](screens/video-tab-motion-1440.png) |
| Edit tool, no source video | no number | [video-edit-tool-edit-1440](screens/video-edit-tool-edit-1440.png) |

The cost updates live, scales linearly with duration and with resolution; bitrate and audio do not change it; promos show the old cost dimmed before the new one (template `PromptBox.Generate oldCost`).

**Model dropdown** ([video-model-dropdown-1440](screens/video-model-dropdown-1440.png), [-allmodels](screens/video-model-dropdown-allmodels-1440.png)): the shared picker (§5.2), side right, ~402×570. Rows carry spec chips (diamond = max resolution, clock = duration range, or capability chips such as "Edit Video", "Audio") and a speaker glyph for native audio. 19 "Featured" rows; "All models" has 10 family rows (10px grey one-line description + chevron; hover opens a ~280px side submenu of variants) and 1 leaf row.

**Preset/model picker ("Change")** ([video-model-picker-1440](screens/video-model-picker-1440.png), [video-model-picker-kling3-1440](screens/video-model-picker-kling3-1440.png)): **not a modal**; it replaces the canvas content and leaves the panel untouched.
- Top bar: horizontally scrolling strip of 34 family tabs (45px, Inter 500 16/24, glyph; active white + 2px underline, inactive white/60; first three carry a lime NEW badge). Right: search 249×40 r12 `#1C1E20` (placeholder 500 16) and close 40×40 r12.
- Switching tabs immediately rewrites `?model=` and the title, then loads that family's presets; the panel changes only once a preset is picked.
- Grid: 200×267 (3:4) cards, r16, gap 8, 5 columns at 1440; muted looping video; title bottom-left SG 700 20/28 uppercase. First card is always GENERAL (manual). Seedance 2.5 has only GENERAL; Kling 3.0 has 8. A 115×48 lime/5 r12 button with no DOM text sits below (probably load-more).
- Picking a card applies model + preset, closes the picker, rewrites the URL, and rebuilds the panel.

**Asset picker** (from "Add references" or "@ Elements", signed out; [video-add-references-click-1440](screens/video-add-references-click-1440.png), [video-assets-elements-tab-1440](screens/video-assets-elements-tab-1440.png), [video-upload-file-signedout-1440](screens/video-upload-file-signedout-1440.png), [video-elements-popover-1440](screens/video-elements-popover-1440.png))
- Floating panel to the right of the left column (x341–939, y90–760, ~598×670), dark glass, r~20, inner well r16.
- Pill tabs 32px fully rounded Inter 600 12/16: Uploads, AI Influencer, Elements, Image / Video / Audio Generations, Liked (row scrolls). Selected = white fill, `rgb(11,11,11)` text; AI Influencer always lime-tinted (lime/14, lime text); others white on transparent. Close 32px circle white/5 (`aria-label` "Close assets picker").
- Toolbar: section caption 12px secondary; Filter 77×28 r10 white/5; search (Elements tab only).
- Uploads: first tile "Upload file" 132×132 (upload-cloud icon) → OS file chooser, no login prompt; empty text "No uploads found".
- Elements empty: 48px glass "@" tile, "No elements yet" white semibold, 2-line grey description.

**Panel variants per model and tab**
- **Kling 3.0 General** ([video-kling3-1440](screens/video-kling3-1440.png)): Start frame + End frame tiles side by side (~144×134, image icon, "Optional" badge); prompt card with a "Multi-shot" header (info icon, 36×24 switch, off `rgb(94,99,110)`), textarea, and chips Enhance on / audio On / @ Elements (10px variant). Compact controls: Model row 48px r6 `#1C1E20`; three 95×40 r6 chips with icons (5s, 16:9, 4K). Duration chip opens **above** ("Choose duration", single slider, no ticks; [video-kling3-duration-chip-1440](screens/video-kling3-duration-chip-1440.png)); resolution chip 720p / 1080p / 4K ([video-kling3-resolution-chip-1440](screens/video-kling3-resolution-chip-1440.png)).
- **Kling 3.0 named preset** ([video-kling3-selected-1440](screens/video-kling3-selected-1440.png)): prompt box gone; single "Upload media" tile with helper "Add media to continue"; aspect as three 95×78 r16 `#1C1E20` tiles with shape icons (9:16, 1:1, 16:9; selected = lime border); Model row; Generate with old and new cost.
- **Veo 3.1** ([video-veo31-1440](screens/video-veo31-1440.png)): segmented Frames | Ingredients (34px, r10, active `#2A2D32`); Start/End frames; prompt with only Enhance; separate "Multi-shot mode" row with switch; auto-width chips 720p, 16:9, 8s.
- **Extend Video sub-tab** ([video-extend-subtab-1440](screens/video-extend-subtab-1440.png)): banner subtitle changes; inputs "Add video to extend / up to 30s" and "Add elements or references / up to 50 image or audio"; Direction, Prompt, Model, Duration, Quality, Bitrate; **no Aspect**.
- **Edit Video tab** ([video-tab-edit-1440](screens/video-tab-edit-1440.png)): "EDITING TOOLS" banner (lime SG 20) + subtitle; 8 tool rows 302×58 r10 (icon, title 16 white, subtitle 13 grey, chevron; four with lime NEW). Choosing "Edit Video" ([video-edit-tool-edit-1440](screens/video-edit-tool-edit-1440.png)): banner with Change chip, segmented Prompt | Draw (600 12), "Add a video to edit / up to 30s" + "Add elements or references", prompt, Model (Seedance 2.5 Edit), Quality, Bitrate; Generate shows **no cost** until a video is added but does not look disabled.
- **Motion Control tab** ([video-tab-motion-1440](screens/video-tab-motion-1440.png), [-advanced](screens/video-tab-motion-advanced-1440.png)): banner with a "How it works" chip; two tall upload tiles ("Add motion to copy" video 3–30s; "Add your character" image); Model, Quality 720p; "Scene control mode" card (switch on = `#00C314`, segmented Video | Image active `rgb(46,48,49)`, 2-line helper); collapsible "Advanced settings" (700 14 + chevron) expanding to Prompt and Orientation (Video | Image); **Generate is 56px tall here**.

**Right canvas**
- Container r20, 1px white/10, 16px side padding; header 8 top / 12 bottom.
- **History | How it works** glass segmented control 192×32; tabs 77×32 and 110×32, r8, Inter 500 12/16, folder/book icons; active white on a dark pill with 1px border, inactive white/50. Which tab is preselected varied between loads.
- **How it works** (default empty): section padding 96 top/bottom, 32 sides. H1 SG 700 40/48 uppercase ls −4% `#F7F7F8` (5 words), sub Inter 14/20 `#898A8B`. 3 columns of 301px (~40px gutters) at x393 / 734 / 1074, each a 301×228 media area (upload collage with a paste hint; preset carousel with a lime-bordered centre card; result video in a white frame), H2 SG 700 20/28 uppercase (2 words), 14/20 grey body.
- **Academy strip** pinned to the canvas bottom: full-width link, 66px, white/2, subtle top border; three rotated thumbnails (r12, ~−11°) under a black/60 dim, title Inter 500 16 + 12px caption. Hover: dim fades out, cards fan out (76 → 106px tall), translate. Hidden on History.
- **History, signed out** ([video-history-signedout-1440](screens/video-history-signedout-1440.png)): Filter (80×36) and View (79×36) appear (r10, white/2, 16px `#898A8B`, icons); the body still shows How it works; no login prompt, no "no generations" message.
  - Filter popover ([video-history-filter-1440](screens/video-history-filter-1440.png)), ~220 wide, right-aligned: "Type": All models ›, Date range ›, Hide failed (switch); "Activity": Liked, Downloaded.
  - View popover ([video-history-view-1440](screens/video-history-view-1440.png)): "Layout": List ✓, Grid, Masonry; "Card size": expand icon + stepped slider.
- **Edit tab canvas**: showcase carousel (~700×394 media r16, SG 700 28/36 uppercase title, 16px grey 2-line centred description; 62px round prev/next; pill track of 32px thumbnails, active = 80×48 pill with white ring).
- **Motion canvas**: hero card (40px uppercase headline with one lime word in bracket corner marks, 16px sub, three fanned portraits); "library" heading over a 5-column grid of 191×345 portrait videos (~10px gap, 40px round mute toggle black/20); 32px round "?" help button bottom-right.

**Mobile (390)** ([video-390](screens/video-390.png), [video-scrolled-390](screens/video-scrolled-390.png), [video-history-signedout-390](screens/video-history-signedout-390.png), [video-mobile-generate-tap-390](screens/video-mobile-generate-tap-390.png)): **the whole form and mode tabs are `display:none` below md** (`hidden md:flex`): no prompt, no settings, no Generate. Canvas x16–374 r20 shows only History / How it works; the 3 steps squeeze into ~60px columns (one word per line); the academy strip is clipped behind the bottom nav; no page or canvas scroll (`scrollHeight` 844); on History, Filter/View overflow the right edge. Centre tab → `/generate` coming-soon. **Higgsfield has no mobile video UI.**

**Artifix notes (Video)**
- Seedance 2.5 controls map 1:1 to the schema: Duration 4–30 step 1 = `duration`; Aspect = `aspect_ratio` (text-to-video and reference-to-video only; hide for image-to-video, edit, extend); Quality = `resolution`; Bitrate = `bitrate_mode` high/standard; Audio = `generate_audio`.
- Default mismatch: the site defaults Quality to 1080p but the API default `resolution` is 720p. Pick one and always send `resolution` explicitly.
- Do not build controls without documented params: Extend "Direction", Edit "Draw", Higgsfield named presets. The picker offers only a GENERAL card per model unless we author our own prompt templates.
- Reference limits: the site says "up to 50 image or audio"; the docs say `image_urls` ≤30, `video_urls` ≤10, `audio_urls` ≤10 (Seedance 2.5 reference/edit/extend). Enforce the documented per-kind limits.
- Endpoint inference from attachments (template rule): no media → text-to-video; images/videos/audio → reference-to-video; Extend sub-tab → `video-extend`; Edit tool → `video-edit` (both require `video_url` + `prompt`).
- Kling 3.0: the 720p/1080p/4K chip most likely selects the endpoint tier (`kling-video/v3.0/std|pro|4k/…`), an inference to verify. Duration 3–15; `aspect_ratio` only on text-to-video; `sound` on/off; `multi_shots` + `multi_prompt` (≤6) back "Multi-shot".
- Several site models are absent from the docs (Veo 3.1 family, Gemini Omni Flash, Kling 4.0, Katana, Seedance 2.5 Draft, and others): build the picker only from documented families.
- Prefer the Model-row dropdown as the single picker; use the canvas picker only if we ship our own presets.
- History Filter and View (List/Grid/Masonry, card size) are new work; the template only has a density slider and a justified gallery. "Hide failed" is off by default.
- Mobile: design our own stacked layout (feed first, control panel as a bottom sheet or stacked section, sticky safe-area-aware Generate bar above the tab bar) without a second app shell.
- Do not copy the observed bugs: Filter/View overflowing at 390, academy strip clipped behind the tab bar, a wrong help-button `aria-label`, and a ~15px header shift from the Radix scroll-lock gutter.

---

### 4.4 Audio `/audio`

Screens: [audio-1440](screens/audio-1440.png), [audio-1440--full](screens/audio-1440--full.png), and the captures below.

**Purpose:** three tools in one panel: **Text to Speech** (script + voice), **Voice Change** (swap the voice in a clip), **Translate** (dub and lip-sync a clip). Renders without the promo bar.

**Layout (1440)**
- Page grid `grid-cols-[max-content_minmax(0,1fr)]` in a 16px gutter, starting at y=56.
- **Left panel** `[16,56,394,≤844]`: `#1C1E21`, **r24**, 1px white/5, `flex-col overflow-hidden`; height hugs content (TTS 828, Translate 419) up to the viewport.
  - Tab row: `mx-12 px-8 pt-12`, gap 20, bottom border `rgba(217,217,217,.04)`; tabs 36px, 500 14/20, 2px bottom border (active white + white underline, inactive white/60).
  - Scroll body `px-12 pt-12`, hidden scrollbar, 12px gap between cards.
  - **Sticky footer** `sticky bottom-0 pt-56 pb-16`, gradient transparent → `#1C1E21` so content fades under the CTA.
- **Canvas** `[434,56,990,…]`, 24px from the panel.
  - Header 40px: segmented control `[434,56,215,40]` (r12, `#131517`, border white/5, padding 2) with History / How it works (32px, r8, 600 12/18; active white on white/8, inactive `#898A8B` → white on hover).
  - Right: Filters `[1345,60,79,32]` (r10, `#131517`, border white/5, 500 12 secondary, icon). Voice Change and Translate add a card-size slider pill (104×32, white/5, r10, opacity .8, 80px track, 12px white thumb).
  - Body `[434,114,990,708]`: r12, `#131517`, border white/5; padding `px-32 pt-42 pb-32` (`px-16 pt-28` when the container is <640px).
  - Help "?" 32px circle (bg rgb(19,20,22), glyph `#828282`) at `[1375,773]`.

**Panel controls by tab**

| Tab | Controls, top to bottom | Screen |
|---|---|---|
| Text to Speech | ① **Upload media** slot `[29,118,368,160]` (r16, white/5, border white/5 dashed look, `pt-24 pb-20 px-16`; three overlapping 40px icon circles `#23262A` with layered shadow; title 500 16/24; sub 500 14/20 secondary; "Optional" badge 11px pill white/5; hover border brightens; opens the voice library). ② **Script** card 368×160 (r12, white/5, border white/5 → focus-within white/10, padding 12; label 14 secondary + ⓘ; contenteditable 12/18; 2-line placeholder incl. "Type @ to reference attachments"). ③ **Model** row 368×56 (r12, white/5, hover white/8; label 500 12/18 `#828282`; value 500 14/20 + lime equaliser glyph; ›). ④ **Batch size** row 368×48 (14 semibold + `− 1/4 +`, 24px buttons r6). ⑤ **Voice details** 368×122 (Optional; 12/18 textarea; `0/500` counter). ⑥ **Advanced settings** disclosure 368×32 (sliders icon, 600 14; › closed, ⌄ open). ⑦ Generate. | [audio-1440](screens/audio-1440.png) |
| Voice Change | ① Pick a voice (160px, **Required**, waveform icon) → voice library. ② Add your clip (160px, Required, two icon circles: library and upload) → library or file. Generate. | [audio-voice-change-1440](screens/audio-voice-change-1440.png) |
| Translate | ① Add your clip (Required). ② Language row 368×56 (label, flag + "English", chevron; hover border white/10) → language popover. Generate. | [audio-translate-1440](screens/audio-translate-1440.png), [audio-translate-language-1440](screens/audio-translate-language-1440.png) |

**Generate (audio)** `[29,811,368,56]`: r12, `px-20 pt-16 pb-20`, `linear-gradient(180deg, rgba(255,255,20,0), #FFFF14) + #D1FE17`, shadow `0 32px 24px black/15, 0 6px 4px black/25` + inset `0 -3px 0 #829B19`; Inter 600 18/24, ls −0.4px, rgb(27,27,27). Hover `brightness(1.05)`, active `.95`, **disabled `brightness(.6)` + `pointer-events: none`** (the default until required inputs are filled; visible in every capture). **No cost while disabled**; the tutorial mock shows "Generate ✦ 5" when enabled.

**Advanced settings** ([audio-advanced-settings-1440](screens/audio-advanced-settings-1440.png), [-scrolled](screens/audio-advanced-settings-scrolled-1440.png)): inline sub-card "<model> controls" (12 secondary) with an outline Reset chip (70×24, r6, ↺). Model-specific: Expression intensity (segmented tick slider, value 5); Mood (red → orange → grey gradient slider with ticks, Angry / Neutral / Happy, ⓘ); three 112×54 r12 tiles Speed 1.0x / Pitch 0 / Volume 100% (each opens a slider popover; [audio-advanced-speed-popover-1440](screens/audio-advanced-speed-popover-1440.png)); Output format row → menu mp3 ✓ / wav / opus with descriptions ([audio-advanced-output-format-1440](screens/audio-advanced-output-format-1440.png)); Sample Rate row (24 kHz); Save settings switch (off). The panel scrolls; the footer stays pinned.

**Model picker** ([audio-model-picker-1440](screens/audio-model-picker-1440.png)): shared picker, opens right of the Model row at `[405,427,368,461]`; 7 featured rows with one-line 10px descriptions.

**Voice library / media picker** ([audio-upload-click-1440](screens/audio-upload-click-1440.png), [audio-voice-library-filter-1440](screens/audio-voice-library-filter-1440.png), [audio-voice-library-uploads-1440](screens/audio-voice-library-uploads-1440.png))
- Fixed floating panel `[434,56,657,550]` that **covers the canvas, not the panel**. Outer r20, padding 4, `backdrop-blur-lg`, shadow `0 12px 8px black/20` + inset separator. Inner r16, `#131517`, border white/5, body height `var(--audio-voice-panel-height, 33.75rem)`.
- Header pill tabs Voices / Uploads / Image generations / Audio generations (h32, full radius, px12, 600 12/16; active white pill with `rgb(11,11,11)` text); 32px circular ×.
- Voices: label + Filter chip (menu: Gender Female/Male; Age Young/Middle aged/Old); **3-column grid** of 198×108 tiles (~10px gap). Tile 1 "Create custom voice" (dashed white/10, `#131517`, 40px icon circle, 500 14). Voice tiles: r12, border white/5, padding 4; top block `#23262A` r8 padding 8 with a 42px gradient-orb avatar, name 500 14, gender 12 secondary; bottom 40px row with ▶ and waveform; click selects. ~20 presets.
- Uploads (signed out): dashed "Upload" tile + "Nothing uploaded yet".

**Language picker** (Translate): popover right of the row ~`[405,291,368,334]`; 44px search; 36px flag + name rows with ✓; 18 languages.

**Canvas states**

| State | Look |
|---|---|
| How it works (TTS) | centred H2 SG 700 40/48 uppercase ls −1.6px (~4 words); sub 500 18/28 secondary; two step cards `[467,279,452,446]` (r24, `#18191C`, separator border, `px-16 pb-16 pt-20`, gap 24): title 500 24/28 ls −0.4px, description 500 16/24 `#828282`, 418×300 r12 looping muted demo |
| How it works (Voice Change / Translate) | one centred hero media card ~518×338 (r20, lime-tinted gradient), 2-line uppercase H2 (~6 words), sub-line; Translate shows a before/after pair with a lime ⟳ disc |
| History, signed out ([audio-history-1440](screens/audio-history-1440.png)) | segment becomes active, canvas still shows How it works; no empty-history message |
| Filters menu ([audio-filters-1440](screens/audio-filters-1440.png)) | ~250 wide, anchored right: "Date": Date range ›; "Activity": All ✓, Liked, Downloaded |
| Required / Optional | 11px white/5 corner pills on slots |

**Mobile (390)** ([audio-390](screens/audio-390.png), [audio-voice-change-390](screens/audio-voice-change-390.png), [audio-translate-390](screens/audio-translate-390.png), [audio-model-picker-390](screens/audio-model-picker-390.png), [audio-voice-library-390](screens/audio-voice-library-390.png), [audio-create-menu-390](screens/audio-create-menu-390.png), [audio-sheet-closed-390](screens/audio-sheet-closed-390.png))
- `/audio` at 390 lands on `/mobile/audio`: a **full-screen composer sheet** with no canvas, no nav and no tab bar. Audio and the Effects generator (§4.5.4) are the only generators with a working mobile UI.
- Sheet header 48px: lime logo tile + "CREATE AUDIO ⌄" `[12,12,158,24]` (opens the tool switcher, §3.4) and a 32px × (white/10, r8, aria "Close Create Audio") that calls history back (with no history it went to `about:blank`, hence the blank capture).
- Tabs: three equal 114×38 columns. Cards full width (358) with 16px gutters. Script placeholder grows to 600 18/28.
- **Batch moves to the footer**: stepper box `[16,738,100,56]` (`− 1 +`, 32px buttons, white/5, r12) beside Generate `[124,738,250,56]`.
- Voice Change **reverses slot order** (clip first, then voice).
- Model picker drops down from the top as a 358px popover.
- Voice library becomes a **bottom sheet**: `fixed inset-x-0 bottom-0 h-[85svh]`, top radius 36, `#131517`, drag handle, ×; title SG 700 24/32 uppercase + 12px sub + Filter chip; 1-column full-width voice cards; sticky footer (border-top, top radius 16, `pb-28`) with "＋ Add your voice" 366×48 (r12, rgb(46,48,49), 600 16).

**Artifix notes (Audio)**
- **No REST backing.** The docs pages, `openapi.json` and all 84 schema workflows contain no TTS, voice-change, translate/dub or music endpoint, and the template catalog has no audio model. Decision needed: drop Audio from v1, or ship the UI behind a flag with a "coming soon" state. Never invent an endpoint.
- If kept as a pattern, the mobile composer sheet (header, tabs, full-width cards, stepper + Generate footer, bottom-sheet library) is the model for our mobile Image/Video composers. Do not rely on `history.back()` for close.

---

### 4.5 Effects: gallery, detail, example, generator

Page bg is `#000` on the gallery and detail pages and `#0F1113` on the generator at 1440; at 390 the generator body is `#000` and the detail body `#131416`. All Effects pages use the compact 36px header on desktop and no promo bar (§3.1).

#### 4.5.1 Gallery `/effects`

Screens: [effects-gallery-1440](screens/effects-gallery-1440.png), [effects-gallery-1440--full](screens/effects-gallery-1440--full.png), [effects-gallery-hover-1440](screens/effects-gallery-hover-1440.png), [effects-gallery-390](screens/effects-gallery-390.png), [effects-gallery-390--full](screens/effects-gallery-390--full.png).

- **Purpose:** browse every effect preset and jump into the generator.
- **Hero (1440), centred:** pill row at y≈105 (soft-lime uppercase "try free" pill with sparkle; a 178×38 full-radius white/5 integration link pill, 14/16 500, chevron); H1 (2 words) SG 700 96/100 uppercase ls −3.84px lime, box 670×100 at y158.
- **Effect-name chips:** wrapped and centred in 5 rows (y290–482); 32px, r10, Inter 14/20 500 uppercase white, bg white/1 + hairline border, gap 8×8; some carry a tiny lime lowercase "new" superscript. **They are links to `/effects/examples/<slug>`, not category filters**; some names repeat (variants).
- **Grid:** masonry, **5 columns × 274px**, gutter 8 both axes, 19px side padding, first tile at y542. Tiles keep the effect's aspect (9:16 → 487px, 3:4 → 366, 4:3 → 206, 1:1 → 274, 16:9 → 151–154, 1:2 → 548, 3:2 → 184). Tile = `figure` r8 whose fill is the loading skeleton (renders `#181818` on the black page, i.e. about white/9; pixel-sampled from the full capture). Resized poster (w384 top rows, w1920 lower) + looping muted autoplay mp4; only tiles near the viewport mount `<video>` (~11 at first).
- No sort, no categories, no pagination: the whole catalog (~49 effects) is in the DOM; media lazy-loads. Ends with the **legal bar only** (no lime footer panel).
- **Hover:** dark scrim; centred title SG 700 uppercase ~22–30px (container units); soft-lime CTA "Try for free" 132×40 r10 14/16 600 sparkle, backdrop-blur, `opacity .2s cubic-bezier(0,0,.2,1)`; non-free effects show "Generate". CTA → `/effects/use/<slug>`.
- **390:** mobile top bar (logo + wordmark, Instagram, Pricing, Sign up) but **no bottom tab bar**; hero left-aligned at x16 (H1 24/28, a 2-line intro paragraph hidden at 1440, full-width 358×40 r10 integration button); chips become **one horizontal scroll row** (y278); grid 2 columns × 175, gap 8, 16px gutters; **titles always visible** bottom-left (white SG ~14 bold); unloaded tiles are black with their title.

#### 4.5.2 Effect detail `/effects/examples/<slug>`

Screens: [effects-detail-1440](screens/effects-detail-1440.png), [effects-detail-1440--full](screens/effects-detail-1440--full.png), [effects-detail-390](screens/effects-detail-390.png), [effects-detail-390--full](screens/effects-detail-390--full.png).

- Back button 81×32 r8 white/5 14/16 500 chevron-left at (32,104).
- H1 SG 700 72/72 uppercase ls −2.88px white at x32; description ~3 lines, max width ≈625, 16px.
- CTA row (gap 16): primary "Try for free" 140×48 r12 lime 16/20 600 sparkle → `/effects/use/<slug>`; secondary integration button 187×48 r12 white/5.
- **Example grid** (community generations made with this effect): 5 columns × 271, gap 12, from y436; looping videos; hover = scrim + effect title + soft-lime "Recreate for free" 170×40 → `/effects/use/<slug>?recreateJobId=<uuid>`; click opens the example modal. ~10 examples, no pagination. **No related-effects rail.**
- **390:** Back 73×32; H1 24/28 with an inline lime italic "free gen" badge; description hidden; CTAs side by side 134×40 lime + 160×40 dark (r10); 2 columns × 173, gap 12; bottom tab bar visible.

#### 4.5.3 Example modal `/effects/examples/<slug>/<uuid>`

Screens: [effects-example-item-1440](screens/effects-example-item-1440.png), [effects-example-item-1440--full](screens/effects-example-item-1440--full.png), [effects-example-item-390](screens/effects-example-item-390.png).

- Radix dialog `fixed inset-0 z-1000` over the detail page; grid `md:[minmax(0,1fr)_22.875rem]` (366px aside); mobile `grid-rows-[minmax(12rem,38dvh)_1fr]`.
- Stage: video `object-contain` in 1051×900.
- Aside 350×884, r20, `#1C1E21`, padding 8/12/12: header "Showcase" 18/28 600 + 32px circular close (white/5; lime focus ring visible); effect card 324×172 r12 (looping preset, gradient scrim, centred lime SG 20/24 uppercase name, button "Show effect result"); INPUT MEDIA block (r12 white/5; 12/16 600 uppercase `#828282` label + icon; horizontal scroller of 66×66 r6 thumbnails); footer group (r12, border white/5): integration row (46px) above **Recreate** 322×56 lime 18/24 600 with repeat icon. **No prompt is shown** for effect examples.
- **390:** full-screen sheet: 36px circular top buttons (back, unmute, more; white/10); centred media with a 5-dot pager over a window of 10 examples (swipe); "Input Media" caption + 56px thumb; bottom row Recreate 151×40 lime pill, integration 151×40 white pill, 40px share circle.

#### 4.5.4 Effect generator `/effects/use[/<slug>]`

Screens: [effects-1440](screens/effects-1440.png), [effects-1440--full](screens/effects-1440--full.png), [effects-use-picker-1440](screens/effects-use-picker-1440.png), [effects-use-picker-hover-1440](screens/effects-use-picker-hover-1440.png), [effects-use-history-1440](screens/effects-use-history-1440.png), [effects-use-resolution-1440](screens/effects-use-resolution-1440.png), [effects-use-prompt-aspect-1440](screens/effects-use-prompt-aspect-1440.png), [effects-390](screens/effects-390.png), [effects-390--full](screens/effects-390--full.png), [effects-use-picker-390](screens/effects-use-picker-390.png).

- Body `#0F1113`, main padding 4/12/12, grid `[350px | 1fr]` gap 12; global nav on desktop.
- **Left aside** 350×840, r20, white/5 + inset ring, padding 8/8/12, column gap 12; three zones: effect header card, scrollable inputs (hidden scrollbar), pinned footer.
- **Effect header card** 334×188 (16:9) r12, looping preset; centred H1 lime SG 24/28 700 uppercase ls −1.2px; "Change" 100×32 r8 white/5 + white/10 border + inset top highlight, pencil, 14/500. The whole card is an "Open <effect> settings" button.
- **Input slots** (per effect; e.g. one effect has Character required + Location and Products optional, another a single Image): dashed tiles r16 white/5, 161×160 (2-up) or 334×160 (full); centred 40px circular icon with border `rgba(197,197,197,.3)`; title 14/20 500; helper 12/16 500 `#828282` (PNG/JPG); "Optional" badge 10px 500 `#828282` on white/5 r12 at top-right inset 8.
- **Prompt toggle row:** label 14/500 `#828282` + 28×16 switch (off `#5C626A`, on lime); on expands a 310×104 textarea (Inter 14/20, grey example placeholder).
- **Settings pills:** 2-up 163×56 r12 white/5, border white/5 (white/10 hover); caption 12/16 500 `#828282`, value 14/20 500, chevron. **Resolution** popover titled "Quality": 480p, 720p ✓, 1080p. **Aspect** popover: Auto, 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 with ratio glyphs (selected white/5 + ✓). Popovers open right of the panel (r12, `#1C1E21`-ish, grey section label).
- **Footer:** "Use free gens" row with a lime count badge (sparkle + number, lime/24, r6) and a lime switch (on); grouped card (r12, white/5 border and fill) with an integration row (46px) and **Generate** 332×56 r12 lime 18/24 600 `#1A1A1A` sparkle, 3D shadow, plus an inline dark-glass pill (SG 12 700 uppercase lime, r32) showing free generations left. Not clicked.
- **Canvas:** r16, `#131416`, 1px white/10; 52px header with segmented tabs (32px, 12/16 500; active white on white/5, inactive white/50); content padding 8/12. Signed out (How it works and History alike): a 3-step explainer on a dot-grid backdrop (looping demo in a 483×604 r16 frame, H2 SG 24/30 700, 16px grey caption) with 32px prev/next circles and 3 thumbnail pills (active 80×40, 1px white border).
- **"Change" → effect picker** (a canvas tab, not a modal): tabs Effects | History; right side search 200×32 r10 white/10 ("Search") + 24px close circle; **4-column virtualized masonry** of 253px, gap 8; cards r16 white/5, name bottom-left SG ~14 700 uppercase, looping media; **selected = 2px lime border + lime check badge top-left**; clicking selects and routes to `/effects/use/<slug>`, re-rendering the inputs; no hover overlay found.
- **390:** no global header; top bar "EFFECTS ⌄" switcher + 32px ×. Form stacks full width (effect card 366×152, inputs 177×152 2-up, settings 179×54, integration row and Generate 364×56 at the bottom); canvas hidden. "Change" opens a **full-screen picker** (36px r12 back, centred "EFFECTS" title, full-width search, 2 columns × 183 gap 8 with 12px gutters, r16; selected = lime border + check).

**Artifix notes (Effects)**
- **No effects endpoint exists** in the docs. Artifix effects are our own MongoDB records: slug, title, poster + loop video in R2, aspect, input-slot definitions, a backing documented endpoint id, a prompt template, default settings, a free-eligible flag. Generate calls only the documented model endpoint with schema-valid params; never send a Higgsfield slug or `recreateJobId`.
- The only documented preset catalogs are `GET /models/higgsfield/genjutsu/restyle/v1.0/presets` and `GET /marketing-studio/image/presets`; they may back a "Styles" row but are not Higgsfield's effects list.
- Slots map to the backing model's media roles (`image_urls`, start image, etc.). Resolution and Aspect popovers come from that model's schema enums, never the hard-coded lists above.
- Drop the integration buttons and "Use free gens"; show our credit cost on Generate (and a free-credit count only if we offer a trial). One hover CTA label (e.g. "Use effect").
- Real category chips would be our own addition; label it as such. Recreate deep-links with `?recreate=<ourGenerationId>` and prefills from our stored job record.

---

### 4.6 Community: shell, feed, lightbox

Page bg `#000`.

#### 4.6.1 Shell and Discovery `/community`

Screens: [community-1440](screens/community-1440.png), [community-1440--full](screens/community-1440--full.png), [community-390](screens/community-390.png), [community-390--full](screens/community-390--full.png), [community-discovery-projects-1440](screens/community-discovery-projects-1440.png).

- **Sub-nav** (all community tabs): 52px bar (y36–88) under the global header; left wordmark image (106×17 at x32); centred tabs Discovery, Projects, Shots (`/community/generations`), Creators, Contests, Blogs, Originals, Inter 14/500, active white + 2px white underline, inactive white/30; hairline bottom border.
- **The page scrolls inside `.community-explore-page`** (`overflow-y:auto`, hidden scrollbar, `#000`); the document height equals the viewport, so header and sub-nav stay fixed. At 390 the global header is gone and the tabs become a 44px horizontal scroll strip.
- **Discovery** (editorial hub, mostly marketing): hero carousel of featured projects (centre 16:9 frame 1020×574 inside a decorative brand frame, dimmed 738×415 peeks; overlay H1 Inter 32/36 700 ls −1.2px, 2-line description, white "Watch & Explore" r10 14/16 600 with play icon, "Created by" avatar + handle; pill switchers below with 20px avatar + title, active white/10, full radius; at 390 one full-width card, "Watch", dots pager).
- Sections share a heading style: 52px icon, H2 SG 24/28 700 uppercase, grey subtitle, "See all" 88×32 white/10 r8 chevron. Featured creators (189px circular avatars with rating badges); Grants (1376×560 video banner); Contests (carousel, 32px prev/next); **Open projects** (pill tabs "Popular" + 2 collections, active white/15, inactive `#828282`; 4-column grid of 16:9 cards 329×186, gap 20/21, r10; hover shows title top-left, creator and likes pills, light border; a blue ribbon marks shortlisted entries; soft-lime "Explore all projects" 215×48 r12); Shots by creators (preview + soft-lime "Explore all shots"); partner, creator-hub and Discord promo cards.

#### 4.6.2 Shots feed `/community/generations`

Screens: [community-shots-1440](screens/community-shots-1440.png), [community-shots-1440--full](screens/community-shots-1440--full.png), [community-shots-hover-1440](screens/community-shots-hover-1440.png), [community-shots-filter-1440](screens/community-shots-filter-1440.png), [community-shots-models-1440](screens/community-shots-models-1440.png), [community-shots-scroll-1440](screens/community-shots-scroll-1440.png), [community-shots-390](screens/community-shots-390.png), [community-shots-filter-390](screens/community-shots-filter-390.png).

- Hero: 60px icon; H1 SG 44/52.8 500 uppercase ls −1.76px, 2 lines of gradient-clipped text (line 2 dimmer); header padding 48 top and bottom.
- Toolbar (right-aligned, y366): filter trigger "All shots ⌄" 101×32 r8 white/10 14/500; search 192×32 r12 white/10 (14px placeholder white/50, 2px white focus ring). **Once scrolled past the hero the toolbar docks into the right end of the sticky sub-nav.**
- **Grid:** JS-positioned column masonry (absolute cells; not CSS columns, not justified rows): **5 columns × 262.4px**, gaps 16, side padding 32 (1376 wide). Tiles keep the source aspect (9:16 → 466, 3:4 → 350, 1:1 → 262, 16:9 → 148, ~2.2:1 → 121). Card r10, `#1C1E21` placeholder; videos = poster + muted looping autoplay mp4.
- **Filter menu** (r~12): grey label; All shots ✓ / Images / Videos / My Favorites; divider; Models "All ›" opens a **submenu to the left** with an autofocused search (lime ring), "All models ✓" and a long scrollable list with provider glyphs. **No sort control.**
- **Card at rest:** only a 24px author avatar bottom-left (8px inset).
- **Hover (md+):** image `scale(1.02)` (300ms ease-out-quint) + 2px light inner border; Download 28px circle top-right (black/30); creator pill expands bottom-left (avatar + handle 12px, black/30, full radius, max width `calc(100% − 6rem)`, links to `/@handle`); Like pill bottom-right (heart + count 12/16 500, 28px, black/30, like-burst animation). Like not clicked.
- **Infinite scroll:** 20 cards at load, 43 after two long scrolls (~20–23 per page); no load-more button, no spinner captured.
- Clicking a card opens the lightbox and **rewrites the URL to `?shot=<uuid>`**; deep links open it directly.
- **390:** hero hidden; full-width search (h40 r12) + 40px Filters icon button; **2 columns × 177, gap 4 both axes**, 16px gutters; no overlays (`hidden md:block`); the Filters popover merges Type and Models into one scrolling menu.

#### 4.6.3 Shot lightbox `?shot=<uuid>` (public generation detail, Shots variant; the Explore variant is §4.6.5)

Screens: [community-shot-detail-1440](screens/community-shot-detail-1440.png), [community-shot-comments-1440](screens/community-shot-comments-1440.png), [community-shot-download-1440](screens/community-shot-download-1440.png), [community-shot-share-1440](screens/community-shot-share-1440.png), [community-shot-more-1440](screens/community-shot-more-1440.png), [community-shot-recreate-1440](screens/community-shot-recreate-1440.png), [community-shot-detail-390](screens/community-shot-detail-390.png), [community-shot-detail-390--full](screens/community-shot-detail-390--full.png).

- Layers: overlay black/80; backdrop = the same media `blur-3xl`, scale 1.25, opacity .5 over `#131416`; grid `[1fr | 23rem]`. Clicking the backdrop closes.
- **Stage:** media `object-contain`, centred (e.g. 446×792 for 9:16). Custom video bar: lime progress (12px hit area, grey buffered track), play/pause, "1×" speed, mute with a 56px volume slider on hover, time "0:06 / 0:15" (14/20 500 tabular, format toggle), fullscreen (40px).
- **Right panel:** glass card 352×884, r20, `rgba(35,38,42,.75)` + blur, subtle border, padding 8.
  - Header: 40px avatar (opens profile), handle 14/500, grey "Author" caption 12, 32px circular close.
  - Segmented tabs (full width, 32px, 12/16 500, icons): **Info** | **Comments**.
  - Info: PROMPT block (uppercase grey label + icon, small "Copy" button); input-media thumbnails (~66px); prompt text 14/20 with `@Video 1` / `@Image 1` mentions as lime-tinted chips; long text fades under "See all ⌄"; collapsible DETAILS (Model, Quality, Bitrate, Size, Created; labels `#828282`, values right-aligned white).
  - Footer (6-column grid, gap 8): **Recreate** full width 318×40 lime with repeat icon (→ `/ai/video?recreateJobSetId=<id>&model=<model>`, the studio with the model preselected; inputs not prefilled signed out); **Download** 155×40 tertiary dropdown ("Result only" / "Split view"); **Like** 46×40; **Share** dropdown (copy link; X, WhatsApp, Pinterest, LinkedIn); **⋯ More** (Move to, Create element, Assign to element, Translate, Change voice, Change Color Palette, Relight, Copy video URL). **No Report item.**
  - Comments: rows with 32px avatar, handle 14/600, grey relative time, text, heart, "Reply"; composer pinned at the bottom ("Write a comment…", emoji button, lime circular send).
- **390:** vertical full-bleed viewer, `scroll-snap-type: y mandatory` over every loaded shot (~51); tap pauses; back chevron 40px; lime "Upgrade" pill 92×28 top-right; right action rail (avatar with white "+" follow badge, heart + count, comments + count, share, ⋯); bottom-left "Generation" label; full-width lime Recreate 306×48 (16/20 600); thin progress bar along the bottom.

#### 4.6.4 Community project page `/@user/projects/<slug>`

[community-project-detail-1440](screens/community-project-detail-1440.png): video-platform layout: breadcrumb; 16:9 player with custom controls (incl. quality); title 24/700, views · age, author row; actions "View full project" (lime), likes, comments, Share, ⋯; stats strip (tool, generations, credits, size, model-share stack bar); folders and assets browser; right rail of related projects (213×120 thumbs with title, author, views, age). Out of scope for MVP.

#### 4.6.5 Publication detail `/publications/<uuid>` (from Explore feeds)

[home-feed-tile-open-1440](screens/home-feed-tile-open-1440.png) (captured in review): the second generation-detail variant, reached by clicking an Explore per-model feed tile (§4.1.6). It is a **real route** (title "Discover @<user>'s Post …"), rendered as `role=dialog aria-modal`, `fixed inset-0 z-100`, black/80, `view-transition-name: job-preview-modal`.
- Same shell as the shot lightbox: grid `md:grid-cols-[1fr_23rem]`; backdrop = the thumbnail `scale-125 opacity-50 blur-3xl` over `qc-background-primary`.
- **Stage:** media box sized by aspect (`max-width: calc((100vh − 9rem) × aspect)` at lg; `h-[65vh]` on mobile). Video uses the **native browser controls**, not the custom lime bar of the Shots lightbox.
- **Loading state (observed):** while the mp4 buffers the media box is a flat dark grey with a centred white spinner ring and the native control bar at 0:00.
- **Panel** 352 wide, glass, r20: header (40px avatar "Open <user> profile" + handle 500 14/20 + "Author" caption, 32px round close white/5); PROMPT block with a 68×24 r6 "Copy" button, prompt text fading into a full-width "See all ⌄" (500 14/20 `#828282`); collapsible DETAILS (Model, Quality, Bitrate, Size, Created). **No Info/Comments tabs, no input-media thumbnails** in this capture.
- **Footer**, 2 rows, gap 8, all 40 tall r10 Inter 500 14/16: lime **Recreate** 163×40 (`#1A1A1A`) + **Upscale** 163×40 (white/5); **Download** 163×40 + **Share** 78×40 + **Like** 78×40 (white/5, icon only). No ⋯ More, no Report.

Artifix: this route-backed pattern is what `/g/[id]` copies (a real page that can also open as an intercepted modal). Drop **Upscale**: the docs have no upscale endpoint ([model-catalog.md](model-catalog.md) unverified item U24, marked Out).

**Artifix notes (Community)**
- No community or feed API exists in the docs. Our community is a MongoDB collection of generations the owner explicitly publishes ("Publish to community"); `nsfw`, `failed` and `canceled` items can never be published. Likes, favorites and comments are our own collections.
- MVP = the Shots feed only (+ profile links). Discovery, Projects, Creators, Contests, Blogs and Originals are out of scope; reuse none of their brand art.
- Public masonry is a separate component from the template's `UserGenerations` (justified rows, which stays for the user's own history). Page size 24 with cursor pagination.
- Filter: Type (All / Images / Videos / My Favorites) + Models submenu from our catalog. A sort control (Trending / New) would be our own addition.
- Lightbox MVP actions: Recreate (prefill from our job: model, settings, prompt, inputs), Download (Result only), Like, Share, Copy prompt, plus a **Report** item we need for UGC moderation. Drop Split view and the More-menu tools (no mapping to documented models).
- Use window scroll with `position: sticky` headers instead of an inner scroll container (keeps scroll restoration and back/forward); reproduce the toolbar docking with an IntersectionObserver.

---

### 4.7 Pricing `/pricing`

Screens (1440): [pricing-1440](screens/pricing-1440.png), [pricing-1440--full](screens/pricing-1440--full.png) (annual default), [pricing-monthly-1440](screens/pricing-monthly-1440.png), [pricing-monthly-cards-1440](screens/pricing-monthly-cards-1440.png), [pricing-credit-slider-1440](screens/pricing-credit-slider-1440.png), [pricing-business-1440](screens/pricing-business-1440.png), [pricing-plan-finder-1440](screens/pricing-plan-finder-1440.png), [pricing-compare-expanded-1440](screens/pricing-compare-expanded-1440.png), [pricing-compare-scrolled-1440](screens/pricing-compare-scrolled-1440.png), [pricing-faq-open-1440](screens/pricing-faq-open-1440.png), [pricing-credit-packs-1440](screens/pricing-credit-packs-1440.png), [pricing-learnmore-1440](screens/pricing-learnmore-1440.png). (390): [pricing-390](screens/pricing-390.png), [pricing-390--full](screens/pricing-390--full.png), [pricing-showmore-390](screens/pricing-showmore-390.png), [pricing-compare-390](screens/pricing-compare-390.png), [pricing-close-390](screens/pricing-close-390.png).

**Purpose:** plan selection and upsell: individual and business plans, a plan-finder quiz, a feature comparison, an FAQ. All purchase CTAs need sign-in; none was clicked.

**Desktop layout**
- Sticky global header (no promo bar). Content gutters 16 (1408 wide).
- **Hero promo card** (whole card a button): `[16,84,1408,224]`, r24, dark maroon gradient with pink inner glow; small pink italic uppercase tag; 2-line H2 SG 700 36/40 uppercase ls −1.44px (line 1 pink, line 2 white); one muted 16px sub-line.
- **Plan toolbar** (y≈340, 42 tall): segmented **Individual plans | Business plans** (container r12; items 32 tall r8 12/500; active white on white/~8, inactive `#898A8B`; Business carries a blue italic uppercase badge with ∞). Right: outline "Not sure which plan?" 178×40 r10 12/500 (smooth-scrolls to the plan finder); billing toggle **Monthly [switch] Annual** 161×40 r8 1px border 14/500, Annual default (lime pill switch; active label bold white, inactive grey). In Monthly a pink "save %" sticker appears after "Annual" and the box widens to ~224.
- **Plan grid:** 4 equal cards × 340 (16 + 4×340 + 3×16 = 1440), r≈24 (visual), 1px border, padding 16, each with its own gradient (neutral dark / olive-lime / magenta / royal blue). Vertical rhythm:
  1. Name SG 700 24/28 uppercase ls −0.96px + inline badges (pink italic "NN% OFF", blue "◆ BEST VALUE").
  2. Tagline 13px muted (~4 words).
  3. **Credit box** (inset r12 white/5): "◎ N credits/mo." 15/600; 2 equivalence lines (the second dotted-underlined with a tooltip); then a fixed-amount note or a **credit-tier slider** (lime fill, round knob with ‹›, tier buttons with coin icons below; selected white, others white/50).
  4. Price row: struck-through old price (pink), new price ~28px bold, "per month, billed annually" 13px muted.
  5. CTA 314×48 r10 14/600 (bottom edge looks pressed, visual).
  6. Savings strip joined to the CTA ("Save $N compared to monthly", $N bold).
  7. FREE GENERATIONS: H3 SG 700 14/20 uppercase + gift icon + "Learn more" (12/500 white/50 → white on hover); 4 rows (feature, resolution chip, lime "N free gens" chip or grey "No free gens"); raised lime-glow inset card on the two middle plans.
  8. UNLIMITED & FREE GENS: ∞ (padlock on the entry plan); rows model → resolution chip → lime "7-day unlimited" or grey "No unlimited"; lime "+ N unlimited & free generation models ›" link row (greyed on the entry plan).
  9. Feature checklist: 12px rows with ✓ (white, dotted-underline tooltips) or × (greyed); trailing lime chips ("NEW", "NN% CHEAPER").
- Observed plan structure (reference only; never copy prices or plan copy):

| Card | Badges (annual) | Credits / tiers | Annual price, per month (old → new) | Monthly | CTA colour | Notes |
|---|---|---|---|---|---|---|
| Basic | none | 120 fixed | $9 ("no difference compared to monthly") | $9 | white bg, `#131517` text | parallel jobs 2 video + 2 image; no unlimited models |
| Pro | NN% OFF | 600 / 900 | $29 → $23 (600), $43 → $34 (900) | $29 | lime | 7-day unlimited models on annual only |
| Max | NN% OFF (higher at the top tier) + BEST VALUE | 1,800 / 3,600 / 5,400 | $79 → $59 (1,800), $237 → $165 (5,400) | $79 | pink | "lowest cost per credit" + "NN% CHEAPER" chip |
| For Teams | UP TO NN% OFF | 2–15 seats, pooled, from 1,000 credits/seat | "from $65 per seat/month" | n/a | blue gradient "Explore Plans" | promo tile + unlimited-models list + 9-item feature list |
- **Monthly state:** discount badges, struck prices and savings strips disappear; label "Billed monthly"; some plan perks (7-day unlimited, a free-gen line) disappear; BEST VALUE stays.
- **Slider state:** moving a tier live-updates credits, both equivalence lines, prices, savings and the % badge, with no reload.
- Footnotes (3 centred 13px muted lines, one underlined "Learn more") + 2 help links with ↗.
- **Promo band:** full-width r24 card with a blue radial glow; uppercase H2 Inter 700 36/40 gradient-clipped (5 words); muted sub; lime "Get business plans" 159×40 r10 (switches to the Business tab).
- **Business tab:** one large r≈24 panel with 3 centred cards ~341 wide: two seat-based plans with a **seat stepper** ("−  N seats  +", 319×48 r12, aria "Decrease/Increase team size"; minus disabled at the minimum), member-range line, a promo tile with a lime "Business verification required" chip, UNLIMITED MODELS, and grouped lists ("Admin & Control", "Security & Compliance"); and an Enterprise card under a white tab-ribbon (custom credits, "Let's talk" price slot, white "Contact sales", ghost "Learn more" r12 white/5, a volume-discount tile).
- **Plan finder** (H2 Inter 600 40/50 ls −1px): 2-column panel on a dark card; right column darker.
  - Steps 1–3 with circle numbers on a vertical connector, H3 16/24 600 + muted helper.
  - Step 1: multi-select chips 307×38 r8 white/5 (icon, label, square checkbox right; selected = lime text + lime check box).
  - Step 2: two 585-wide range sliders, each with a tick "histogram" above (active ticks lime), lime fill, white ‹› knob, caption ("~N videos · N credits"), a max chip, ⓘ.
  - Step 3: lime ghost "Add features" (r6) with a lime count bubble + removable chips (⊗).
  - Right: "We recommend <plan>" + lime "See why ⓘ" pill (lime/24); floating plan card ~320 wide (name + badge, tier slider, "Expected monthly usage N/N credits" lime progress bar, 3 checks, price, lime CTA 278×48, saving line); bottom row "Premium quality" switch + Monthly/Annual toggle.
- **Compare features:** H2 Inter 600 40/48 ls −1.2px + subtitle; table card r≈24.
  - **Sticky header row** under the nav: an "Annual" switch box (green `#00C314` switch 36×24) and per plan column (x = 293 / 664 / 1036): name Inter 700 24/32, "$N/month" + "Billed annually", "Get Plan" 192×40 r12 (`#2A2D32` dark, lime for the BEST VALUE column). Business tab columns note "Calculated for min. 2 seats".
  - Section H3 Inter 700 20/28 (Video, Image); rows = model name (dotted underline tooltip) + muted credit-cost sub-line; values "N videos"/"N images" (12px) or a thin ×; first row "Concurrent Jobs"; 3–4 rows then "⌄ View More".
  - Accordion rows 1356×68 r≈12 bordered (icon, Inter 20 bold title, chevron).
  - Collapsed by default with an outline "Compare Features" button (152×48 r12) below; expanded label "Close Features".
- **FAQ:** heading SG 700 36/44 centred; 8 items in a 640px column (x408–1048), each ~60 tall, r≈12, 1px white/8, slightly raised bg, gap 12; question Inter 600 ~18 white + chevron; open = chevron up + answer 16/24 `#898A8B` with inline lime links. Then "Are you ready? [Choose your plan]" (lime 139×40 r10) and the legal footer.
- **Credit packs:** no top-up section on `/pricing`. The only entry is an inline lime "credit packs" button inside an FAQ answer, which did nothing signed out.
- **Enterprise:** the Business-tab card and the nav "Enterprise" link (separate page, not in scope).

**Pricing at 390 (mobile UA): a different page, not a reflow**
- No site header; a **fixed** round close top-left (32×32, black/60, aria "Close pricing") that stays pinned and navigates to `/` ([pricing-close-390](screens/pricing-close-390.png)).
- Hero: background image, H1 Inter 600 24/28 ls −0.6px on 2 lines with the discount in lime, a rating line with a laurel graphic.
- Stacked cards 358 wide (16px gutters), r≈24, padding 21: a monthly entry plan (lime CTA 316×48 r8), the mid plan annual (pink gradient, lime "NN% OFF" badge, struck price → lime price, pink CTA, inset FREE GENERATIONS card), the mid plan monthly (dark, white CTA), and a one-time access special (blue card, lime CTA). Each checklist shows 3 lines then "⌄ Show more" (14/500 white/50) → "⌃ Show less". **No Monthly/Annual toggle, no top plan card, no Business tab.**
- "Compare plans" mini-table: 2 plan columns, each headed by a lime "Get" pill (44×26); 8 rows (—, numbers, lime ✓, "7 days").
- "See full comparison" pill (350×40) opens a **bottom sheet** ([pricing-compare-390](screens/pricing-compare-390.png)): Radix dialog, `fixed bottom-0`, `90dvh`, `rounded-t-[28px]`, surface-tertiary; 32px round close (white/8, blur) top-right; scroll body padding 12/64; SG 20 section H3s; one bordered card (r≈12) per feature with a credit-cost line and rows per plan, values right-aligned.
- Then a full-width lime CTA pill, a horizontally scrolling review carousel (~230px cards), and the FAQ with the **first item open by default** (items 356 wide, 44–64 tall).

**Artifix notes (Pricing)**
- One responsive page (cards stack <640px, toggle kept); reuse the 90dvh bottom sheet for the full comparison on mobile instead of a UA-sniffed page.
- Clone the structure with our own numbers: Individual/Business tabs; Monthly/Annual (annual default, save-% badge visible in Monthly); 3 cards + teams teaser; credit box with tier slider live-updating price/savings/badge; included-models sections; ✓/× checklist; plan finder; comparison with sticky header + accordions; FAQ. Stripe Price IDs keyed by (plan, credit tier, interval), plus per-seat quantity for business.
- Top-ups live in the signed-in billing area (Stripe one-time Checkout), linked from the FAQ; no public top-up grid without a product decision.
- The header discount sticker is driven by the active Stripe promotion and hidden when there is none.

---

### 4.8 Login / Sign-up

Screens: [home-login-modal-1440](screens/home-login-modal-1440.png), [auth-login-1440](screens/auth-login-1440.png), [auth-login-hover-1440](screens/auth-login-hover-1440.png), [auth-signup-1440](screens/auth-signup-1440.png), [image-promo-bar-click-1440](screens/image-promo-bar-click-1440.png), [auth-signup-390](screens/auth-signup-390.png), [home-signup-modal-390](screens/home-signup-modal-390.png), [auth-signin-page-1440](screens/auth-signin-page-1440.png), [auth-profile-tab-390](screens/auth-profile-tab-390.png), [auth-sso-1440](screens/auth-sso-1440.png).

**Modal** (Radix Dialog, `fixed inset-0 m-auto`, `z-3002`; opening locks page scroll and reserves a ~15px scrollbar gutter, so the header visibly shifts left: [image-promo-bar-click-1440](screens/image-promo-bar-click-1440.png))
- Login and sign-up variants differ **only** by the consent checkbox (diff of the two `.txt` captures); same title and sub-line, and there is no in-modal link to switch variants.
- Size: **xl 1120×776** (`w-280`, `h-[min(48.5rem,100dvh-4rem)]`, measured at `[153,62]`); **md 560×700**; **<md full screen** (`h-dvh`, no radius).
- bg page-primary `#131517` (a 40% page-primary mix on mobile), r24 (`rounded-3xl`), 1px `rgba(217,217,217,.04)`, `inset 0 0 32px black/20`. Backdrop dims the page heavily (~60–70% black, visual), no blur.
- Close (aria "Close"): 32×32 (28 mobile), r16, white/5, 1px white/4, 16px X, hover white/10; 20px inset (12 mobile).
- **Left pane (xl only, `hidden xl:block`):** half width, padding 12, inner r12 black. 4-slide autoplay media carousel (video or image) with a `transparent → black/20 → black/80` gradient. Bottom overlay (padding 20): glass chip (10/600, white/10 + blur, r8, icon); title SG 700 40/48 uppercase ls −0.8px (2–3 words); caption 14/20 white/50; **story-style progress bars** (4 × 121×4, full radius, white/20 track, animating white fill, gap 4) with 12/18 labels (active 500 white, inactive 400 white/40); bars and labels are buttons that jump to a slide; slides auto-advance with a horizontal transition.
- **Right pane:** padding 32/88 (full width on mobile); form column 383 wide, centred (x801):
  1. Lime 32px square logo tile, r8.
  2. H1 "Welcome to {brand}" Inter 600 30/36 (28/36 ls −0.56px mobile).
  3. Sub-line 14 muted (same text for Login and Sign up).
  4. Promo strip 383×44, r12, lime/~10, lime 14/500 with gift icon (~9 words).
  5. Three OAuth buttons 383×62 (48 mobile), r12, transparent, 1px white/~10–12, Inter 600 14/20, brand logo + "Continue with …", gap 12. **Hover: border turns solid white**, bg unchanged.
  6. "OR" 12/18 `#737475`, centred.
  7. Label "Work email" 12/18 `#737475`; email input 383×52, r12, 1px white/10, padding 0/16, 14/20, placeholder "name@company.com".
  8. **Continue** 383×40, **disabled until the email is valid** (r10, rgb(41,43,44) / rgb(115,116,117); mobile r12 white/10, blur 40, opacity .5).
  9. **Sign-up variant only:** consent row (custom 20px checkbox, 12–13px text: agree to Terms, acknowledge Privacy, confirm 18+, both links underlined; a bordered r12 card on mobile). Login has no checkbox.
  10. Hairline divider, then an SSO footnote (14/500 `#898A8B`, cloud icon, underlined link to `/auth/sso`).
- Methods seen: Google, Apple, Microsoft OAuth; work email (the step after Continue was not explored); enterprise SSO on a separate route. No password field, no phone.

**Full pages**
- `/auth/sign-in` (title "Sign In • …"; body `#000`, no global header or tab bar): split screen at 1440 (left carousel panel 708×876 at 12,12, r≈16, same story bars; right form vertically centred); subtitle differs ("sign in and continue creating"); no close button. 390: left panel hidden, full-width form (16px gutters), vertically centred.
- `/auth/sso`: logo, "Log in with SSO", sub-line, email input with mail icon ("Enter your work email"), dark Continue (r12, ~`#23262A`), underlined "Back to login options".

**Signed-out Generate gate:** see §4.2 (teaser tile → full-canvas gate with "Sign up for free" 320×48 and "Sign in").

**Artifix notes (Auth)**
- Auth.js magic links only: clone the shell (xl two-pane with the story carousel, md 560×700, full screen <768; right 383px column) with a single email field and Continue (disabled until valid), then a "check your email" (verify-request) state in the same column. Keep the Terms/Privacy/18+ checkbox on the sign-up variant. Drop OAuth buttons we do not support, the SSO footnote and the work-email promo (unless we run that offer). Google via Auth.js could be added later.
- Provide both the modal (header, gated actions) and a full page `/login` (deep links, mobile Profile tab, Auth.js `signIn` page).
- Never call the Higgsfield API without a signed-in user and a credit check.

---

### 4.9 Assets, History, Lightbox, Projects

#### 4.9.1 Route probe (signed out)

| URL | Result | Screens |
|---|---|---|
| `/asset` | redirects to **`/asset/all`** ("Assets • …") | [route-asset-1440](screens/route-asset-1440.png), [route-asset-390](screens/route-asset-390.png), [route-asset-mobile-preview-590](screens/route-asset-mobile-preview-590.png) |
| `/assets` | same Assets view; URL stays `/assets` | [route-assets-1440](screens/route-assets-1440.png) |
| `/library` | redirects to `/generate` (studio shell with projects sidebar) | [route-library-1440](screens/route-library-1440.png) |
| `/history` | **404** ("404" SG 700 98/100, "Page not found" SG 400 24/32, lime "Back to home" 138×48 r12) | [route-history-1440](screens/route-history-1440.png) |
| Generator History tab | exists in each generator; signed out it shows the explainer | [history-tab-signedout-1440](screens/history-tab-signedout-1440.png), [history-tab-signedout-390](screens/history-tab-signedout-390.png), [history-filter-popover-1440](screens/history-filter-popover-1440.png) |

#### 4.9.2 Assets page `/asset/all`

- **1440, signed out:** global header (no promo bar); one large bordered container (8px inset from the viewport, r≈16, y52→892) with a centred empty state: title "Nothing here yet" Inter 600 18/24 white/60 ls −1%; 2-line ~13px muted description (~20 words); an illustration of 3 fanned tilted cards (organize with folder chips, reuse elements with @-mention avatars, generate with an image); white "✦ Start generating" 134×32 r8 Inter 600 12/18 `#131517`.
- **390:** "mobile access coming soon" gate with a screenshot of the desktop library above the title and "Got it". That preview ([route-asset-mobile-preview-590](screens/route-asset-mobile-preview-590.png)) shows the **signed-in library layout**: top app bar (Explore · Image · Video · Edit · Apps); left rail with Search, **All** (count), **Favorites**, **Uploaded**, a "Tools" group (Image, Video, Edited, Character, Upscale, each with a count chip), "Shared folders +" and "Private folders +"; main area "All assets" header with expand icon, then **day-grouped sections "Today" / "Yesterday"** each with a select-all checkbox, over a 4–5 column grid of square-cropped tiles (▶ on video tiles).

#### 4.9.3 Generator History tab (video page)

- Toolbar at the canvas top-left (x361, y100): History and How it works (32 tall, r8, 12/500; active white on white/5 + 1px border; inactive white/50; folder and book icons).
- History selected adds **Filter** (80×36) and **View** (79×36): r10, white/2, `#898A8B` text + icon; Filter active bg `#23262A`.
- Signed-out History body = the how-it-works explainer (§4.3).
- **Filter popover** ([history-filter-popover-1440](screens/history-filter-popover-1440.png)): ~216 wide under the button, r12, `#1C1E21`-ish; "Type": All models › (submenu), Date range › (submenu), Hide failed (switch, off); "Activity": Liked, Downloaded; rows 204×36 r8 icon + 14px label.
- **View popover** (image: [image-view-menu-1440](screens/image-view-menu-1440.png); video: [video-history-view-1440](screens/video-history-view-1440.png)): image offers Square / Masonry ✓ + Split by date + Card size; video offers List ✓ / Grid / Masonry + Card size.
- **390:** left rail hidden; the toolbar becomes a horizontal scroll strip with Filter/View clipped; the 3 explainer columns squeeze rather than stack; bottom tab bar always present.

#### 4.9.4 Studio shell with projects sidebar `/generate` (signed out)

[route-library-1440](screens/route-library-1440.png), [generate-mygenerations-signedout-1440](screens/generate-mygenerations-signedout-1440.png)

- Body `#131416`. **Left rail** ~234 wide (13px padding) in an r≈16 bordered panel:
  - Workspace switcher "◉ <studio> ⌃⌄" (173×36, r12, white/5; offers a second workspace) + Collapse sidebar (36×36, r12).
  - Nav rows 213×36 r12 (selected white/5; 24px gradient icon tiles): Home, My generations (signed in only; renders during hydration, removed once signed-out resolves), My elements, My favorites, Community.
  - "Projects" label (12px muted) with Search projects (opens a "Find project.." input with ×) and Sort projects (24px icons), then "⊕ New project" (14/500 `#828282`).
  - Bottom: dismissible promo card ("Learn more" white 187×40 r10), "♦ Pricing" row with a pink sticker, lime **"→ Log in"** 213×36 r12 (14/20 500, black text).
- **Main:** fanned 3-poster carousel (200×112 side cards r≈11, larger centre), uppercase H1 SG 700 40/36 gradient text (5 words), and the studio prompt box.
  - Prompt box shows a **skeleton** (grey r12 blocks) until loaded.
  - Loaded: Image/Video mode rail (64×52, r20); settings-chip row (5 chips 160×48 r16 white/5, 10px mono label over a 14px value); pill row (+, @, camera, model name in lime, resolution, aspect, duration, audio On, 1/4 stepper, scroll arrows on overflow); GENERATE 128×80.

#### 4.9.5 Signed-in feed, tiles, rail, lightbox, library, projects (template; not observable signed-out)

Higgsfield's signed-in History, lightbox and library could not be observed. Artifix builds them from the template; specs are in §5 (tiles, hover rail, lightbox, asset library, empty state, feed). Key pieces:

- **Feed:** `UserGenerations` → `JustifiedGallery`: header "Your generations" + "⟳ Loading" chip while paging; density slider (Grid3x3 icon + 128px slider; row heights 220 / 280 / 360 / 460 / 580, default 280; corresponds to the live "Card size"); virtualized justified rows, gap **6px**, max row height 460, last row not stretched; optional 44px date bands "Today"/"Yesterday" (12px muted) with a 20px group gap (corresponds to "Split by date"); infinite scroll via `onLoadMore`; loaded media never unmounted.
- **`StudioSidebar`:** `w-64` (256) collapsing to `w-14` (56) with right-side tooltips; `m-2.5`, `h-[calc(100dvh-20px)]`, r12, bordered, `#1C1E21`; header with 24px lime brand tile (r6), title, 28px collapse button; rows h36 r8 14px (selected white/8 full-strength text; hover white/5): Home, All Generations (gradient IconTiles); "PROJECTS" label (12 uppercase muted) with "+" (`ProjectCreateModal`); project rows with 24px cover or initial, name, count (**hover swaps the count for a ⋯ Rename/Delete menu**); empty "No projects yet."; bottom key-status row (to be replaced by an account/credits row).
- **`MyProjects`:** grid `repeat(auto-fit, minmax(min(100%,320px),1fr))` gap 24; first a **New project** card (248 tall, r16, white/10 border, 40px "+" circle), then **All Generations** and one card per project (248 tall, r16, shadow `0 8px 24px black/25`, title 14/600, "N generations • Private", 5-image mosaic: one large + two 80px columns of 2, r8, gap 12, empty cells white/6).
- **Project dialogs:** create/rename (input "Project name", submit disabled while empty or busy; names trimmed, max 80 chars); delete confirm (outline Cancel + destructive Delete; generations stay in All Generations).

**Artifix notes (Assets/History/Projects)**
- Routes: `/assets` (library with All / Favorites / Uploaded + per-tool filters + folders, day-grouped), an in-generator History tab, and redirects from `/library` and `/history` so they never 404.
- History controls: Filter (model, date range, Hide failed, Liked, Downloaded) and View (layout, split by date, card size) on top of `JustifiedGallery`. "Liked" and "Downloaded" need per-generation flags in MongoDB.
- Sidebar: the template `StudioSidebar` matches the live rail closely; drop the API-key row, add My favorites and a signed-out Log in footer. Use it only inside signed-in views (`/assets`, `/projects/[id]`), not as global chrome.

---

## 5. Component catalogue and states matrix

Each component lists its live variants, then a states table. "Live" = observed on higgsfield.ai signed out. "Artifix build" = what we implement and where it comes from. "n/a" = the state does not apply; "not observed" = it applies but nobody could see it.

### 5.1 Model card

Variants: Explore hero card (16:9, 312/400/512 wide), Explore tool card (241×130), video preset card (200×267, 3:4), effects gallery tile and effect-picker card (native aspect), mega-menu row (h64).

| State | Live | Artifix build |
|---|---|---|
| Empty | n/a (catalog-driven) | template `NoModels` if the catalog is empty (replace its copy) |
| Loading | hero: `#23262A` bar, r6, ⅔ width × 48 in place of the text block; Explore preset cards `#1C1E21`; effects gallery tiles a flat `#181818` fill until the poster loads (black at 390); video preset-picker cards not measured | same skeletons |
| Generating | n/a | n/a |
| Failed | banner media failed to load: uppercase "error while loading the media" over a dark red tint | same fallback when R2 media fails |
| Blocked by content filter | n/a | n/a |
| Success | poster + muted looping video; SG uppercase title; preset name in lime over the model name | same; media from our R2 |
| Disabled | not observed | uncallable models are never listed, not shown disabled |
| Hover | hero: title lime, video plays, 40px round next arrow fades in (lg+); tool card grows 2px per side (300ms); effects gallery: scrim + title + soft-lime CTA; menu row: bg `#131517` | copy |
| Focus | browser default outline (invisible); effects picker cards show a lime focus-visible outline | 2px lime ring with offset everywhere |
| Selected | effect picker: 2px lime border + lime check badge top-left; Kling aspect tile: lime border; "Change" chip turns lime while the picker is open | copy |

### 5.2 Model picker

Variants: model dropdown popover (image, video, audio), video canvas preset picker (§4.3), effects picker (§4.5.4). Template: Model `PillSelect` (`SelectContent variant="picker"`, `surface="glass"`).

Anatomy (dropdown): Radix popover `role=dialog`, `w-100` (~402), `max-h: min(40rem, 100vh-32px)`, r16, 1px `separator-card`, bg `surface-primary/95`, `backdrop-blur(32px)`, two cyan blobs `rgba(139,213,244,.24)` blur 50. Search row 41–42px (magnifier + "Search…", 14px, bottom border). Hidden scrollbar, `overscroll-contain`, top/bottom fade gradients while scrolling. Group headings: sparkle + "Featured models" / "All models", 500 12/18 `#898A8B`, `px-12 py-8`. Row 376×52, r12, `pl-6 py-6 pr-12`: 36–40px icon tile (r8, white/5, inset `0 2px 3px white/3`, 16px glyph), name 500 12/18, optional badge (PREMIUM / NEW: SG 700 10/16 uppercase, `skew-x(-12deg)`, lime bg, `#131517` text, r2, h16, px4; TOP is blue), description 400 10/14 or spec chips (10/14 `#898A8B` on white/5, r4, padding 2×4; diamond = max resolution, clock = duration range), speaker glyph for native audio. Placement: image side top / align start; video and audio side right; 390 drops down as a 358px popover.

| State | Live | Artifix build |
|---|---|---|
| Empty | no-match search not exercised | "No models match" row; list built from `generation/catalog` only |
| Loading | not observed | none needed (static catalog) |
| Generating | not observed | not observed in template either; keep the picker usable, applying to the next run |
| Failed | n/a | n/a |
| Blocked by content filter | n/a | n/a |
| Success (open) | anatomy above; family rows open a ~280px side submenu of variants | copy; TOP/NEW/PREMIUM-style badges from catalog metadata |
| Disabled | not observed | n/a |
| Hover | row white/5 | copy |
| Focus | keyboard focus = white/5 row; trigger pill focus-visible 2px lime | copy + visible ring |
| Selected | white/5 row + 20px lime ✓ at right; glyph turns lime (image) | copy |

### 5.3 Settings pills and popovers

Variants: dock pill (32px, r8, white/5; image), setting tile (caption + value + chevron: 147×54 video, 163×56 effects, 112×54 audio; r12 white/5), compact chip (95×40, r6, `#1C1E20`; Kling), segmented control (40px, r12, white/5 + white/10 border), switch (28×16 effects, 36×24 Kling/compare), stepper (`− 1/4 +`), slider popover (Duration 4–30). Popover surface: `rgba(35,38,42,.75)` + blur 40, r12, padding 8, ring white/5; group label 500 12/16 white/50; rows r8 padding 8, 500 14/20, optional 400 12/16 white/50 description. Template: `SettingsDialog` (enum → Select min-w 128, range → Slider + value, boolean → 40×24 lime switch; "This model has no settings."), `MAX_INLINE_SETTINGS = 1` with the rest behind an "All settings" pill.

| State | Live | Artifix build |
|---|---|---|
| Empty | a model without a setting simply has no pill (Soul hides `@`; Extend hides Aspect) | render a pill only if the model schema has the property; options from its enum |
| Loading | n/a | n/a |
| Generating | not observed | not observed |
| Failed | n/a | an invalid combination surfaces through the template's `toPlatform` validation as `disabledReason` + dock error |
| Blocked by content filter | n/a | n/a |
| Success (value set) | pill shows the value; checked row white/5 + ✓; Generate cost updates live | copy |
| Disabled | pills opacity .4; stepper `−`/`+` opacity .4 at limits; seat stepper minus disabled at minimum | copy |
| Hover | white/8 (video tiles), white/10 (image pills, effects borders); image Model pill chevron turns lime; stepper icons `#898A8B` → white | copy |
| Focus | 2px lime outline, −2 offset (image pills); slider handle lime outline; keyboard focus in menus = white/5 | copy |
| Open | `data-popup-open` white/10; image menus open upward, video/effects/audio popovers open right of the panel, Kling duration opens above | copy |

Decision: the live site shows 3–5 inline pills, the template only 1 plus "All settings". Extend `StudioPromptBox` backward-compatibly to show more inline pills, or accept the template.

### 5.4 Reference drop zone and asset library

Variants: video "Add references" zone (160px dashed, 3 stacked 36px glass icons); image dock `+` icon; audio Upload media slot (160px, 40px icon circles); effects input slots (161×160 or 334×160); Kling Start/End frame tiles (~144×134, "Optional"); Motion tall tiles; asset picker panel (~598×670, pill tabs); voice library (657×550, or 85svh bottom sheet on mobile). Template: `AssetLibraryModal` (xl glass dialog; tabs Uploads / Images / Videos / Audio filtered by `accept`; "N elements" + 192px search; 3/4/5-column grid, 3px gap; first tile Upload, 148 tall with a 96px r12 well and 40px "+").

| State | Live | Artifix build |
|---|---|---|
| Empty | dashed zone: icons, title, caption, "Required"/"Optional" badge; picker empties "No uploads found", "Nothing uploaded yet", "No elements yet" (48px glass "@" tile + 2-line description) | template empty: 48px icon tile + "No elements yet" / "No {kind} files yet" + helper |
| Loading | not observed | Upload tile becomes a spinner + "Uploading…"; closing blocked while uploading |
| Generating | n/a | n/a |
| Failed | not observed | error line in `#FA0019`: "Upload failed — check your connection and try again."; per-kind limit errors ("You can add N more … files") |
| Blocked by content filter | n/a | n/a |
| Success | not observed signed out | selected card white/10 + focus ring + 20px lime ✓; video ▶ badge, audio `AudioLines` icon; dock shows 48px thumbs / audio chips with ⋯ role menu, × remove, "clear all" when >1; footer "N selected" + Clear selection + "Add N" |
| Disabled | not observed | cards at 40% opacity past the limit; `+` disabled with no capacity |
| Hover | audio slot border brightens | card hover white/5 |
| Focus | 1px inset ring on the full-cover zone button | drag-over inset focus ring; visible ring on the Upload tile |
| Signed out | video zone opens the picker and the OS chooser without a gate; image `+`/`@` open the auth modal | open the auth modal (uploads need a user and R2 ticket) |

Rules: one mixed reference picker (template), per-kind limits from the schema (e.g. Seedance 2.5 `image_urls` ≤30, `video_urls` ≤10, `audio_urls` ≤10), uploads via the `/api/upload` ticket contract to R2.

### 5.5 Prompt box

Variants: image bottom dock (shell 880×124 `#1C1E21` r20; inner `#27292C` r16; field grows upward); video prompt card in the panel (302 wide, 160–256 tall, Lexical editor, chips row); audio Script card (368×160) + Voice details (0/500 counter); effects toggle-revealed textarea (310×104); `/generate` studio box (mode rail 64×52 r20 + chip row + pill row). Template: `StudioPromptBox` (default `w-[830px]`, `skin="glass"` on the feed; stacks into a column with a full-width 48px CTA below 640px).

| State | Live | Artifix build |
|---|---|---|
| Empty | grey placeholder (examples + "@" hint); image Generate stays enabled | placeholder per model; Generate disabled with a reason when the schema requires `prompt` |
| Loading | `/generate` shows grey r12 skeleton blocks until loaded | skeleton until catalog and session resolve |
| Generating | not observed | template: Generate becomes Cancel; one batch in flight per browser |
| Failed | not observed | `role=alert` line under the field in `text-q-state-error-fg` |
| Blocked by content filter | shown on the tile, not the dock | same |
| Success | not observed (whether the prompt clears) | keep the prompt (controlled state) |
| Disabled | pills opacity .4 | `generateDisabled` + `disabledReason` (`title` tooltip) |
| Hover | n/a | n/a |
| Focus | audio Script card border white/5 → white/10 (focus-within); image dock lime inset ring | copy |
| Keyboard | "@" opens element mentions | Ctrl/Cmd+Enter submits (template) |

### 5.6 Generate button

| Variant | Size | Spec |
|---|---|---|
| Image dock | 120×80 | lime r12, `#CDFF00` glow blob, "GENERATE" SG 700 12/18 `#131517`, cost row SG 500 12/16 (sparkle, old struck at .4, new) |
| Video panel | 302×48 (56 on Motion) | lime + radial highlight, Inter 600 16/24, "Generate ✦ N" |
| Audio | 368×56 | lime + gloss + 3D edge, Inter 600 18/24 ls −0.4px |
| Effects | 332×56 | lime 18/24 600 + inline dark-glass pill (free gens left, SG 12 700 lime, r32) |
| `/generate` | 128×80 | studio dock |
| Template | 112×80 | `linear-gradient(191deg, rgba(255,255,20,0) 12.7%, #ffff14 75.8%)` over lime, inset `0 -3px 0 rgba(0,0,0,.32)`; full-width 48px below 640px; 140ms `cubic-bezier(0.23,1,0.32,1)` transition |

| State | Live | Artifix build |
|---|---|---|
| Empty (required input missing) | image: enabled even with an empty prompt; audio: disabled, no cost; video Edit tool: no cost, not disabled-looking | disabled + reason tooltip; no cost shown |
| Loading (cost) | not observed | cost from our pricing table (optionally the docs' `POST /estimate/…`) |
| Generating | not observed | label "Cancel" (no cost), then "Cancelling…" (disabled); Cancel calls the platform cancel, not "stop polling" |
| Failed | n/a | errors go to the dock alert line |
| Blocked by content filter | n/a | n/a (tile shows it) |
| Success | n/a | returns to "Generate" when no run is running |
| Disabled | image opacity .4 + `not-allowed`; audio `brightness(.6)` + `pointer-events: none` | opacity .5 + `title` reason |
| Hover | image `brightness(.9)`; audio 1.05 | copy |
| Active | image `.8`; audio `.95`; video `scale(.97)` | copy |
| Focus | not measured | 2px ring with offset (lime-on-lime needs an offset or dark inner ring) |
| Signed out | image: fake "In progress" tile then a sign-up gate; video/effects not clicked | open the auth modal; no server call |

### 5.7 Generation tile

Template `GenerationTile` (`.studio-tile`: absolute, r12 (`--radius`), `--card` `#1C1E21`, `content-visibility: auto`). States `ready | generating | failed`; `nsfw` and `canceled` arrive as `failed` + `failureLabel`.

| State | Live | Artifix build |
|---|---|---|
| Empty | n/a | n/a (feed empty state, §5.10) |
| Loading | Explore feed: `#1C1E20` cover fades out over 300ms; Shots: `#1C1E21` placeholder; effects gallery: flat `#181818` | template; loaded media is never unmounted |
| Generating | signed-out teaser: 672×378 animated grey pixel mosaic + glass chip (lime spinner + "In progress", 12–13/600, full radius, dark blur) | white/5 + `.studio-glow` pulse over the top 45% (2600ms, .22↔.6; static .7 under reduced motion) + `role=status` pill top-left (`rounded-full bg-white/8 backdrop-blur-md`, 14px lime `Loader2`, lime 14/500 "Generating") |
| Failed | not observed | neutral white/5, centred "Generation unavailable" (14/600) + 12px muted reason (default "The generation did not produce previewable media."); hover trash (32px, black/40, blur); never filtered out of a feed the user saw generating |
| Blocked by content filter | not observed | same failed tile, reason "Blocked by the content filter" (status `nsfw`); `canceled` → "Canceled" |
| Success | media keeps its aspect; video poster, plays on hover | images `object-cover`; video poster plays muted on hover/focus (respects reduced motion); optional bottom title gradient (black/70 → transparent, 14/600); full-bleed button opens the lightbox |
| Disabled | n/a | n/a |
| Hover | Explore feed: `black/60 → black/20` overlay + avatar + username + 40px Like pill; Shots: `scale(1.02)` 300ms + 2px light inner border | hover rail (§5.8) |
| Focus | not observed | inset focus ring on the open button; focus-within reveals the rail |

Gap: the template has no audio tile (audio output is ignored by the template).

### 5.8 Hover rail (card actions)

Live: Shots card (Download 28px circle black/30 top-right; creator pill expands bottom-left; Like pill bottom-right 28px black/30 with like-burst); Explore feed tile (Like pill 40px white/8, hover white/24, `aria-pressed`); Explore preset card ([home-preset-card-hover-1440](screens/home-preset-card-hover-1440.png): ⋯ "More options" 28px circle white/5 top-right, optional "Expand example" 28px circle, Like pill 28px white/8 bottom-left, lime "Recreate" 104×28 r8 bottom-right); project card (title + username reveal, likes pill). Template: `CardActions` vertical stack top 8 / right 8 / gap 6.

| State | Live | Artifix build |
|---|---|---|
| Empty (rest) | hidden; Shots shows only the 24px author avatar | opacity 0 |
| Loading | n/a | n/a |
| Generating | n/a | no rail |
| Failed | n/a | single Remove (trash) button |
| Blocked by content filter | n/a | same as failed |
| Success | Download / creator / Like pills (Shots); ⋯ + Like + lime Recreate (presets) | ≤3 visible 32px glass circles (black/40 → hover black/60, `backdrop-blur-md`, 16px white icons): Download, Copy prompt, Share; with more actions the 3rd slot becomes ⋯ (`EllipsisVertical`) dropdown, align end, offset 6; Delete styled destructive; `download` without a handler downloads the media |
| Disabled | n/a | n/a |
| Hover | fades in; like pill hover white/24 | opacity 0 → 1 over 150ms on group hover |
| Focus | not observed | visible on focus-within; ring on each button |
| Touch | Explore project likes pills always visible at 390; Shots hides overlays at 390 | keep Like visible on touch; rail via long-press or the lightbox |

### 5.9 Lightbox

Live: Shot lightbox (§4.6.3, `?shot=` overlay with Info/Comments and a custom video bar), publication detail (§4.6.5, `/publications/<uuid>` route, native video controls, Recreate/Upscale/Download/Share/Like, no tabs) and effect example modal (§4.5.3). Template: `GenerationDetailModal`: black/80 backdrop (150ms fade); the media as a blurred backdrop (scale 110%, opacity 40%, `blur-3xl`); crisp stage (padding 16 / md 32, r12, `shadow-2xl`; video `controls autoPlay loop`); right frosted panel `md:w-[360px]`, r16, 16px margin, `bg-background/70 backdrop-blur-xl`, 1px white/10: "Generation" + ghost ×, "PROMPT" (12px uppercase muted; text 14/24, scrolls past 160px), 2-column `dl` (Model, Type, Created, then each setting; tabular numbers, right-aligned), footer primary Download + outline Copy prompt + outline Share.

| State | Live | Artifix build |
|---|---|---|
| Empty | effect examples show input media but no prompt; empty comments not observed | hide empty sections |
| Loading | publication detail: blurred thumbnail backdrop already shown; media box flat dark grey with a centred white spinner ring and native controls at 0:00 ([home-feed-tile-open-1440](screens/home-feed-tile-open-1440.png)) | poster / blurred backdrop while media loads, spinner over the poster |
| Generating | n/a | n/a (only ready tiles open) |
| Failed | n/a | failed tiles are not openable |
| Blocked by content filter | n/a | never openable, never publishable |
| Success | blurred backdrop (scale 1.25, opacity .5) + stage + 352px glass panel (Info / Comments) + custom video bar; Recreate, Download, Like, Share, More (publication detail: no tabs, native controls; Recreate, Upscale, Download, Share, Like) | template modal + Recreate + Like + Report (community) |
| Disabled | n/a | n/a |
| Hover | 56px volume slider appears over mute | n/a |
| Focus | lime focus ring on the close button | copy; trap focus; Escape closes |
| Feedback | not observed | Copy prompt turns lime for 1.2s; Share uses Web Share, else copies the URL |
| Mobile | Shots: vertical snap viewer with a right action rail; effects: full-screen sheet with a dot pager | template stacks the panel under the media (full width, top border); snap feed post-MVP |

Routing: live shallow-routes `?shot=<uuid>` on Shots (deep links open the lightbox directly) and navigates to a real `/publications/<uuid>` route from Explore feeds (with a `view-transition-name`). Artifix `/g/[id]` follows the second pattern.

### 5.10 Empty state

Live variants: image empty hero (4-photo tilted collage + 2-tone SG headline + sub-line); Soul model-specific empty (logotype over an image marquee + outline button); "how it works" explainers (video: 3 columns; audio: 2 step cards; effects: 3-step carousel on a dot grid); assets "Nothing here yet" (3 fanned cards + white "Start generating"); picker empties; mobile "coming soon" gate; 404. Template `ScreenEmptyState`: 24px dot grid (white/8 dots) under an elliptical mask; 3-image composition in a 444px-wide stack (centre 41.5% wide, 105px tall, r20, inner glow; sides 38% wide, 85px, 70% opacity); title, description, optional action. Template `HeroComposition`: 372×106 three-frame hero.

| State | Live | Artifix build |
|---|---|---|
| Empty, signed out | History tabs fall back to "how it works"; no "no generations" message | same explainer, ending in a sign-in CTA |
| Empty, signed in | not observable | `ScreenEmptyState` with our own images and copy |
| Loading | n/a | show the feed skeleton, not the empty state |
| Generating | n/a | first submit switches Home → All and shows the generating tile (template) |
| Failed | unknown routes → 404 page | our own 404 with "Back to home" |
| Blocked by content filter | n/a | n/a |
| Success | n/a | n/a |
| Disabled | n/a | n/a |
| Hover | Academy strip: dim fades, cards fan out (76 → 106px) | n/a |
| Focus | not observed | ring on the action button |

### 5.11 Plan card

Anatomy in §4.7 (name + badges, tagline, credit box with tier slider, price row, CTA 314×48 r10, savings strip, free-gens and unlimited sections, checklist).

| State | Live | Artifix build |
|---|---|---|
| Empty | n/a | n/a |
| Loading | not observed | prices server-rendered from Stripe config |
| Generating | n/a | n/a |
| Failed | not observed (checkout is signed-in only) | Stripe Checkout error → toast + retry |
| Blocked by content filter | n/a | n/a |
| Success (default) | Annual default; badges, struck price, savings strip | copy with our numbers |
| Monthly | badges, struck prices and savings strips vanish; "Billed monthly"; some perks vanish | copy |
| Selected tier | selected tier label white, others white/50; credits, prices, savings and % badge update live | copy |
| Disabled | entry plan rows greyed ("No unlimited", padlock); seat-stepper minus disabled at minimum | copy; signed-in current plan → disabled "Current plan" + "Manage billing" (our design) |
| Hover | "Learn more" white/50 → white; dotted-underline tooltips | copy |
| Focus | not observed | visible ring |

### 5.12 Filter chips and tabs

Variants: Explore-more link chips (h32, r8 → full radius mobile, `#1C1E20`, `#898A8B`, 500 16/24); effects-name chips (links, not filters); pill tabs (asset picker, voice library: h32, full radius, 600 12/16); community pill tabs (Open projects); Shots filter trigger + menu; History Filter popover; plan-finder multi-select chips (307×38, r8, square checkbox); segmented controls (History / How it works, References / Extend, Individual / Business).

| State | Live | Artifix build |
|---|---|---|
| Empty (no results) | not observed | `ScreenEmptyState` with a "Clear filters" action |
| Loading | n/a | keep the old results dimmed while refetching |
| Generating | n/a | n/a |
| Failed | n/a | n/a |
| Blocked by content filter | n/a | n/a |
| Success / selected | pill tab selected = white fill + `rgb(11,11,11)` text; community active white/15 (inactive `#828282`); plan-finder selected = lime text + lime check box; menus ✓; segmented active = white on white/5–8 with 1px border | copy |
| Disabled | not observed | opacity .5 |
| Hover | Explore chips `#1C1E20` → `#23262A`; segmented inactive → white | copy |
| Focus | Shots search 2px white ring; Models submenu search autofocus with a lime ring | lime ring everywhere |
| Pressed | Explore chips: button-primary bg | copy |

### 5.13 Feed / gallery

| Variant | Layout | Paging |
|---|---|---|
| Explore model feed | CSS masonry 2 / 3 / 4 columns (base-md / lg / xl), 344px at 1440, 8px gutters, fixed 896px height + fade + "View all" | none (preview) |
| Presets masonry | 6 × 228, gap 8; max-h 1024 + 208px fade | none |
| Effects gallery | 5 × 274, gap 8 (2 × 175 at 390) | whole catalog in the DOM, lazy media |
| Effect examples | 5 × 271, gap 12 (2 × 173) | ~10, none |
| Effect picker | 4 × 253 virtualized, gap 8 (2 × 183) | virtualized |
| Shots | JS absolute masonry 5 × 262.4, gap 16 (2 × 177, gap 4) | infinite, ~20 per page |
| Template `JustifiedGallery` | virtualized justified rows, gap 6, density row heights 220/280/360/460/580 | `onLoadMore`, overscan 400px, load-more margin 1200px |

| State | Live | Artifix build |
|---|---|---|
| Empty | History signed out → "how it works" | `ScreenEmptyState` |
| Loading | tile placeholders; no spinner captured on Shots | "⟳ Loading" chip while paging (template); skeleton tiles first load |
| Generating | not observed | generating tiles first (newest first) |
| Failed | "Hide failed" filter exists (off) | failed tiles stay visible by default; filter hides them |
| Blocked by content filter | not observed | failed tile with the filter reason |
| Success | per variant | public feeds: our masonry; own history: `UserGenerations` |
| Disabled | n/a | n/a |
| Hover | tile overlays (§5.7–5.8) | same |
| Focus | not observed | tiles are buttons with an inset ring; keyboard order follows columns |

---

## 6. Responsive behaviour: 390 vs 1440

| Surface | 1440 | 390 |
|---|---|---|
| Page bg | `#0F1113` (`#000` on effects gallery/detail, sign-in, 404 and the community scroll area) | `#131517` on Explore only; `#0F1113` on generators, pricing, assets; `#000` effects generator; `#131416` effect detail |
| Top nav | marketing 52px (Explore, Pricing) or compact 36px (app pages), sticky; logo + 23-item scrolling link strip with 72px fade + Pricing, Enterprise, globe, Login, Sign up (36px r10 vs 24px r8 controls) | not sticky; logo + wordmark, Instagram, Pricing (+ sticker), Sign up; **no hamburger**; absent on community, audio, effects generator, pricing and auth pages |
| Bottom tab bar | none | sticky 57px: Home, Community, lime Generate, Library, Profile; only on Explore, image, video, effect detail, example modal and assets (absent on effects gallery, effects generator, community, audio, pricing, auth) |
| Promo bar | 45px, centred, CTA chip + close (image and video only) | sticky 52–53px, wraps to 2 lines, no chip, no close |
| Discount sticker | "30% OFF" | "21% OFF" |
| Cookie banner | 400×327 bottom-right, 16px inset | 366 wide, 12px inset |
| Auth modal | 1120×776 two-pane (md: 560×700) | full screen, no media pane, 48px OAuth buttons |
| Footer | lime panel 5 columns + legal bar row | 2 columns; legal bar centred in 3 lines (hidden on the image page) |
| Explore hero cards | 512 wide, ~2.8 visible, hover arrow | 312 wide, ~1.1 visible, swipe |
| Sign-up block | 640×272 beside the tool grid | full width, short CTA label, 2 bullets <430px |
| Tool cards | 3×2 at 241×130, NEW badge inline after the title | 2 columns, 4 cards, NEW badge in the card's top-right corner |
| Banners | all shown | Canvas and release banners hidden; Supercomputer 343/361 with 36px H2 |
| Presets / projects / feeds | 6 × 228 / 4 columns / 4 columns | 1 column / 2 columns with persistent likes / 2 columns with 16px titles |
| Explore chips | r8 | fully rounded |
| Image generator | full-bleed canvas + 880px bottom dock | **no dock**; empty hero only; centre tab → "coming soon" |
| Video generator | 320px panel + canvas | **panel hidden**; canvas only; no scroll; Filter/View overflow |
| Audio | 394px panel + canvas | `/mobile/audio` full-screen sheet; batch in footer; Voice Change slot order reversed; bottom-sheet voice library (85svh) |
| Effects gallery | 5 × 274, wrapped chips, hover CTA, legal bar | 2 × 175, one scrolling chip row, titles always visible, intro paragraph, no tab bar |
| Effect detail | H1 72px, 5 × 271 | H1 24px + badge, description hidden, 2 × 173, tab bar |
| Example modal | stage + 366px Showcase panel | full-screen sheet with dot pager |
| Effect generator | 350px form + canvas; picker 4 × 253 in the canvas | form only with "EFFECTS ⌄" bar; full-screen 2 × 183 picker |
| Community shell | global header + 52px sub-nav; inner scroll container | no global header; 44px tab scroll strip |
| Shots feed | 5 × 262.4, gap 16, hover overlays | 2 × 177, gap 4, no overlays; search + Filters icon |
| Shot lightbox | blurred backdrop + stage + 352px glass panel | vertical snap viewer + right action rail + full-width Recreate |
| Pricing | 4-card grid, toggle, plan finder, compare table, FAQ | separate paywall page: fixed close, stacked cards, no toggle, mini compare + 90dvh sheet |
| Sign-in page | split screen with carousel | form only, centred |
| Assets | empty state with fanned cards | "coming soon" gate |
| History tab | toolbar + popovers | toolbar scrolls horizontally, Filter/View clipped |

Artifix rule: one responsive app (no UA-sniffed pages, no second app shell). Every generator gets a working mobile composer (pattern: §4.4 mobile sheet).

---

## 7. Mapping to our routes

| Route | Copies from higgsfield.ai | Layout | Built from (template) | Notes |
|---|---|---|---|---|
| `/` | Explore `/` (§4.1) | hero carousel → sign-up block + tool grid → banners → community masonry → per-model feeds → chip cloud → footer | public tiles, `ScreenEmptyState` | sign-up block hidden when signed in; feeds from published generations; our own banner art |
| `/image` | `/ai/image` (§4.2) for content; layout per `/ai/video` (decisions 13.7) | 320px control panel (Create / Edit tabs) + canvas (History / How it works, own feed or empty hero) | `PromptBox` parts, `PillSelect`, `UserGenerations`, `GenerationTile`, `GenerationDetailModal`, `AssetLibraryModal`, `SettingsDialog`, `ScreenEmptyState` | schema-driven pills; one controlled state; on mobile the panel stacks above the feed with a sticky bottom Generate |
| `/video` | `/ai/video` (§4.3) | 320px control panel (Create Video / Edit Video / Motion Control) + canvas (History / How it works) | `PromptBox` parts (Field, Pill, Upload, Generate) in a panel, `UserGenerations`, `AssetLibraryModal`, `SettingsDialog` | decided: left panel (decisions 13.7), one controlled state, input mode inferred from media within a tab |
| `/audio` | `/audio` (§4.4) | panel + canvas (same generator layout) | generator parts, plus an audio tile/player | visible (decisions 13.21). It shows an honest "not available yet" state, with links to sound-capable video models, until a verified audio model exists |
| `/effects` | `/effects` (§4.5.1) | hero + chips + 5-column masonry with hover CTA | own masonry | effects are our MongoDB records |
| `/effects/[slug]` | `/effects/use/<slug>` generator (§4.5.4) + example grid from `/effects/examples/<slug>` (§4.5.2) | 350px form + canvas; proposal: canvas tabs "Examples" (community examples, open in the lightbox) and "History" | `AssetLibraryModal`, `SettingsDialog`, Generate CTA, `TemplateItem`-style record, `UserGenerations` | one route replaces Higgsfield's two; Change → in-canvas picker |
| `/community` | Shots `/community/generations` (§4.6.2) | hero + toolbar (Type + Models filter, search) + 5-column masonry, infinite scroll | own masonry (not `UserGenerations`) | Discovery, Projects, Creators, Contests, Blogs, Originals out of scope |
| `/g/[id]` | shot lightbox `?shot=<uuid>` (§4.6.3) + publication detail `/publications/<uuid>` (§4.6.5) | standalone page (like `/publications/<uuid>`); also opened as an intercepted modal over `/`, `/community` and `/effects/[slug]` | `GenerationDetailModal` layout | supersedes the researcher's `/s/<id>` proposal; adds Recreate, Like, Report |
| `/assets` | `/asset/all` (seen only via the mobile preview, §4.9.2) + generator History controls (§4.9.3) | rail (All / Favorites / Uploaded / per-tool / folders) + day-grouped grid + Filter / View | `StudioSidebar`, `UserGenerations` (grouped), `AssetLibraryModal`, `ScreenEmptyState` | `/library` and `/history` redirect here |
| `/projects/[id]` | `/generate` projects rail (§4.9.4) | sidebar + project-filtered feed + dock | `StudioSidebar`, `MyProjects`, `ProjectCreateModal`, `ProjectActions`, `UserGenerations` | Higgsfield's public project pages are out of scope |
| `/pricing` | `/pricing` desktop (§4.7) | tabs + toggle + plan cards + finder + compare + FAQ | own components, `Dialog` (mobile compare sheet) | one responsive page; Stripe-driven numbers |
| `/account` | nothing observable (signed-in only) | credits, plan, Stripe portal, top-ups, sign out | own | target of the mobile Profile tab and the avatar menu |
| `/login` | `/auth/sign-in` page + auth modal (§4.8) | xl story carousel + 383px form column; full width <768 | `Dialog`, `Input`, `Button` | magic link + verify-request state; consent checkbox on sign-up |

---

## 8. Screenshot index

All 203 PNGs in [`screens/`](screens/) (199 from the research pass + 4 review captures marked "review"). 1440 = 1440×900, 390 = 390×844, 590 = 590×844; `--full` = long-page capture (capped at 5000px desktop, 7000px mobile). PNGs without a `.json`/`.txt` are listed in the header note.

**Audio**
- [audio-1440.png](screens/audio-1440.png): `/audio` Text to Speech tab with disabled Generate and the How it works canvas.
- [audio-1440--full.png](screens/audio-1440--full.png): same, full page.
- [audio-390.png](screens/audio-390.png): `/mobile/audio` full-screen composer sheet, TTS tab.
- [audio-390--full.png](screens/audio-390--full.png): same, full height.
- [audio-advanced-output-format-1440.png](screens/audio-advanced-output-format-1440.png): Output format menu (mp3 / wav / opus).
- [audio-advanced-settings-1440.png](screens/audio-advanced-settings-1440.png): Advanced settings expanded (model controls, Reset).
- [audio-advanced-settings-scrolled-1440.png](screens/audio-advanced-settings-scrolled-1440.png): Advanced settings scrolled to format, sample rate, Save settings.
- [audio-advanced-speed-popover-1440.png](screens/audio-advanced-speed-popover-1440.png): Speed slider popover.
- [audio-create-menu-390.png](screens/audio-create-menu-390.png): mobile "CREATE AUDIO ⌄" tool switcher menu.
- [audio-filters-1440.png](screens/audio-filters-1440.png): canvas Filters menu (Date range, Activity).
- [audio-history-1440.png](screens/audio-history-1440.png): History segment signed out, still showing How it works.
- [audio-model-picker-1440.png](screens/audio-model-picker-1440.png): audio model picker popover.
- [audio-model-picker-390.png](screens/audio-model-picker-390.png): mobile model picker dropping from the top.
- [audio-sheet-closed-390.png](screens/audio-sheet-closed-390.png): blank page after the sheet's × (history back to `about:blank`).
- [audio-sheet-closed-390--full.png](screens/audio-sheet-closed-390--full.png): same, full.
- [audio-translate-1440.png](screens/audio-translate-1440.png): Translate tab.
- [audio-translate-390.png](screens/audio-translate-390.png): mobile Translate tab.
- [audio-translate-language-1440.png](screens/audio-translate-language-1440.png): language picker popover (late cookie notice visible).
- [audio-upload-click-1440.png](screens/audio-upload-click-1440.png): voice library panel (Voices tab) over the canvas.
- [audio-voice-change-1440.png](screens/audio-voice-change-1440.png): Voice Change tab.
- [audio-voice-change-390.png](screens/audio-voice-change-390.png): mobile Voice Change (clip slot first).
- [audio-voice-library-390.png](screens/audio-voice-library-390.png): mobile voice library bottom sheet.
- [audio-voice-library-filter-1440.png](screens/audio-voice-library-filter-1440.png): voice library Filter menu (gender, age).
- [audio-voice-library-uploads-1440.png](screens/audio-voice-library-uploads-1440.png): voice library Uploads tab, empty.

**Auth**
- [auth-login-1440.png](screens/auth-login-1440.png): login modal, xl two-pane.
- [auth-login-hover-1440.png](screens/auth-login-hover-1440.png): OAuth button hover (white border), carousel mid-transition.
- [auth-profile-tab-390.png](screens/auth-profile-tab-390.png): `/auth/sign-in` at 390, reached from the Profile tab.
- [auth-signin-page-1440.png](screens/auth-signin-page-1440.png): `/auth/sign-in` split-screen page.
- [auth-signup-1440.png](screens/auth-signup-1440.png): sign-up modal with the consent checkbox.
- [auth-signup-390.png](screens/auth-signup-390.png): sign-up modal full screen at 390.
- [auth-sso-1440.png](screens/auth-sso-1440.png): `/auth/sso` page.

**Community**
- [community-1440.png](screens/community-1440.png): `/community` Discovery, first viewport (sub-nav, hero carousel).
- [community-1440--full.png](screens/community-1440--full.png): Discovery, full page.
- [community-390.png](screens/community-390.png): Discovery at 390 (tab strip, single hero card).
- [community-390--full.png](screens/community-390--full.png): same, full.
- [community-discovery-projects-1440.png](screens/community-discovery-projects-1440.png): Open projects section (pill tabs, 4-column 16:9 grid).
- [community-project-detail-1440.png](screens/community-project-detail-1440.png): community project page (player, stats strip, related rail).
- [community-shot-comments-1440.png](screens/community-shot-comments-1440.png): shot lightbox, Comments tab.
- [community-shot-detail-1440.png](screens/community-shot-detail-1440.png): shot lightbox, Info tab.
- [community-shot-detail-390.png](screens/community-shot-detail-390.png): mobile vertical shot viewer with action rail.
- [community-shot-detail-390--full.png](screens/community-shot-detail-390--full.png): same, full (snap list).
- [community-shot-download-1440.png](screens/community-shot-download-1440.png): Download dropdown (Result only / Split view).
- [community-shot-more-1440.png](screens/community-shot-more-1440.png): ⋯ More menu.
- [community-shot-recreate-1440.png](screens/community-shot-recreate-1440.png): Recreate result: `/ai/video` with the model preselected.
- [community-shot-share-1440.png](screens/community-shot-share-1440.png): Share dropdown.
- [community-shots-1440.png](screens/community-shots-1440.png): Shots feed hero, toolbar and masonry.
- [community-shots-1440--full.png](screens/community-shots-1440--full.png): Shots, full page.
- [community-shots-390.png](screens/community-shots-390.png): Shots at 390 (2 columns, search + Filters).
- [community-shots-filter-1440.png](screens/community-shots-filter-1440.png): Shots filter menu.
- [community-shots-filter-390.png](screens/community-shots-filter-390.png): mobile merged Filters popover.
- [community-shots-hover-1440.png](screens/community-shots-hover-1440.png): Shots card hover (download, creator pill, like pill).
- [community-shots-models-1440.png](screens/community-shots-models-1440.png): Models submenu with search.
- [community-shots-scroll-1440.png](screens/community-shots-scroll-1440.png): toolbar docked into the sticky sub-nav after scrolling.

**Effects**
- [effects-1440.png](screens/effects-1440.png): `/effects/use` generator, default effect with three input slots.
- [effects-1440--full.png](screens/effects-1440--full.png): same, full.
- [effects-390.png](screens/effects-390.png): mobile effect generator form ("EFFECTS ⌄" bar).
- [effects-390--full.png](screens/effects-390--full.png): same, full.
- [effects-detail-1440.png](screens/effects-detail-1440.png): effect detail page (Back, H1, CTAs, examples).
- [effects-detail-1440--full.png](screens/effects-detail-1440--full.png): same, full example grid.
- [effects-detail-390.png](screens/effects-detail-390.png): effect detail at 390.
- [effects-detail-390--full.png](screens/effects-detail-390--full.png): same, full, with the bottom tab bar.
- [effects-example-item-1440.png](screens/effects-example-item-1440.png): example modal with the Showcase panel.
- [effects-example-item-1440--full.png](screens/effects-example-item-1440--full.png): same, full.
- [effects-example-item-390.png](screens/effects-example-item-390.png): mobile example sheet with dot pager.
- [effects-gallery-1440.png](screens/effects-gallery-1440.png): gallery hero, chips and grid (a right-column tile in hover state).
- [effects-gallery-1440--full.png](screens/effects-gallery-1440--full.png): gallery, full (lower tiles still white/5 skeletons).
- [effects-gallery-390.png](screens/effects-gallery-390.png): gallery at 390.
- [effects-gallery-390--full.png](screens/effects-gallery-390--full.png): same, full.
- [effects-gallery-hover-1440.png](screens/effects-gallery-hover-1440.png): gallery tile hover (scrim, title, CTA).
- [effects-use-history-1440.png](screens/effects-use-history-1440.png): generator History tab signed out (explainer).
- [effects-use-picker-1440.png](screens/effects-use-picker-1440.png): "Change" → in-canvas effect picker.
- [effects-use-picker-hover-1440.png](screens/effects-use-picker-hover-1440.png): picker with the pointer over a card (no overlay).
- [effects-use-picker-390.png](screens/effects-use-picker-390.png): full-screen mobile effect picker.
- [effects-use-prompt-aspect-1440.png](screens/effects-use-prompt-aspect-1440.png): prompt toggle on + Aspect popover.
- [effects-use-resolution-1440.png](screens/effects-use-resolution-1440.png): Resolution ("Quality") popover.

**Studio / History / routes**
- [generate-mygenerations-signedout-1440.png](screens/generate-mygenerations-signedout-1440.png): `/generate` studio shell signed out (projects sidebar, prompt box).
- [history-filter-popover-1440.png](screens/history-filter-popover-1440.png): video History Filter popover.
- [history-tab-signedout-1440.png](screens/history-tab-signedout-1440.png): video History tab signed out.
- [history-tab-signedout-390.png](screens/history-tab-signedout-390.png): same at 390 (toolbar strip clipped).
- [library-tab-signedout-390.png](screens/library-tab-signedout-390.png): mobile Library tab → `/generate` "coming soon" gate.
- [route-asset-1440.png](screens/route-asset-1440.png): `/asset/all` empty state ("Nothing here yet").
- [route-asset-390.png](screens/route-asset-390.png): `/asset/all` at 390, "coming soon" gate.
- [route-asset-mobile-preview-590.png](screens/route-asset-mobile-preview-590.png): the gate's embedded preview of the signed-in library layout.
- [route-assets-1440.png](screens/route-assets-1440.png): `/assets`, same view as `/asset/all`.
- [route-history-1440.png](screens/route-history-1440.png): `/history` 404 page.
- [route-library-1440.png](screens/route-library-1440.png): `/library` → `/generate` studio shell.

**Explore (home) and chrome**
- [home-1440.png](screens/home-1440.png): Explore, first viewport (nav, hero carousel, sign-up block, tool cards).
- [home-1440--full.png](screens/home-1440--full.png): Explore, first 5000px.
- [home-390.png](screens/home-390.png): Explore at 390, first viewport.
- [home-390--full.png](screens/home-390--full.png): Explore at 390, first 7000px.
- [home-cookie-banner-1440.png](screens/home-cookie-banner-1440.png): cookie banner before declining.
- [home-cookie-banner-390.png](screens/home-cookie-banner-390.png): cookie banner at 390.
- [home-feature-card-hover-1440.png](screens/home-feature-card-hover-1440.png): hero card hover (lime title, next arrow).
- [home-feed-tile-hover-1440.png](screens/home-feed-tile-hover-1440.png): feed tile hover (buffering black, Like pill); late cookie banner visible.
- [home-feed-tile-open-1440.png](screens/home-feed-tile-open-1440.png): (review) feed tile click → `/publications/<uuid>` detail, video still loading.
- [footer-cookie-preferences-1440.png](screens/footer-cookie-preferences-1440.png): (review) legal-bar "Cookie Settings" → cookie Preferences dialog (on `/pricing`).
- [home-footer-1440.png](screens/home-footer-1440.png): lime footer + legal bar.
- [home-footer-390.png](screens/home-footer-390.png): footer at 390.
- [home-footer-bottom-390.png](screens/home-footer-bottom-390.png): footer bottom and legal bar at 390.
- [home-login-modal-1440.png](screens/home-login-modal-1440.png): login modal from the header.
- [home-mobile-generate-tap-390.png](screens/home-mobile-generate-tap-390.png): centre Generate tab → `/generate` desktop-only gate.
- [home-nav-audio-dropdown-1440.png](screens/home-nav-audio-dropdown-1440.png): Audio mega-menu.
- [home-nav-hover-1440.png](screens/home-nav-hover-1440.png): nav item hover; Tab focus shows no visible ring.
- [home-nav-image-dropdown-1440.png](screens/home-nav-image-dropdown-1440.png): Image mega-menu.
- [home-nav-language-1440.png](screens/home-nav-language-1440.png): language menu.
- [home-nav-mcp-dropdown-1440.png](screens/home-nav-mcp-dropdown-1440.png): MCP menu.
- [home-nav-video-dropdown-1440.png](screens/home-nav-video-dropdown-1440.png): Video mega-menu.
- [home-preset-card-hover-1440.png](screens/home-preset-card-hover-1440.png): (review) community preset card hover (⋯, Like pill, lime Recreate).
- [home-project-card-hover-1440.png](screens/home-project-card-hover-1440.png): community project card hover.
- [home-section-banners-1440.png](screens/home-section-banners-1440.png): promo banners A and B.
- [home-section-banners-390.png](screens/home-section-banners-390.png): banner A at 390 (top bar scrolled away).
- [home-section-canvas-1440.png](screens/home-section-canvas-1440.png): Canvas banner.
- [home-section-community-presets-1440.png](screens/home-section-community-presets-1440.png): presets masonry with fade + "View all".
- [home-section-explore-more-1440.png](screens/home-section-explore-more-1440.png): "Explore more" chip cloud.
- [home-section-explore-more-390.png](screens/home-section-explore-more-390.png): chip cloud at 390 (round chips).
- [home-section-model-feed-1440.png](screens/home-section-model-feed-1440.png): per-model feed (4 columns).
- [home-section-model-feed-390.png](screens/home-section-model-feed-390.png): per-model feed at 390 (unloaded dark tiles).
- [home-section-photodump-1440.png](screens/home-section-photodump-1440.png): Photodump banner.
- [home-section-projects-1440.png](screens/home-section-projects-1440.png): community projects grid with fade + "Explore community".
- [home-section-projects-390.png](screens/home-section-projects-390.png): projects at 390 (persistent like pills).
- [home-section-supercomputer-1440.png](screens/home-section-supercomputer-1440.png): Supercomputer banner (lime glow).
- [home-signup-modal-390.png](screens/home-signup-modal-390.png): sign-up modal full screen at 390.
- [home-tool-card-hover-1440.png](screens/home-tool-card-hover-1440.png): tool card hover (grow).

**Image**
- [image-1440.png](screens/image-1440.png): `/ai/image` default model, promo bar, empty hero, bottom dock.
- [image-1440--full.png](screens/image-1440--full.png): same, full.
- [image-390.png](screens/image-390.png): image page at 390 (no dock).
- [image-390--full.png](screens/image-390--full.png): same, full.
- [image-aspect-popover-1440.png](screens/image-aspect-popover-1440.png): Aspect menu.
- [image-create-sheet-390.png](screens/image-create-sheet-390.png): despite its name, `/generate` "mobile access coming soon".
- [image-elements-click-1440.png](screens/image-elements-click-1440.png): `@` → auth modal (late cookie notice visible).
- [image-generate-signedout-1440.png](screens/image-generate-signedout-1440.png): signed-out Generate: "In progress" teaser tile.
- [image-generate-signedout-390.png](screens/image-generate-signedout-390.png): mobile Generate → `/generate` gate.
- [image-generate-signedout-later-1440.png](screens/image-generate-signedout-later-1440.png): full-canvas sign-up gate after the teaser.
- [image-model-picker-1440.png](screens/image-model-picker-1440.png): model picker, Featured section.
- [image-model-picker-all-models-1440.png](screens/image-model-picker-all-models-1440.png): model picker, All models section.
- [image-nano-banana-pro-1440.png](screens/image-nano-banana-pro-1440.png): another model's pill set (with "Draw").
- [image-nano-banana-pro-draw-1440.png](screens/image-nano-banana-pro-draw-1440.png): "Draw" → `/ai/video?image-inpaint=true` modal.
- [image-pill-hover-1440.png](screens/image-pill-hover-1440.png): Model pill hover (lime chevron).
- [image-promo-bar-click-1440.png](screens/image-promo-bar-click-1440.png): (review) promo bar click → standard sign-up modal.
- [image-quality-popover-1440.png](screens/image-quality-popover-1440.png): Quality menu.
- [image-references-click-1440.png](screens/image-references-click-1440.png): `+` → auth modal.
- [image-resolution-popover-1440.png](screens/image-resolution-popover-1440.png): Resolution menu.
- [image-soul-v2-1440.png](screens/image-soul-v2-1440.png): Soul 2.0 pills, Character slot, Style card, model-specific empty state.
- [image-soul-v2-style-picker-1440.png](screens/image-soul-v2-style-picker-1440.png): Soul style/moodboard picker panel.
- [image-view-menu-1440.png](screens/image-view-menu-1440.png): View menu (layout, split by date, card size).

**Pricing**
- [pricing-1440.png](screens/pricing-1440.png): pricing top, Annual default.
- [pricing-1440--full.png](screens/pricing-1440--full.png): full page, Annual.
- [pricing-390.png](screens/pricing-390.png): mobile paywall, first viewport.
- [pricing-390--full.png](screens/pricing-390--full.png): mobile paywall, full.
- [pricing-business-1440.png](screens/pricing-business-1440.png): Business tab (seat steppers, Enterprise card).
- [pricing-close-390.png](screens/pricing-close-390.png): after the mobile close: back on `/`.
- [pricing-compare-390.png](screens/pricing-compare-390.png): full-comparison bottom sheet.
- [pricing-compare-expanded-1440.png](screens/pricing-compare-expanded-1440.png): compare table expanded.
- [pricing-compare-scrolled-1440.png](screens/pricing-compare-scrolled-1440.png): compare table scrolled with the sticky header row.
- [pricing-credit-packs-1440.png](screens/pricing-credit-packs-1440.png): FAQ "credit packs" click (no visible effect).
- [pricing-credit-slider-1440.png](screens/pricing-credit-slider-1440.png): credit-tier slider moved (live price update).
- [pricing-faq-open-1440.png](screens/pricing-faq-open-1440.png): FAQ item open.
- [pricing-learnmore-1440.png](screens/pricing-learnmore-1440.png): "Learn more" hover.
- [pricing-monthly-1440.png](screens/pricing-monthly-1440.png): Monthly state (use this for monthly).
- [pricing-monthly-1440--full.png](screens/pricing-monthly-1440--full.png): **re-rendered in the Annual state**; do not use for monthly.
- [pricing-monthly-cards-1440.png](screens/pricing-monthly-cards-1440.png): plan cards in the Monthly state.
- [pricing-plan-finder-1440.png](screens/pricing-plan-finder-1440.png): plan finder.
- [pricing-showmore-390.png](screens/pricing-showmore-390.png): mobile card expanded ("Show less"), fixed close still pinned.

**Video**
- [video-1440.png](screens/video-1440.png): Create Video, Seedance 2.5 default panel + How it works canvas.
- [video-1440--full.png](screens/video-1440--full.png): same, full.
- [video-390.png](screens/video-390.png): video page at 390 (form hidden, canvas only).
- [video-390--full.png](screens/video-390--full.png): same, full.
- [video-480p-high-cost-1440.png](screens/video-480p-high-cost-1440.png): 480p + High bitrate cost.
- [video-480p-standard-cost-1440.png](screens/video-480p-standard-cost-1440.png): 480p + Standard bitrate cost (unchanged).
- [video-add-references-click-1440.png](screens/video-add-references-click-1440.png): "Add references" → asset picker (Uploads tab).
- [video-aspect-popover-1440.png](screens/video-aspect-popover-1440.png): Aspect popover.
- [video-assets-elements-tab-1440.png](screens/video-assets-elements-tab-1440.png): asset picker Elements tab, empty.
- [video-audio-off-1440.png](screens/video-audio-off-1440.png): Audio chip Off (cost unchanged).
- [video-bitrate-popover-1440.png](screens/video-bitrate-popover-1440.png): Bitrate popover (720p cost visible).
- [video-duration-10s-cost-1440.png](screens/video-duration-10s-cost-1440.png): 10s duration cost.
- [video-duration-30s-cost-1440.png](screens/video-duration-30s-cost-1440.png): 30s duration cost.
- [video-duration-popover-1440.png](screens/video-duration-popover-1440.png): Duration slider popover.
- [video-edit-tool-edit-1440.png](screens/video-edit-tool-edit-1440.png): Edit Video tool panel (no cost until a video is added).
- [video-elements-popover-1440.png](screens/video-elements-popover-1440.png): "@ Elements" chip → picker Elements tab.
- [video-extend-direction-1440.png](screens/video-extend-direction-1440.png): Extend Direction popover.
- [video-extend-subtab-1440.png](screens/video-extend-subtab-1440.png): Extend Video sub-tab panel.
- [video-history-filter-1440.png](screens/video-history-filter-1440.png): History Filter popover.
- [video-history-signedout-1440.png](screens/video-history-signedout-1440.png): History tab signed out (Filter, View).
- [video-history-signedout-390.png](screens/video-history-signedout-390.png): History at 390 (Filter/View overflow).
- [video-history-view-1440.png](screens/video-history-view-1440.png): History View popover (List / Grid / Masonry, card size).
- [video-hover-states-1440.png](screens/video-hover-states-1440.png): panel tile hover states.
- [video-kling3-1440.png](screens/video-kling3-1440.png): Kling 3.0 General panel (frames, multi-shot, compact chips).
- [video-kling3-duration-chip-1440.png](screens/video-kling3-duration-chip-1440.png): Kling duration chip popover (opens above).
- [video-kling3-resolution-chip-1440.png](screens/video-kling3-resolution-chip-1440.png): Kling resolution chip popover.
- [video-kling3-selected-1440.png](screens/video-kling3-selected-1440.png): Kling named preset panel (upload tile, aspect tiles, old/new cost).
- [video-mobile-generate-tap-390.png](screens/video-mobile-generate-tap-390.png): centre Generate tab → `/generate` gate.
- [video-model-dropdown-1440.png](screens/video-model-dropdown-1440.png): model dropdown, Featured.
- [video-model-dropdown-allmodels-1440.png](screens/video-model-dropdown-allmodels-1440.png): model dropdown, All models families.
- [video-model-picker-1440.png](screens/video-model-picker-1440.png): "Change" → in-canvas preset picker (family tabs).
- [video-model-picker-kling3-1440.png](screens/video-model-picker-kling3-1440.png): preset picker on the Kling 3.0 tab (8 cards).
- [video-nomodel-1440.png](screens/video-nomodel-1440.png): `/ai/video` rewritten to `?model=seedance_2_5`.
- [video-quality-popover-1440.png](screens/video-quality-popover-1440.png): Quality popover (column scrolled ~46px).
- [video-scrolled-390.png](screens/video-scrolled-390.png): 390 after a scroll attempt (nothing scrolls).
- [video-tab-edit-1440.png](screens/video-tab-edit-1440.png): Edit Video tab (tool list, media-error banner, showcase carousel).
- [video-tab-motion-1440.png](screens/video-tab-motion-1440.png): Motion Control tab.
- [video-tab-motion-advanced-1440.png](screens/video-tab-motion-advanced-1440.png): Motion Control with Advanced settings open + library canvas.
- [video-upload-file-signedout-1440.png](screens/video-upload-file-signedout-1440.png): Upload file tile signed out (OS chooser, no gate).
- [video-veo31-1440.png](screens/video-veo31-1440.png): Veo 3.1 panel (Frames | Ingredients, multi-shot row).

---

## 9. Gaps: not observable, and how we source it

| Gap | Why it was not observed | How Artifix sources it |
|---|---|---|
| Signed-in header (avatar, credits, account menu) | signed out | original design in the pill style (§3.8) |
| Own History feed with real items; generating, failed, nsfw and canceled tiles | signed out; nothing submitted | template `UserGenerations`, `GenerationTile`, `lib/studio/use-runs.ts` status mapping |
| Lightbox for the user's own generations | signed out (the two public variants are captured: §4.6.3, §4.6.5) | template `GenerationDetailModal` |
| Asset library with real uploads, selection, upload progress and errors | signed out | template `AssetLibraryModal` (+ R2 upload ticket) |
| Signed-in Assets page | only seen as a preview image inside the mobile gate | [route-asset-mobile-preview-590](screens/route-asset-mobile-preview-590.png) for layout + `StudioSidebar` + grouped `UserGenerations` |
| Projects: create, rename, delete, project view | signed out | template `StudioSidebar`, `MyProjects`, `project-dialogs.tsx` |
| Generate on Video and Effects; real submit flow; Cancel; insufficient credits | capture rules forbade submitting | template `StudioPromptBox` (Cancel / Cancelling…, `disabledReason`, alert line); "buy credits" prompt replacing the template key dialog ([template-notes.md §7](template-notes.md)) |
| Email step after Continue (code or link) | nothing typed | Auth.js verify-request page in the auth column |
| Checkout, billing, credit packs, current-plan state | signed-in only | Stripe Checkout + Customer Portal; our own `/account` design |
| Profile / account page | signed-in only | our own design (`/account`) |
| Mobile generation for image and video | Higgsfield ships none (gate) | `/mobile/audio` sheet pattern + template prompt box stacking below 640px |
| Mobile Profile and Community tabs when signed in | signed out | `/account`; Community only if v1 has a public feed |
| Model search results and empty search | not exercised | our own "No models match" row |
| Visible focus styles | live relies on an invisible browser default | 2px lime ring (`--ring` = lime-500) with offset |
| Like, comment, follow, favourite interactions | not clicked | own MongoDB collections; optimistic UI |
| Cookie Preferences dialog contents | **resolved in review**: captured ([footer-cookie-preferences-1440](screens/footer-cookie-preferences-1440.png), §3.5) | own consent manager copying the category-card pattern |
| Promo bar dismissal persistence | not verified | localStorage per browser |
| Toasts / network-error UI | never shown (the live site ships react-toastify; vars are on `:root`) | template `role=alert` line + our own toast |
| Audio result tile and player | no audio output observed; template ignores audio | new component if Audio ships |
| Community empty feed, empty comments | public content always present | `ScreenEmptyState` |
| Exact blue accent values (TOP blue variant, BEST VALUE, Business badge) | gradients are not in the outlines; only approximate PNG samples (§2.1) | Quanta brand-blue / `--hf-gradient-badge-blue`, or our own accent |
| Compact header variant | **resolved in review**: 36px app header with 24px r8 controls, measured in five outlines (§3.1) | build both densities: marketing 52px for `/` and `/pricing`, compact 36px for app pages |
| Higgsfield's signed-out gate on Video/Effects Generate | not clicked (capture rules forbid submitting a generation; only the image Generate was clicked in the research pass) | our rule: auth modal before any server call |
| Auth modal md size (560×700) and the 768–1279 layouts in general | only 1440 and 390 were captured; md values come from class names | verify at 1024 before building the md breakpoint |