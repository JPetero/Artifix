/**
 * The ComfyUI workflow library (decision 13.165): clean, licensed workflows
 * for the free engine. The files are served from public/engine/workflows/;
 * the signed-in /workflows page lists them with a download button each, and
 * the Windows installer copies them into ComfyUI's workflows\Artifix folder.
 * Only workflows we wrote, or whose licence allows sharing them, are listed
 * here; the models they load come from their makers through the installer.
 * Client-safe: no secrets.
 */

export const WORKFLOW_PATH = "/engine/workflows"

export interface LibraryWorkflow {
  id: string
  title: string
  /** File name under public/engine/workflows/. */
  file: string
  summary: string
  /** What to do in ComfyUI after opening it, in order. */
  steps: string[]
  /** Model files it loads; the installer downloads each one. */
  models: string[]
  /** ComfyUI add-ons it needs beyond the core. */
  addOns: string[]
  credit: string
  licence: string
  licenceFile?: string
}

export const WORKFLOW_LIBRARY: LibraryWorkflow[] = [
  {
    id: "krea2-picture",
    title: "Krea 2 picture",
    file: "krea2-picture.json",
    summary:
      "Text to picture with Krea 2 Turbo: a short prompt in, a realistic photo out in about a minute on an 8 GB card.",
    steps: [
      "Write your prompt in the CLIP Text Encode box.",
      "Set the size in Empty Latent Image (832 × 1216 is a portrait).",
      "Press Run. The picture is saved to ComfyUI's output folder.",
    ],
    models: [
      "krea2_turbo_fp8_scaled.safetensors",
      "qwen3vl_4b_fp8_scaled.safetensors",
      "qwen_image_vae.safetensors",
    ],
    addOns: [],
    credit: "Artifix",
    licence: "Free to use. Krea 2 itself is under the Krea 2 Community License.",
  },
  {
    id: "krea2-identity-edit",
    title: "Krea 2 Identity Edit (keep the face)",
    file: "krea2-identity-edit.json",
    summary:
      "Puts the person from one photo into a new scene, outfit or pose while keeping their face. Best with one change per run.",
    steps: [
      "Load a clear, front-facing photo in the first Load Image box.",
      "Write one change as an instruction, e.g. “Change her outfit to a red summer dress.”",
      "Pick a size in Resolution Selector, then press Run.",
      "Face drifting? Raise ref_boost. Change ignored? Lower it.",
    ],
    models: [
      "krea2_turbo_fp8_scaled.safetensors",
      "qwen3vl_4b_fp8_scaled.safetensors",
      "qwen_image_vae.safetensors",
      "krea2_identity_edit_v1_2.safetensors",
    ],
    addOns: ["comfyui-krea2edit"],
    credit: "Workflow and nodes by Lars Bouaraba (comfyui-krea2edit, Apache 2.0)",
    licence:
      "Nodes: Apache 2.0. The identity LoRA (v1.2) is a Krea 2 derivative under the Krea 2 Community License.",
    licenceFile: "KREA2-IDENTITY-EDIT-LICENSE.pdf",
  },
]

export function workflowHref(file: string): string {
  return `${WORKFLOW_PATH}/${file}`
}
