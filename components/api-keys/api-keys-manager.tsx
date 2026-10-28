"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { Check, Copy, KeyRound, TriangleAlert } from "lucide-react"

import {
  Badge,
  EmptyState,
  FIELD,
  FOCUS,
  formatDateTime,
  Panel,
  PILL,
  PRIMARY,
} from "@/components/admin/admin-ui"
import {
  createApiKey,
  revokeApiKey,
  setApiKeyCap,
} from "@/lib/api-keys/actions"
import {
  KEY_NAME_MAX,
  MAX_ACTIVE_KEYS,
  MAX_MONTHLY_CAP,
  validateKeyName,
  validateMonthlyCap,
} from "@/lib/api-keys/rules"
import type { ApiKeyRecord } from "@/lib/api-keys/types"

/**
 * /account/api-keys (decision 13.73): create a key (shown once, with Copy),
 * set or clear its monthly credit cap, see when it was last used, and
 * revoke it after a confirmation. The server checks the session and
 * ownership on every action.
 */
export function ApiKeysManager({ initial }: { initial: ApiKeyRecord[] }) {
  const [keys, setKeys] = useState(initial)
  const [created, setCreated] = useState<{ name: string; key: string } | null>(
    null
  )
  const active = keys.filter((key) => !key.revokedAt)
  const full = active.length >= MAX_ACTIVE_KEYS

  const replace = (record: ApiKeyRecord) =>
    setKeys((current) => {
      const next = current.map((key) => (key.id === record.id ? record : key))
      return [
        ...next.filter((key) => !key.revokedAt),
        ...next.filter((key) => key.revokedAt),
      ]
    })

  return (
    <div className="flex flex-col gap-4">
      {created ? (
        <NewKeyNotice
          name={created.name}
          value={created.key}
          onDone={() => setCreated(null)}
        />
      ) : null}
      <Panel title="New key">
        {full ? (
          <p className="text-sm leading-5 text-muted-foreground">
            You have {MAX_ACTIVE_KEYS} active keys, the most one account can
            keep. Revoke one to make another.
          </p>
        ) : (
          <CreateKeyForm
            onCreated={(record, key) => {
              setKeys((current) => [record, ...current])
              setCreated({ name: record.name, key })
            }}
          />
        )}
      </Panel>
      <Panel title="Your keys">
        {keys.length === 0 ? (
          <EmptyState>
            No API keys yet. Create one above, then follow the{" "}
            <Link
              href="/developers"
              className={`text-primary underline-offset-4 hover:underline ${FOCUS}`}
            >
              setup guide
            </Link>
            .
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {keys.map((key) => (
              <KeyRow key={key.id} record={key} onChange={replace} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}

function NewKeyNotice({
  name,
  value,
  onDone,
}: {
  name: string
  value: string
  onDone: () => void
}) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle")
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied("copied")
    } catch {
      setCopied("failed")
    }
  }
  return (
    <section
      aria-labelledby="new-key-title"
      className="flex flex-col gap-3 rounded-2xl border border-[#f5b94a]/40 bg-[#f5b94a]/[0.06] p-4 md:p-5"
    >
      <h2
        id="new-key-title"
        className="flex items-center gap-2 font-heading text-lg leading-6 font-bold uppercase"
      >
        <TriangleAlert aria-hidden className="size-5 text-[#f5b94a]" />
        Copy your key now
      </h2>
      <p className="text-sm leading-5 text-muted-foreground">
        This is the only time we show the key &ldquo;{name}&rdquo;. We keep only
        a fingerprint of it, so it can&apos;t be shown again. If you lose it,
        revoke it and create a new one. Anyone with this key can spend your
        credits: keep it out of shared files and screenshots.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 rounded-[10px] border border-white/[0.08] bg-black/40 px-3 py-2 font-mono text-[13px] leading-5 break-all select-all">
          {value}
        </code>
        <button type="button" className={PRIMARY} onClick={copy}>
          {copied === "copied" ? (
            <Check aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
          {copied === "copied" ? "Copied" : "Copy key"}
        </button>
        <button type="button" className={PILL} onClick={onDone}>
          I saved it
        </button>
      </div>
      <p role="status" className="text-xs leading-4 text-muted-foreground">
        {copied === "failed"
          ? "Couldn't copy automatically. Select the key and copy it."
          : copied === "copied"
            ? "Copied to the clipboard."
            : ""}
      </p>
    </section>
  )
}

function CreateKeyForm({
  onCreated,
}: {
  onCreated: (record: ApiKeyRecord, key: string) => void
}) {
  const [pending, start] = useTransition()
  const [name, setName] = useState("")
  const [cap, setCap] = useState("")
  const [error, setError] = useState<string | null>(null)
  const nameCheck = validateKeyName(name)
  const capCheck = validateMonthlyCap(cap)
  const hint =
    name.length > 0 && !nameCheck.ok
      ? nameCheck.error
      : !capCheck.ok
        ? capCheck.error
        : null

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!nameCheck.ok || !capCheck.ok) return
    start(async () => {
      setError(null)
      const result = await createApiKey({
        name: nameCheck.value,
        monthlyCreditCap: capCheck.value,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setName("")
      setCap("")
      onCreated(result.data.record, result.data.key)
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Name
          <input
            className={FIELD}
            value={name}
            maxLength={KEY_NAME_MAX}
            placeholder="Claude Code on my laptop"
            autoComplete="off"
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Monthly credit cap (optional)
          <input
            className={FIELD}
            value={cap}
            inputMode="numeric"
            placeholder="No cap"
            onChange={(event) =>
              setCap(event.target.value.replace(/[^\d]/g, "").slice(0, 7))
            }
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className={PRIMARY}
          disabled={pending || !nameCheck.ok || !capCheck.ok}
        >
          <KeyRound aria-hidden className="size-4" />
          {pending ? "Creating…" : "Create key"}
        </button>
        {error || hint ? (
          <span
            role={error ? "alert" : undefined}
            className="text-xs leading-4 text-[#ff8a8a]"
          >
            {error ?? hint}
          </span>
        ) : (
          <span className="text-xs leading-4 text-muted-foreground">
            The cap limits what this key&apos;s generations may cost per
            calendar month (UTC), up to{" "}
            {MAX_MONTHLY_CAP.toLocaleString("en-US")}.
          </span>
        )}
      </div>
    </form>
  )
}

function KeyRow({
  record,
  onChange,
}: {
  record: ApiKeyRecord
  onChange: (record: ApiKeyRecord) => void
}) {
  const [pending, start] = useTransition()
  const [confirmRevoke, setConfirmRevoke] = useState(false)
  const [editingCap, setEditingCap] = useState(false)
  const [cap, setCap] = useState(
    record.monthlyCreditCap === null ? "" : String(record.monthlyCreditCap)
  )
  const [error, setError] = useState<string | null>(null)
  const revoked = Boolean(record.revokedAt)
  const capCheck = validateMonthlyCap(cap)

  const revoke = () =>
    start(async () => {
      setError(null)
      const result = await revokeApiKey({ id: record.id })
      setConfirmRevoke(false)
      if (!result.ok) {
        setError(result.error)
        return
      }
      onChange(result.data)
    })

  const saveCap = () => {
    if (!capCheck.ok) return
    start(async () => {
      setError(null)
      const result = await setApiKeyCap({
        id: record.id,
        monthlyCreditCap: capCheck.value,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setEditingCap(false)
      onChange(result.data)
    })
  }

  const capText =
    record.monthlyCreditCap === null
      ? `No cap · ${record.spentThisMonth} credits this month`
      : `${record.spentThisMonth} of ${record.monthlyCreditCap} credits this month`

  return (
    <li className="flex flex-col gap-2 rounded-xl bg-white/[0.03] p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate font-semibold">{record.name}</span>
            {revoked ? <Badge tone="bad">Revoked</Badge> : null}
          </span>
          <span className="truncate font-mono text-[13px] text-muted-foreground">
            {record.prefix}…
          </span>
        </div>
        {!revoked ? (
          <span className="flex flex-wrap items-center gap-2">
            {confirmRevoke ? (
              <>
                <span className="text-xs leading-4 text-muted-foreground">
                  Revoke? Assistants using it stop working at once.
                </span>
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={pending}
                  onClick={revoke}
                >
                  {pending ? "Revoking…" : "Revoke"}
                </button>
                <button
                  type="button"
                  className={PILL}
                  disabled={pending}
                  onClick={() => setConfirmRevoke(false)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={PILL}
                  disabled={pending}
                  onClick={() => {
                    setEditingCap((open) => !open)
                    setError(null)
                  }}
                  aria-expanded={editingCap}
                >
                  {editingCap ? "Close" : "Set cap"}
                </button>
                <button
                  type="button"
                  className={PILL}
                  disabled={pending}
                  onClick={() => setConfirmRevoke(true)}
                >
                  Revoke
                </button>
              </>
            )}
          </span>
        ) : null}
      </div>
      <dl className="grid grid-cols-1 gap-1 text-[13px] leading-5 text-muted-foreground sm:grid-cols-3">
        <div>
          <dt className="sr-only">Created</dt>
          <dd>Created {formatDateTime(record.createdAt)}</dd>
        </div>
        <div>
          <dt className="sr-only">Last used</dt>
          <dd>
            {record.lastUsedAt
              ? `Last used ${formatDateTime(record.lastUsedAt)}`
              : "Never used"}
          </dd>
        </div>
        <div>
          <dt className="sr-only">Monthly spend</dt>
          <dd>
            {revoked ? `Revoked ${formatDateTime(record.revokedAt)}` : capText}
          </dd>
        </div>
      </dl>
      {editingCap && !revoked ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            saveCap()
          }}
        >
          <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
            Monthly credit cap
            <input
              className={FIELD}
              value={cap}
              inputMode="numeric"
              placeholder="No cap"
              onChange={(event) =>
                setCap(event.target.value.replace(/[^\d]/g, "").slice(0, 7))
              }
            />
          </label>
          <button
            type="submit"
            className={PRIMARY}
            disabled={pending || !capCheck.ok}
          >
            {pending ? "Saving…" : cap === "" ? "Remove cap" : "Save cap"}
          </button>
        </form>
      ) : null}
      {error || (editingCap && !capCheck.ok) ? (
        <p role="alert" className="text-xs leading-4 text-[#ff8a8a]">
          {error ?? (!capCheck.ok ? capCheck.error : null)}
        </p>
      ) : null}
    </li>
  )
}
