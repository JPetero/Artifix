/**
 * Effect prompt templates (decision 6.14). Pure, safe on client and server.
 *
 * Convention: a template holds at most one `{subject}` slot, the part the
 * user writes ("a ceramic mug on a marble counter"). The generator shows the
 * template with the slot left for the user and sends
 * `applyPromptTemplate(template, subject)`. A template without the slot is
 * a complete prompt (an effect that works on the attached media alone); text
 * the user adds is then appended as an extra direction.
 */

export const SUBJECT_SLOT = "{subject}"

export function hasSubjectSlot(template: string): boolean {
  return template.includes(SUBJECT_SLOT)
}

/** Templates must not repeat the slot or carry other `{…}` placeholders. */
export function templateProblem(template: string): string | null {
  if (!template.trim()) return "The prompt template is empty."
  const slots = template.split(SUBJECT_SLOT).length - 1
  if (slots > 1) return "Use the {subject} slot at most once."
  const other = template.replaceAll(SUBJECT_SLOT, "").match(/\{[^}]*\}/)
  if (other) return `Unknown placeholder ${other[0]}.`
  return null
}

/**
 * The prompt to send. With a slot, the subject replaces it; an empty subject
 * falls back to `fallback` (the preset's subject hint), else "the subject".
 * Without a slot, a non-empty subject is appended after the template.
 */
export function applyPromptTemplate(
  template: string,
  subject: string,
  fallback?: string
): string {
  const text = subject.replace(/\s+/g, " ").trim()
  if (hasSubjectSlot(template)) {
    const value = text || fallback?.trim() || "the subject"
    return template.replace(SUBJECT_SLOT, value).trim()
  }
  if (!text) return template.trim()
  const base = template.trim().replace(/[.\s]+$/, "")
  return `${base}. ${text}`
}

/** The template split around its slot, for showing the slot inline. */
export function splitTemplate(template: string): {
  before: string
  after: string
  hasSlot: boolean
} {
  const at = template.indexOf(SUBJECT_SLOT)
  if (at < 0) return { before: template, after: "", hasSlot: false }
  return {
    before: template.slice(0, at),
    after: template.slice(at + SUBJECT_SLOT.length),
    hasSlot: true,
  }
}
