import type { GuideContent } from "./tool-guide"

/**
 * The guide text for each local tool, in plain language. Numbers are what
 * the tools measured on an RTX 4060 (8 GB) with 16 GB RAM (docs/local-gpu.md
 * §11); slower PCs take longer, and the setup panel says so.
 */

export const IMAGE_GUIDE: GuideContent = {
  id: "local-gpu",
  title: "How to make images (start here)",
  intro:
    "This studio draws images on your own graphics card: no credits, no tokens. Quality comes first: every image gets a second sharpening pass for faces and eyes, so one takes a few minutes on an RTX 4060. Slower PCs give the same result, just later; more RAM or VRAM only makes it faster.",
  steps: [
    {
      title: "Start the engine",
      body: 'Double-click start-comfyui.bat in your AI folder and leave its window open. The Connection panel below turns green ("Connected").',
    },
    {
      title: "Pick what to make",
      body: '"SDXL text to image" makes a new picture from words. "Image to image" restyles a photo you upload. "Face reference" keeps the same face across pictures (AI-made faces, or with written consent).',
    },
    {
      title: "Describe the picture",
      body: "Write who or what, what they wear, where they are, the light and the camera. Short and concrete beats long and vague. Put things you never want in the negative prompt.",
    },
    {
      title: "Use the right size",
      body: "1024×1024 for square, 832×1216 for portrait (Instagram, TikTok covers), 1216×832 for landscape. Other sizes make SDXL repeat bodies or faces.",
    },
    {
      title: "Queue it and wait",
      body: "Press Queue job. The result appears under Queue and results; open it full size to check hands and eyes.",
    },
    {
      title: "Keep the good ones consistent",
      body: "When you love an image, note its seed and reuse it with small prompt changes for variations. For the same character every time, save a Character preset (model, face, base prompt and seed together).",
    },
  ],
  tips: [
    "Use the RealVisXL model for people: it is trained for real photos. Plain SDXL looks waxy.",
    "Keep CFG at 4–5 and steps around 30; higher CFG is what makes skin plastic.",
    'Write it like a real photo, not "beautiful": "RAW photo, natural skin texture with visible pores, film grain, Kodak Portra 400, 50mm, natural window light".',
    "Imperfect is real: flyaway hairs, slight asymmetry, everyday clothes, a lived-in room.",
    'Name the camera and light: "85mm photo, soft window light, shallow depth of field".',
    "Upscale the keepers with the tiled upscale workflow to 2K or 4K.",
    "Close games and video apps while generating so the graphics card is free.",
  ],
  examples: [
    {
      label: "Portrait (prompt)",
      text: "RAW photo of a fictional 27-year-old woman with wavy copper hair and freckles, cream knit sweater, sitting by a café window, candid half smile, natural skin texture with visible pores, flyaway hairs, soft morning light, shot on Kodak Portra 400, 50mm, shallow depth of field, film grain",
    },
    {
      label: "Negative prompt (already the default)",
      text: "plastic skin, airbrushed, waxy, smooth skin, doll, cgi, 3d render, illustration, painting, cartoon, oversaturated, hdr, beauty filter, blurry, watermark, text, deformed hands, extra fingers, distorted face",
    },
    {
      label: "Product shot (prompt)",
      text: "studio product photo of a matte black water bottle on a marble pedestal, soft gradient background, rim light, high detail, commercial photography",
    },
  ],
}

export const CLIPPER_GUIDE: GuideContent = {
  id: "clipper",
  title: "How to make clips (start here)",
  intro:
    "Give the clipper one long video with speech; it finds the best moments, cuts them to vertical 9:16 and burns in word-by-word captions. It uses the most accurate speech model, so a 2-minute video takes a few minutes; slower PCs give the same captions, just later.",
  steps: [
    {
      title: "Add the video",
      body: "Upload an MP4, MOV or WebM, or paste a Google Drive or Dropbox share link. YouTube, TikTok and Instagram links are refused: download your own copy first.",
    },
    {
      title: "Confirm the rights",
      body: "Tick the box only for videos you own or a creator asked you to clip (for example a Whop clipping campaign).",
    },
    {
      title: "Choose clip length",
      body: "20–60 seconds suits TikTok, Reels and Shorts. Ask for more clips than you need; you pick the best.",
    },
    {
      title: "Find clips",
      body: "The clipper transcribes the speech and ranks moments by their hook. Read each title and reason, and adjust the in and out times if a sentence is cut.",
    },
    {
      title: "Style and render",
      body: "Pick a caption style (Bold is the safe choice), the platform's safe zone, 9:16 crop, then Render. Download each clip or the ZIP with titles and hashtags.",
    },
  ],
  tips: [
    "Clear speech gives the best captions: podcasts, talking heads, interviews.",
    "Clips that open with a strong first sentence (a question, a number, a bold claim) score highest.",
    "Use the safe zone of the platform you post on so captions never sit under the buttons.",
  ],
}

export const MOVIE_GUIDE: GuideContent = {
  id: "movies",
  title: "How to make a movie (start here)",
  intro:
    "The movie creator turns an idea into short scenes, renders each on your graphics card, then adds narration, music and captions. Quality comes first: every shot uses Wan 2.2 with 50 steps and is upscaled to 1080p, about 55 minutes per 5-second shot on an RTX 4060. Slower PCs give the same result, just later, so long movies are overnight jobs.",
  steps: [
    {
      title: "Write the idea",
      body: "One or two sentences that describe what we see, in order. Name the main character the same way every time.",
    },
    {
      title: "Start short",
      body: "Set the length to 0.25–0.5 minutes (3–6 shots) for your first movies. Long movies are best left running overnight.",
    },
    {
      title: "Plan scenes and edit them",
      body: "Press Plan scenes, then read every scene: each prompt should describe one simple shot (subject, action, place, light). Delete or reorder scenes freely.",
    },
    {
      title: "Add a voice and music",
      body: "Tick Narration and pick a voice (Kristin, John, Joe or Cori). For music, put a track you have rights to in the music folder shown in Setup.",
    },
    {
      title: "Generate and wait",
      body: "Tick the disclaimer and press Generate movie. Shots render one by one; Stop keeps the finished ones and Resume continues later. The MP4 appears when it is done.",
    },
  ],
  tips: [
    'Pick "Wan 2.2 5B, 720p, best quality": it is far less "AI-looking" than Wan 2.1.',
    'Describe it like real footage: "handheld documentary shot, natural light, 35mm film look, subtle camera shake".',
    "Simple camera moves (slow push-in, slow pan) look best; fast action blurs.",
    "Repeat the same description of your character in every scene to reduce drift.",
    "Keep last-frame continuation on: each shot starts where the last one ended.",
    "Close other apps during video; with 16 GB RAM the PC shares memory with the GPU.",
  ],
  examples: [
    {
      label: "Idea",
      text: "A lighthouse keeper climbs the stairs at dusk and lights the great lamp. The beam sweeps across a calm sea as night falls.",
    },
    {
      label: "Style",
      text: "cinematic, warm dusk light, soft film grain, slow camera moves",
    },
  ],
}
