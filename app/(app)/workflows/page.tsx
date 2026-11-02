import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { WORKFLOW_LIBRARY, workflowHref } from "@/lib/engines/workflow-library"
import { getViewer } from "@/lib/site/server"

export const metadata: Metadata = { title: "ComfyUI workflows" }

/**
 * /workflows (decision 13.165): the free engine's ComfyUI workflow library,
 * one card per workflow with what it does, how to use it, the models it
 * loads and its maker's credit and licence. Signed-in only (proxy.ts
 * redirects; this page checks the session itself). The installer already
 * puts these files in ComfyUI's workflows\Artifix folder; the download
 * buttons are for anyone who set ComfyUI up another way.
 */
export default async function WorkflowsPage() {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Fworkflows")

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-4 py-6 md:py-10">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
          ComfyUI workflows
        </h1>
        <p className="text-q-body-md-regular text-q-text-secondary">
          Ready-made workflows for the{" "}
          <Link href="/engine" className="underline underline-offset-2">
            free engine
          </Link>
          . The Windows installer already adds them to ComfyUI (Workflows →
          Artifix). To add one by hand, download it and drag the file onto the
          ComfyUI canvas.
        </p>
      </header>

      <ul className="flex flex-col gap-4">
        {WORKFLOW_LIBRARY.map((w) => (
          <li
            key={w.id}
            className="flex flex-col gap-3 rounded-xl border border-q-border p-4 md:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="text-lg font-semibold">{w.title}</h2>
                <p className="text-q-text-secondary">{w.summary}</p>
              </div>
              <a
                href={workflowHref(w.file)}
                download
                className="shrink-0 rounded-md bg-q-fill-primary px-3 py-2 text-sm font-medium text-q-on-primary"
              >
                Download
              </a>
            </div>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-q-text-secondary">
              {w.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <dl className="grid gap-1 text-sm text-q-text-secondary md:grid-cols-[120px_1fr]">
              <dt className="font-medium text-q-text-primary">Models</dt>
              <dd className="break-words">{w.models.join(", ")}</dd>
              {w.addOns.length > 0 && (
                <>
                  <dt className="font-medium text-q-text-primary">Add-ons</dt>
                  <dd>{w.addOns.join(", ")}</dd>
                </>
              )}
              <dt className="font-medium text-q-text-primary">Credit</dt>
              <dd>{w.credit}</dd>
              <dt className="font-medium text-q-text-primary">Licence</dt>
              <dd>
                {w.licence}
                {w.licenceFile && (
                  <>
                    {" "}
                    <a
                      href={workflowHref(w.licenceFile)}
                      className="underline underline-offset-2"
                    >
                      Read the licence
                    </a>
                  </>
                )}
              </dd>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  )
}
