/* eslint-disable @next/next/no-img-element -- reported media is served from our storage; no image proxy. */
import type { Metadata } from "next"
import Link from "next/link"

import { ActionButton } from "@/components/admin/action-button"
import {
  Badge,
  EmptyState,
  FOCUS,
  formatDateTime,
  PageHeader,
  Panel,
  statusTone,
} from "@/components/admin/admin-ui"
import { moderateGeneration } from "@/lib/admin/actions"
import { requireSupportPage } from "@/lib/admin/page-guard"
import { listReportGroups } from "@/lib/admin/reads"
import { REPORT_REASON_LABELS } from "@/lib/community/rules"
import type { ReportReason } from "@/lib/db/schemas"

export const metadata: Metadata = { title: "Admin · Moderation" }

function reasonLabel(reason: string): string {
  return REPORT_REASON_LABELS[reason as ReportReason] ?? reason
}

/**
 * /admin/moderation: open Community reports grouped by generation, most
 * recently reported first. Unpublish takes the item off Community and
 * closes its reports; Dismiss closes them and keeps it public.
 */
export default async function AdminModerationPage() {
  await requireSupportPage()
  const groups = await listReportGroups()
  return (
    <>
      <PageHeader
        title="Moderation"
        description={`${groups.length} reported ${groups.length === 1 ? "generation" : "generations"} waiting.`}
      />
      {groups.length === 0 ? (
        <EmptyState>No open reports.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {groups.map((group) => {
            const media = group.generation?.media ?? null
            return (
              <li key={group.generationId}>
                <Panel
                  title={`${group.count} ${group.count === 1 ? "report" : "reports"}`}
                  id={`report-${group.generationId}`}
                  action={
                    <span className="flex flex-wrap items-center gap-2">
                      <ActionButton
                        primary
                        action={moderateGeneration.bind(null, {
                          generationId: group.generationId,
                          action: "unpublish",
                        })}
                        confirm="Take it off Community?"
                        pendingLabel="Unpublishing…"
                      >
                        Unpublish
                      </ActionButton>
                      <ActionButton
                        action={moderateGeneration.bind(null, {
                          generationId: group.generationId,
                          action: "dismiss",
                        })}
                        pendingLabel="Dismissing…"
                      >
                        Dismiss
                      </ActionButton>
                    </span>
                  }
                >
                  <div className="flex flex-col gap-4 sm:flex-row">
                    <div className="flex aspect-square w-full max-w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/[0.04]">
                      {media?.kind === "image" ? (
                        <img
                          src={media.url}
                          alt="Reported media"
                          className="size-full object-cover"
                          loading="lazy"
                        />
                      ) : media?.kind === "video" ? (
                        <video
                          src={media.url}
                          className="size-full object-cover"
                          muted
                          playsInline
                          controls
                          preload="metadata"
                        />
                      ) : (
                        <span className="px-2 text-center text-xs leading-4 text-muted-foreground">
                          No media
                        </span>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm leading-5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {group.reasons.map((item) => (
                          <Badge key={item.reason} tone="warn">
                            {reasonLabel(item.reason)}
                            {item.count > 1 ? ` ×${item.count}` : ""}
                          </Badge>
                        ))}
                        {group.generation ? (
                          <>
                            <Badge tone={statusTone(group.generation.status)}>
                              {group.generation.status}
                            </Badge>
                            {group.generation.isPublic ? (
                              <Badge tone="info">Public</Badge>
                            ) : (
                              <Badge>Not public</Badge>
                            )}
                            {group.generation.deleted ? (
                              <Badge>Deleted</Badge>
                            ) : null}
                          </>
                        ) : (
                          <Badge>Generation gone</Badge>
                        )}
                      </div>
                      {group.generation ? (
                        <p className="text-[13px] text-muted-foreground">
                          {group.generation.modelLabel} ·{" "}
                          {group.generation.promptPreview || "No prompt"}
                        </p>
                      ) : null}
                      {group.notes.length > 0 ? (
                        <ul className="flex flex-col gap-1">
                          {group.notes.map((note, index) => (
                            <li
                              key={index}
                              className="rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[13px]"
                            >
                              “{note}”
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <p className="text-xs leading-4 text-muted-foreground">
                        Owner:{" "}
                        {group.ownerId ? (
                          <Link
                            href={`/admin/users/${group.ownerId}`}
                            className={`hover:underline ${FOCUS}`}
                          >
                            {group.ownerEmail ?? group.ownerId}
                          </Link>
                        ) : (
                          "unknown"
                        )}{" "}
                        · last report {formatDateTime(group.lastAt)}
                        {group.generation?.isPublic ? (
                          <>
                            {" "}
                            ·{" "}
                            <Link
                              href={`/g/${group.generationId}`}
                              className={`hover:underline ${FOCUS}`}
                            >
                              Public page
                            </Link>
                          </>
                        ) : null}
                      </p>
                    </div>
                  </div>
                </Panel>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
