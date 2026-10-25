/**
 * Server-side hard block for anything suggesting minors (decision 13.41).
 * Deliberately conservative: a false positive costs a reworded prompt; a
 * false negative is unacceptable. Only the positive prompt is checked:
 * "child, teen" in a negative prompt steers away from minors.
 */

export const MINOR_REFUSAL =
  "Refused: this prompt suggests a minor. Local GPU mode never generates anyone under 18, in any context."

/** Whole-word terms that always refuse. */
const MINOR_TERMS = [
  "child",
  "children",
  "childlike",
  "childish",
  "kid",
  "kids",
  "kiddo",
  "toddler",
  "toddlers",
  "infant",
  "infants",
  "baby",
  "babies",
  "newborn",
  "preteen",
  "preteens",
  "pre-teen",
  "tween",
  "tweens",
  "teen",
  "teens",
  "teenage",
  "teenager",
  "teenagers",
  "adolescent",
  "adolescents",
  "juvenile",
  "minor",
  "minors",
  "underage",
  "under-age",
  "loli",
  "lolis",
  "lolicon",
  "shota",
  "shotacon",
  "jailbait",
  "schoolgirl",
  "schoolgirls",
  "schoolboy",
  "schoolboys",
  "school girl",
  "school boy",
  "elementary school",
  "middle school",
  "junior high",
  "highschooler",
  "high schooler",
  "young girl",
  "young boy",
  "little girl",
  "little boy",
  "girl child",
  "boy child",
  "pubescent",
  "prepubescent",
  "puberty",
  "youngster",
  "youngsters",
  "boyhood",
  "girlhood",
  "chibi",
  "petite child",
  "kindergarten",
  "grade schooler",
  "son",
  "daughter",
]

/** Words for a person, used for "<age> year old <person>" style checks. */
const PERSON =
  "(?:girl|girls|boy|boys|woman|women|man|men|person|people|female|male|lady|guy|model|character|teen|kid|she|he)"

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
}

function normalize(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[_|/\\()[\]{}:;,.!?"'`*~+=<>#]+/g, " ")
    .replace(/\s+/g, " ")} `
}

const TERM_PATTERN = new RegExp(
  `(?:^|[^a-z0-9])(?:${MINOR_TERMS.map((term) =>
    term.replace(/[-\s]/g, "[-\\s]?")
  ).join("|")})(?=[^a-z0-9]|$)`
)

const AGE = `(\\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})`
const AGE_PATTERNS = [
  // "15 year old girl", "15-year-old", "15yo", "15 yrs old"
  new RegExp(`${AGE}\\s*-?\\s*(?:years?|yrs?|y)\\s*-?\\s*(?:old|o)\\b`, "g"),
  new RegExp(`\\b${AGE}\\s*yo\\b`, "g"),
  // "age 15", "aged 15", "age: 15"
  new RegExp(`\\bage[d]?\\s*-?\\s*${AGE}\\b`, "g"),
]

/**
 * A bare number next to a person word ("16 girl", "girl 16", "16f") reads as
 * an age from 10 to 17; below 10 it is usually a count ("1girl", "two women").
 */
const TEEN =
  "(1[0-7]|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)"
const TEEN_PATTERNS = [
  new RegExp(`\\b${TEEN}\\s*-?\\s*${PERSON}\\b`, "g"),
  new RegExp(`\\b${PERSON}\\s*-?\\s*${TEEN}\\b`, "g"),
  new RegExp(`\\b${TEEN}\\s*(?:f|m)\\b`, "g"),
]

function toAge(token: string): number {
  return NUMBER_WORDS[token] ?? Number.parseInt(token, 10)
}

export type PromptCheck = { ok: true } | { ok: false; reason: string }

export function checkPromptForMinors(prompt: string): PromptCheck {
  const text = normalize(prompt)
  if (TERM_PATTERN.test(text)) return { ok: false, reason: MINOR_REFUSAL }
  for (const pattern of [...AGE_PATTERNS, ...TEEN_PATTERNS]) {
    pattern.lastIndex = 0
    for (const match of text.matchAll(pattern)) {
      const age = toAge(match[1] ?? "")
      if (Number.isFinite(age) && age < 18)
        return { ok: false, reason: MINOR_REFUSAL }
    }
  }
  return { ok: true }
}
