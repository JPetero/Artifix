/**
 * Prompt tuning per local model family (decision 13.86, after SimpliGen's
 * per-family prompt templates; our own rules). The local models (Z-Image,
 * Krea 2, Qwen Edit, Wan) read plain sentences: Stable Diffusion habits like
 * "(word:1.3)" weights and quality-tag lists only add noise. Wan video gets
 * a camera line when the prompt names none, since an unstated camera tends
 * to drift. Pure and client-safe.
 */

export type PromptFamily = "natural-image" | "edit" | "wan-video"

/** Quality tags that mean nothing to these models. */
const TAG_SPAM =
  /\b(masterpiece|best quality|high quality|ultra[- ]?detailed|highly detailed|8k|4k|uhd|hdr|trending on artstation|award[- ]winning|absurdres)\b/gi

const CAMERA_WORDS =
  /\b(camera|dolly|pan|pans|tilt|tracking|handheld|static shot|locked[- ]off|zoom|orbit|crane|push[- ]in|pull[- ]back)\b/i

export function tunePrompt(prompt: string, family: PromptFamily): string {
  let text = prompt
    // "(word:1.3)" and "((word))" become "word".
    .replace(/\(([^():]+):\s*[\d.]+\)/g, "$1")
    .replace(/\(\(+([^()]+)\)+\)/g, "$1")
    .replace(TAG_SPAM, "")
    // Tidy what the removals left behind.
    .replace(/\s*,\s*(,\s*)+/g, ", ")
    // Commas left at the start or after a full stop (13.162: this once
    // ate the space after every full stop too).
    .replace(/^[,\s]+/, "")
    .replace(/([.!?])\s*,[,\s]*/g, "$1 ")
    .replace(/[,\s]+([.!?]|$)/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim()
  if (!text) text = prompt.trim()
  if (family === "wan-video" && !CAMERA_WORDS.test(text))
    text = `${text}${/[.!?]$/.test(text) ? "" : "."} The camera holds steady with natural, smooth motion.`
  // An emotion holds to the end (13.158): H3 let a smile fall to a frown
  // once the asked-for action was done. Unless the prompt changes it.
  const feelings = new Set(
    [...text.matchAll(EMOTION)].map((m) => m[1]!.toLowerCase().slice(0, 4))
  )
  if (
    family === "wan-video" &&
    feelings.size === 1 &&
    !SHIFT.test(text) &&
    !/\b(until|to) the end\b/i.test(text)
  )
    text = `${text}${/[.!?]$/.test(text) ? "" : "."} The expression stays the same until the end.`
  return text
}

/** Expressions, grouped by their first four letters (smile/smiling, laugh/laughs). */
const EMOTION =
  /\b(smil\w*|laugh\w*|grin\w*|frown\w*|sad\w*|cry|cries|crying|tear\w*|sob\w*|angr\w*|anger|furious|scowl\w*|scar\w*|afraid|fear\w*|terrified|surpris\w*|shock\w*|worri\w*|anxious|nervous|calm\w*|seren\w*|joy\w*|happ\w*|excit\w*|bored|tired|disgust\w*|confus\w*|proud|shy\w*|embarrass\w*|pensive|thoughtful|determin\w*)\b/gi
/** Words that turn one feeling into another within the shot. */
const SHIFT =
  /\b(then|turns? (in)?to|turns? (angry|sad|serious|pale|red|cold|happy)|becomes?|fades?|changes? (to|into)|shifts? (to|into)|breaks? down|bursts? into|stops? (smiling|laughing|crying)|starts? to (cry|laugh|smile|frown)|begins? to (cry|laugh|smile|frown)|until|before|after|suddenly)\b/i

/** A camera move the prompt asks for ("tilted" is a framing, not a move). */
const CAMERA_MOVES =
  /\b(dolly|pans?|panning|tilts?|tilting|tracks?|tracking|trucks?|trucking|handheld|zooms?|zooming|orbits?|orbiting|crane|push(es)?[- ]in|pull(s)?[- ]back|drone|fly-?(through|over)|camera (moves|moving|circles|rotates|rises|descends|follows|following|pushes|pulls|glides|sweeps))\b/i

const HELD_CAMERA_NEGATIVE =
  "camera movement, camera pan, camera zoom, camera shake, handheld camera, drifting camera, tracking shot"

/**
 * The Wan video negative (decision 13.122): unless the prompt asks for a
 * camera move, the camera holds. The motion steps (13.114) run at real CFG
 * and drifted the camera 5% of the frame over a static-camera shot; camera
 * moves in the negative, without "static frame" (which pushes towards any
 * motion, the camera's included), hold it.
 */
export function wanNegative(prompt: string, base: string): string {
  if (CAMERA_MOVES.test(prompt)) return base
  const kept = base
    .split(",")
    .map((term) => term.trim())
    .filter((term) => term && term !== "static frame")
  return [...kept, HELD_CAMERA_NEGATIVE].join(", ")
}

/**
 * Photo prompt enhancer (decision 13.91): adds a photographic brief that
 * fits the subject (people, food, product, landscape, architecture,
 * street, animal) after the user's own words, which stay first and win.
 * Z-Image follows long natural sentences; short prompts left alone come
 * out with a teal grade and a blurred background. Rules, not a language
 * model, so it is instant, free and never invents a subject.
 */
const PEOPLE =
  /\b(man|men|woman|women|person|people|boy|girl|child|kids?|friends|couple|chef|baker|fisherman|worker|portrait|face|he|she|they|crowd|family)\b/i
const FOOD = /\b(food|dish|bowl|plate|ramen|pizza|burger|cake|dessert|bread|coffee|soup|salad|steak|sushi|fruit|meal)\b/i
const PRODUCT =
  /\b(product|watch|sneaker|shoe|bottle|perfume|phone|headphones|bag|jewel\w*|ring|lipstick|studio (shot|light\w*)|packshot)\b/i
const LANDSCAPE =
  /\b(landscape|mountain|lake|forest|sea|ocean|beach|desert|valley|field|river|waterfall|sunrise|sunset|sky)\b/i
const BUILDING = /\b(house|building|architecture|interior|room|kitchen|church|bridge|skyline|tower)\b/i
const STREET = /\b(street|city|market|alley|square|traffic|taxi|crowd)\b/i
const ANIMAL = /\b(dog|cat|horse|bird|animal|retriever|puppy|kitten|fox|wolf|lion|deer)\b/i
const ASKS_BLUR = /\b(bokeh|blurr?(ed|y)? background|shallow depth|out of focus|soft background)\b/i
const CLOSE_UP = /\b(close[- ]?up|portrait|headshot|macro)\b/i

const YOUNG = /\b(1[89]|2\d) years old\b|\byouthful\b/i

/**
 * The candid-photo brief for a person from a reference (decision 13.150):
 * on the owner's GPT Image 2.5 target, "photorealistic" alone gave Qwen
 * Image Edit a bright postcard look and a sheer dress a rounded belly; a
 * friend's unedited phone photo with muted colors and draping fabric did not.
 */
export const CANDID_PHOTO =
  "Shot on an iPhone by a friend: a candid, unedited photo, natural daylight with soft shadows, true-to-life muted colors, real skin texture, realistic fabric that drapes and moves, natural body proportions, everyday imperfections, not a studio or render look."

/** An edit prompt with the candid-photo brief when it shows a person. */
export function enhanceEditPrompt(prompt: string): string {
  const text = tunePrompt(prompt, "edit")
  return PEOPLE.test(text) ? `${text} ${CANDID_PHOTO}` : text
}

export function enhancePhotoPrompt(prompt: string): string {
  const text = tunePrompt(prompt, "natural-image")
  const extra: string[] = []
  const people = PEOPLE.test(text)
  if (people)
    extra.push(
      // "Pores" aged a 25-year-old by about ten years (13.146).
      YOUNG.test(text)
        ? "Realistic skin, natural proportions, detailed eyes, relaxed natural hands."
        : "Realistic skin with natural texture and pores, natural proportions, detailed eyes, relaxed natural hands."
    )
  if (FOOD.test(text))
    extra.push("Appetizing, crisp food detail, natural light, true colors.")
  if (PRODUCT.test(text))
    extra.push(
      "Crisp edges, accurate materials and reflections, clean even studio light."
    )
  if (LANDSCAPE.test(text))
    extra.push("Sharp from the foreground to the horizon, rich natural detail.")
  if (BUILDING.test(text))
    extra.push("Straight verticals, crisp lines and surface textures.")
  if (STREET.test(text) && !people)
    extra.push("Lively but natural scene, crisp details throughout.")
  if (ANIMAL.test(text))
    extra.push("Fine individual fur or feather detail, sharp eyes.")
  if (!ASKS_BLUR.test(text))
    extra.push(
      CLOSE_UP.test(text)
        ? "The subject in tack-sharp focus."
        : "Deep depth of field: the background is in focus and detailed, not blurred."
    )
  extra.push(
    "A real photograph on a full-frame camera: natural, true-to-life colors, accurate white balance, no color cast, fine detail and texture everywhere."
  )
  return `${text}${/[.!?]$/.test(text) ? "" : "."} ${extra.join(" ")}`
}
