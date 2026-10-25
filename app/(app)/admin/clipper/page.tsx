import type { Metadata } from "next"

import { Panel } from "@/components/admin/admin-ui"
import { ClipperStudio } from "@/components/admin/clipper-studio"
import { requireAdminPage } from "@/lib/admin/page-guard"
import {
  CLIPPER_PRODUCTION_MESSAGE,
  clipperAvailability,
  RIGHTS_STATEMENT,
} from "@/lib/clipper/config"
import { BLOCKED_SOURCE_MESSAGE } from "@/lib/clipper/source"

export const metadata: Metadata = { title: "Clipper · Admin" }

/**
 * /admin/clipper (decision 13.42): the admin-local AI clipper. Admin
 * (two-factor verified) only and off in production builds. Transcribes
 * with faster-whisper and renders with ffmpeg on this machine; sources and
 * clips stay on this machine's disk. 0 credits.
 */
export default async function ClipperPage() {
  await requireAdminPage()
  const availability = clipperAvailability()
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Clipper</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          One long video into ranked short vertical clips with word-by-word
          captions. Local and free: faster-whisper and ffmpeg on this machine
          pick and cut the clips. Nothing goes to a paid API unless
          LOCAL_TOOLS_PAID_APIS=1 (then only the transcript text, to OpenAI).
        </p>
      </div>
      {availability.ok ? (
        <ClipperStudio
          rights={RIGHTS_STATEMENT}
          blocked={BLOCKED_SOURCE_MESSAGE}
        />
      ) : (
        <Panel title="Not available">
          <p className="text-sm">{CLIPPER_PRODUCTION_MESSAGE}</p>
        </Panel>
      )}
    </div>
  )
}
