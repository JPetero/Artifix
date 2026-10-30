# Video Studio test checklist

For the owner, to test what was built in decisions 13.93–13.139. Work top to bottom: part A needs only a browser; part B needs the Artifix engine on your PC (or RunPod/Colab). Note anything that does not match "You should see", with the film's link.

## Setup

1. Sign in on the production site (preview URLs fail Google sign-in; see 13.83 notes).
2. Make a Cast character and a Cast location with at least one picture each.
3. Make a new film (Video Studio → New film), 9:16.
4. For part B: run the **latest** Artifix installer (it adds the new nodes, BiRefNet, onnxruntime and FFmpeg pieces), start the engine, choose **Your PC** in the film's engine panel and press **Test connection**.

## A · In the browser (no engine)

| # | Do this | You should see |
|---|---|---|
| A1 | Start the empty film from a **template**, or **Or copy one of your films**, or **Or from a script** | Clips filled in; copying another film brings its scenes but no videos |
| A2 | Make two clips' videos (Artifix cloud) | Both on the timeline with **filmstrips** of their frames |
| A3 | Press **Add the shot between clips 1 and 2** | A 3 s clip appears between them, same character |
| A4 | Timeline: set clip 1's transition to **Slide**, **Zoom**, **Whip pan** in turn, play across the cut | The first picture moves out as the second comes in |
| A5 | Clip panel: **Speed** 2× then 0.5× | The clip plays faster/slower and its bar gets shorter/longer at once |
| A6 | Clip panel: **Clip sound** slider, then **Mute** | Its sound gets quieter, then silent |
| A7 | Put the playhead inside a clip, press **Freeze frame** (or **F**) | A 2 s still of that moment appears there; the clip is split around it |
| A8 | Press **?** or **Shortcuts** | The list; Space plays, S splits, ←/→ move a frame |
| A9 | **Record your voice** on a clip, speak, stop, **Use this take** | Your voice plays over that clip |
| A10 | **Captions from narration**, then **Word-by-word captions** | Captions follow the voice; word by word lights the spoken word |
| A11 | Caption editor: **Entrance** Pop/Fade/Rise, **Colour**, **Font** | Each shows in the preview |
| A12 | **Caption style** row: TikTok bold, Karaoke, Cinematic, News | Every caption restyles at once; Ctrl+Z undoes |
| A13 | Film settings: **Logo**, pick a PNG, try each corner | Logo on every frame; on a TikTok film it stays clear of the buttons |
| A14 | **Picture in picture**: add a video at the playhead, make it a circle | A round video in the corner from the playhead for 3 s; a pink bar on the tracks |
| A15 | **Cut to the beat** with music | Cuts move onto beats (also on a 2× clip) |
| A16 | Export: Size **720p** and **1080p**, **Export film**, then **Save to library** | A file that plays with everything above; Firefox makes WebM with a length |
| A17 | Reload the page | Filmstrips appear at once (kept in the browser) |
| A18 | Open **Video Studio** (the films list) | Cards with each film's first frame, "N of M clips made", a progress bar and the edited date |
| A19 | In a film, press **Duplicate** | A "Copy of …" film opens with everything in it; the original is unchanged |
| A20 | **Music mix**: Fade in 2 s, Fade out 3 s, play from the start and near the end | The music rises at the start and falls away at the end |
| A21 | Timeline: **Title card**, type a title, Night, **Opening** | A 3 s coloured card first with the title popping in; captions and picture in picture still line up with their clips |
| A22 | **Title card** again with **Closing** | A card after the last clip with its title |

## B · With your PC engine

| # | Do this | You should see |
|---|---|---|
| B1 | **Test connection** | Your GPU, then a ✓ list: upscale, slow motion, export, backgrounds, reframe, stabilise, reverse, captions |
| B2 | Clip tools: **Upscale to 1080p** | A sharper clip replaces it (and lands in the library) |
| B3 | **Slow motion (2×)** | Twice as long, smooth, no sound |
| B4 | **Reframe to 9:16** on a wide (16:9) clip | Fills the frame, following the person |
| B5 | **Stabilize** on shaky footage | Steadier, slightly zoomed |
| B6 | **Reverse**, then **Boomerang** | Backwards; forward-then-back at twice the length |
| B7 | **Replace background** → The clip's place / Green screen / Blur | The person on the new background, sound kept |
| B8 | Cast member: **Remove background** on a picture | A transparent PNG added beside it |
| B9 | **Captions from speech** (needs the Clipper part of the installer) | Word-by-word captions of what is said |
| B10 | Export: **Full quality on your PC**, Size **4K** | Progress, then an MP4 that matches the preview: transitions, captions with entrances, logo, picture in picture, ducked music |
| B11 | Turn a tool's pack off (or use an old engine), press the refresh in **Clip tools** | That tool greyed out with what is missing |

## Known limits

- Rounded and Bold condensed caption fonts depend on the fonts on your computer.
- CPU-only engines are slow for backgrounds and reframing (every third/twelfth frame is analysed to compensate).
- Nothing in part B has been run on a real GPU yet; part A's preview was checked in a headless browser.
