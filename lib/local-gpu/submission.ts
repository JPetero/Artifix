import { checkPromptForMinors } from "./prompt-filter"
import { WORKFLOWS, type WorkflowId } from "./workflows"

/**
 * Submission checks, server-side (decision 13.41): the minor-term hard
 * block on every prompt, an image where the workflow needs one, and the
 * per-upload attestation for every face/reference image.
 */

export const ATTESTATION_STATEMENT =
  "This face is AI-generated, or I have the person's written consent."

export const ATTESTATION_REQUIRED =
  "Confirm the attestation for the uploaded image: the face is AI-generated, or you have the person's written consent."

export type Attestation = {
  statement: string
  acceptedAt: string
  adminId: string
  /** The local copy of the upload the attestation covers. */
  upload: string
}

export function validateSubmission(input: {
  workflow: WorkflowId
  prompts: string[]
  hasImage: boolean
  attested: boolean
}): string | null {
  for (const prompt of input.prompts) {
    const check = checkPromptForMinors(prompt)
    if (!check.ok) return check.reason
  }
  if (!input.prompts.some((p) => p.trim())) return "Enter a prompt."
  const spec = WORKFLOWS[input.workflow]
  if (spec.imageKey && !input.hasImage)
    return "This workflow needs an image upload."
  if (input.hasImage && !input.attested) return ATTESTATION_REQUIRED
  return null
}

export function attestationRecord(
  adminId: string,
  upload: string,
  now: Date = new Date()
): Attestation {
  return {
    statement: ATTESTATION_STATEMENT,
    acceptedAt: now.toISOString(),
    adminId,
    upload,
  }
}
