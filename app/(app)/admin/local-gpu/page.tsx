import type { Metadata } from "next"

import { Panel } from "@/components/admin/admin-ui"
import { VoiceStudio } from "@/components/admin/voice-studio"
import {
  LocalGpuStudio,
  type StudioWorkflow,
} from "@/components/admin/local-gpu-studio"
import { requireAdminPage } from "@/lib/admin/page-guard"
import { localGpuAccess } from "@/lib/local-gpu/server"
import { ATTESTATION_STATEMENT } from "@/lib/local-gpu/submission"
import { WORKFLOW_IDS, WORKFLOWS } from "@/lib/local-gpu/workflows"

export const metadata: Metadata = { title: "Local GPU · Admin" }

/**
 * /admin/local-gpu (decision 13.41): the admin-only ComfyUI studio. Admin
 * (two-factor verified) only; off in production builds and without
 * LOCAL_GPU_URL. Everything stays on this machine's disk.
 */
export default async function LocalGpuPage() {
  await requireAdminPage()
  // Admin + 2FA, LOCAL_GPU_URL, and the owner lock when installed (13.66).
  const access = await localGpuAccess()
  const workflows: StudioWorkflow[] = WORKFLOW_IDS.map((id) => {
    const spec = WORKFLOWS[id]
    return {
      id,
      label: spec.label,
      output: spec.output,
      modelSource: spec.modelSource,
      needsImage: Boolean(spec.imageKey),
      defaults: spec.defaults,
      architecture: spec.architecture,
    }
  })
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Local GPU</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Generates on your own GPU or a rented GPU server through ComfyUI.
          Admin runs cost 0 credits. Prompts, uploads and outputs stay on this
          machine&apos;s disk: no publish, share or cloud export from this mode.
        </p>
      </div>
      <Panel title="Rules">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>
            Prohibited: real people without their written consent, and public
            figures in any case.
          </li>
          <li>
            Prohibited: anyone under 18 or anything suggesting a minor. Such
            prompts are refused.
          </li>
          <li>
            Every face or reference upload needs the attestation: &ldquo;
            {ATTESTATION_STATEMENT}&rdquo;
          </li>
          <li>
            Outputs are labeled AI-generated in their metadata; a visible corner
            label is optional. Disclose AI content where the platform you post
            on asks for it.
          </li>
        </ul>
      </Panel>
      {access.ok ? (
        <>
          <LocalGpuStudio
            workflows={workflows}
            attestation={ATTESTATION_STATEMENT}
          />
          <VoiceStudio attestation={ATTESTATION_STATEMENT} />
        </>
      ) : (
        <Panel title="Not available">
          <p className="text-sm">{access.message}</p>
        </Panel>
      )}
    </div>
  )
}
