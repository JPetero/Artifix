"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Plus, X } from "lucide-react"

import { Input } from "@/components/ui/input"
import { overrideModelPrice } from "@/lib/admin/actions"
import { RULE_TYPE_LABELS, parseWhen, whenLabel } from "@/lib/admin/format"
import type { PricingRuleInput } from "@/lib/db/schemas"

import { FIELD, PILL, PRIMARY } from "./admin-ui"

/**
 * The constrained price-rule form for one workflow (or the model's default
 * rule) on /admin/models/[id]. Each rule type shows only its own fields;
 * the server validates the result with the `model_pricing` schema and
 * checks that every setting it names belongs to the model.
 */

type RuleType = PricingRuleInput["type"]
type Row = { when: string; value: string }

const TYPES = Object.keys(RULE_TYPE_LABELS) as RuleType[]

const RATE_UNIT: Record<RuleType, string> = {
  per_second: "USD per generated second",
  per_image: "USD per image",
  per_source_second: "USD per source second",
  seedance_tokens: "USD per 1,000 video tokens",
  flat: "USD per job",
  per_character: "USD per 1,000 prompt characters",
  token_reserve: "USD per 1M tokens",
}

/** A starting point when an admin switches a rule to a token reserve. */
const TOKEN_RESERVE_TEMPLATE: PricingRuleInput = {
  type: "token_reserve",
  usdPerMillion: {
    textInput: 5,
    imageInput: 8,
    imageOutput: 30,
    textOutput: 30,
  },
  outputPatches: { low: 16, medium: 24, high: 48 },
  qualitySetting: "quality",
  sizeSetting: "size",
  inputImageTokens: 8000,
  inputImageRoles: ["reference"],
  textTokensPerChar: 3,
  textTokensOverhead: 64,
  outputTextTokens: 128,
}

function rowsOf(rule: PricingRuleInput): Row[] {
  if (rule.type === "flat") return [{ when: "", value: String(rule.usd) }]
  if (rule.type === "token_reserve") return [{ when: "", value: "" }]
  return rule.rates.map((rate) => ({
    when: Object.keys(rate.when ?? {}).length ? whenLabel(rate.when) : "",
    value: String(rate.usd),
  }))
}

function pixelRowsOf(rule: PricingRuleInput): Row[] {
  if (rule.type !== "seedance_tokens") return []
  return (rule.pixels ?? []).map((pixels) => ({
    when: Object.keys(pixels.when ?? {}).length ? whenLabel(pixels.when) : "",
    value: String(pixels.value),
  }))
}

function rolesOf(rule: PricingRuleInput, fallback: string[]): string[] {
  if (rule.type === "per_source_second")
    return [...(rule.sourceRoles ?? fallback)]
  if (rule.type === "seedance_tokens") return [...(rule.inputRoles ?? fallback)]
  return fallback
}

export function PriceRuleEditor({
  modelId,
  workflowId,
  initialRule,
  settingKeys,
  roles,
}: {
  modelId: string
  workflowId: string | null
  initialRule: PricingRuleInput
  settingKeys: string[]
  roles: string[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [type, setType] = useState<RuleType>(initialRule.type)
  const [rows, setRows] = useState<Row[]>(rowsOf(initialRule))
  const [pixelRows, setPixelRows] = useState<Row[]>(pixelRowsOf(initialRule))
  const [durationSetting, setDurationSetting] = useState(
    initialRule.type === "per_second" || initialRule.type === "seedance_tokens"
      ? (initialRule.durationSetting ?? "duration")
      : "duration"
  )
  const [countSetting, setCountSetting] = useState(
    initialRule.type === "per_image" ? (initialRule.countSetting ?? "") : ""
  )
  const [mediaRoles, setMediaRoles] = useState<string[]>(
    rolesOf(
      initialRule,
      initialRule.type === "seedance_tokens" ? ["source", "video"] : ["source"]
    )
  )
  const [minSource, setMinSource] = useState(
    initialRule.type === "per_source_second"
      ? String(initialRule.minSourceSeconds ?? "")
      : ""
  )
  const [maxSource, setMaxSource] = useState(
    initialRule.type === "per_source_second"
      ? String(initialRule.maxSourceSeconds ?? "")
      : ""
  )
  const [fps, setFps] = useState(
    initialRule.type === "seedance_tokens"
      ? String(initialRule.fps ?? 24)
      : "24"
  )
  const [divisor, setDivisor] = useState(
    initialRule.type === "seedance_tokens"
      ? String(initialRule.divisor ?? 1024)
      : "1024"
  )
  const [outputFromSource, setOutputFromSource] = useState(
    initialRule.type === "seedance_tokens" &&
      Boolean(initialRule.outputFromSource)
  )
  // Token reserves (decision 13.36) are edited as JSON; the server checks
  // the result against the model_pricing schema.
  const [reserveJson, setReserveJson] = useState(
    JSON.stringify(
      initialRule.type === "token_reserve"
        ? initialRule
        : TOKEN_RESERVE_TEMPLATE,
      null,
      2
    )
  )
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)

  const build = (): PricingRuleInput | string => {
    if (type === "token_reserve") {
      try {
        const parsed = JSON.parse(reserveJson) as PricingRuleInput
        return parsed.type === "token_reserve"
          ? parsed
          : 'The JSON needs "type": "token_reserve".'
      } catch {
        return "The token reserve is not valid JSON."
      }
    }
    const rates: {
      when: Record<string, string | number | boolean>
      usd: number
    }[] = []
    for (const row of rows) {
      const when = parseWhen(row.when)
      if ("error" in when && typeof when.error === "string") return when.error
      const usd = Number(row.value)
      if (row.value.trim() === "" || !Number.isFinite(usd) || usd < 0)
        return "Every rate needs a USD amount of 0 or more."
      rates.push({
        when: when as Record<string, string | number | boolean>,
        usd,
      })
    }
    if (rates.length === 0) return "Add at least one rate."
    if (type === "flat") return { type, usd: rates[0]!.usd }
    if (type === "per_second") return { type, rates, durationSetting }
    if (type === "per_character") return { type, rates }
    if (type === "per_image")
      return { type, rates, ...(countSetting ? { countSetting } : {}) }
    if (type === "per_source_second") {
      if (mediaRoles.length === 0)
        return "Pick at least one billed source role."
      return {
        type,
        rates,
        sourceRoles: mediaRoles as ("source" | "video")[],
        ...(minSource ? { minSourceSeconds: Number(minSource) } : {}),
        ...(maxSource ? { maxSourceSeconds: Number(maxSource) } : {}),
      }
    }
    const pixels: {
      when: Record<string, string | number | boolean>
      value: number
    }[] = []
    for (const row of pixelRows) {
      const when = parseWhen(row.when)
      if ("error" in when && typeof when.error === "string") return when.error
      const value = Number(row.value)
      if (!Number.isInteger(value) || value <= 0)
        return "Output pixels must be whole numbers above 0."
      pixels.push({
        when: when as Record<string, string | number | boolean>,
        value,
      })
    }
    return {
      type,
      rates,
      durationSetting,
      fps: Number(fps),
      divisor: Number(divisor),
      ...(pixels.length ? { pixels } : {}),
      inputRoles: mediaRoles as ("source" | "video")[],
      ...(outputFromSource ? { outputFromSource: true } : {}),
    }
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const rule = build()
    if (typeof rule === "string") {
      setMessage({ tone: "error", text: rule })
      return
    }
    start(async () => {
      setMessage(null)
      const result = await overrideModelPrice({ modelId, workflowId, rule })
      if (!result.ok) {
        setMessage({ tone: "error", text: result.error })
        return
      }
      const from = result.data.from
      setMessage({
        tone: "ok",
        text: from
          ? `Saved. The model now starts at ${from.credits} credits ($${from.usd}).`
          : "Saved. This configuration has no price, so the model stays unavailable.",
      })
      router.refresh()
    })
  }

  const updateRow = (
    setter: React.Dispatch<React.SetStateAction<Row[]>>,
    index: number,
    patch: Partial<Row>
  ) =>
    setter((current) =>
      current.map((row, n) => (n === index ? { ...row, ...patch } : row))
    )

  const label =
    "flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground"
  const listId = `settings-${modelId}-${workflowId ?? "default"}`

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 pt-3">
      <datalist id={listId}>
        {settingKeys.map((key) => (
          <option key={key} value={key} />
        ))}
      </datalist>
      <label className={label}>
        Rule type
        <select
          className={FIELD}
          value={type}
          onChange={(event) => {
            const next = event.target.value as RuleType
            setType(next)
            if (next === "flat") setRows((current) => current.slice(0, 1))
            if (next === "seedance_tokens")
              setMediaRoles(
                ["source", "video"].filter((role) => roles.includes(role))
              )
            if (next === "per_source_second")
              setMediaRoles(roles.includes("source") ? ["source"] : [])
          }}
        >
          {TYPES.map((item) => (
            <option key={item} value={item}>
              {RULE_TYPE_LABELS[item]}
            </option>
          ))}
        </select>
      </label>

      {type === "token_reserve" ? (
        <label className={label}>
          Token reserve (JSON): {RATE_UNIT.token_reserve}, output patches per
          quality, and the bounds for prompt, input image and text output
          tokens.
          <textarea
            className={`${FIELD} min-h-64 font-mono text-xs`}
            spellCheck={false}
            value={reserveJson}
            onChange={(event) => setReserveJson(event.target.value)}
          />
        </label>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] leading-5 text-muted-foreground">
            {type === "flat"
              ? RATE_UNIT.flat
              : `Rates (${RATE_UNIT[type]}). The first row whose settings all match wins; leave settings empty for the fallback.`}
          </legend>
          {rows.map((row, index) => (
            <div key={index} className="flex flex-wrap items-center gap-2">
              {type === "flat" ? null : (
                <Input
                  className="min-w-48 flex-1"
                  aria-label={`Rate ${index + 1} settings`}
                  placeholder="resolution=1080p, duration=5"
                  list={listId}
                  value={row.when}
                  onChange={(event) =>
                    updateRow(setRows, index, { when: event.target.value })
                  }
                />
              )}
              <Input
                className="w-32"
                aria-label={`Rate ${index + 1} USD`}
                inputMode="decimal"
                placeholder="0.05"
                value={row.value}
                onChange={(event) =>
                  updateRow(setRows, index, { value: event.target.value })
                }
              />
              {type !== "flat" && rows.length > 1 ? (
                <button
                  type="button"
                  className={PILL}
                  aria-label={`Remove rate ${index + 1}`}
                  onClick={() =>
                    setRows((current) => current.filter((_, n) => n !== index))
                  }
                >
                  <X aria-hidden className="size-4" />
                </button>
              ) : null}
            </div>
          ))}
          {type === "flat" ? null : (
            <button
              type="button"
              className={`${PILL} self-start`}
              onClick={() =>
                setRows((current) => [...current, { when: "", value: "" }])
              }
            >
              <Plus aria-hidden className="size-4" /> Add rate
            </button>
          )}
        </fieldset>
      )}

      {type === "per_second" || type === "seedance_tokens" ? (
        <label className={label}>
          Duration setting
          <select
            className={FIELD}
            value={durationSetting}
            onChange={(event) => setDurationSetting(event.target.value)}
          >
            {[...new Set(["duration", ...settingKeys])].map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {type === "per_image" ? (
        <label className={label}>
          Image count setting
          <select
            className={FIELD}
            value={countSetting}
            onChange={(event) => setCountSetting(event.target.value)}
          >
            <option value="">None (one image per job)</option>
            {settingKeys.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {type === "per_source_second" || type === "seedance_tokens" ? (
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="mb-1 text-[13px] leading-5 text-muted-foreground">
            {type === "seedance_tokens"
              ? "Media roles counted as input video"
              : "Media roles whose video length is billed"}
          </legend>
          {roles.map((role) => (
            <label key={role} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-(--primary)"
                checked={mediaRoles.includes(role)}
                onChange={(event) =>
                  setMediaRoles((current) =>
                    event.target.checked
                      ? [...current, role]
                      : current.filter((item) => item !== role)
                  )
                }
              />
              {role}
            </label>
          ))}
        </fieldset>
      ) : null}

      {type === "per_source_second" ? (
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Shortest source (s)
            <Input
              inputMode="decimal"
              value={minSource}
              onChange={(event) => setMinSource(event.target.value)}
            />
          </label>
          <label className={label}>
            Trimmed to (s)
            <Input
              inputMode="decimal"
              value={maxSource}
              onChange={(event) => setMaxSource(event.target.value)}
            />
          </label>
        </div>
      ) : null}

      {type === "seedance_tokens" ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Frames per second
              <Input
                inputMode="numeric"
                value={fps}
                onChange={(event) => setFps(event.target.value)}
              />
            </label>
            <label className={label}>
              Token divisor
              <Input
                inputMode="numeric"
                value={divisor}
                onChange={(event) => setDivisor(event.target.value)}
              />
            </label>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] leading-5 text-muted-foreground">
              Output pixels (height × width) by settings
            </legend>
            {pixelRows.map((row, index) => (
              <div key={index} className="flex flex-wrap items-center gap-2">
                <Input
                  className="min-w-48 flex-1"
                  aria-label={`Pixels ${index + 1} settings`}
                  placeholder="resolution=720p"
                  list={listId}
                  value={row.when}
                  onChange={(event) =>
                    updateRow(setPixelRows, index, { when: event.target.value })
                  }
                />
                <Input
                  className="w-32"
                  aria-label={`Pixels ${index + 1} value`}
                  inputMode="numeric"
                  value={row.value}
                  onChange={(event) =>
                    updateRow(setPixelRows, index, {
                      value: event.target.value,
                    })
                  }
                />
                <button
                  type="button"
                  className={PILL}
                  aria-label={`Remove pixels ${index + 1}`}
                  onClick={() =>
                    setPixelRows((current) =>
                      current.filter((_, n) => n !== index)
                    )
                  }
                >
                  <X aria-hidden className="size-4" />
                </button>
              </div>
            ))}
            <button
              type="button"
              className={`${PILL} self-start`}
              onClick={() =>
                setPixelRows((current) => [...current, { when: "", value: "" }])
              }
            >
              <Plus aria-hidden className="size-4" /> Add pixels row
            </button>
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-(--primary)"
              checked={outputFromSource}
              onChange={(event) => setOutputFromSource(event.target.checked)}
            />
            Output is as long as the source (no duration setting)
          </label>
        </>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={PRIMARY} disabled={pending}>
          {pending ? "Saving…" : "Save price"}
        </button>
        {message ? (
          <span
            role={message.tone === "error" ? "alert" : "status"}
            className={
              message.tone === "error"
                ? "text-sm leading-5 text-[#ff8a8a]"
                : "text-sm leading-5 text-[#5fd39a]"
            }
          >
            {message.text}
          </span>
        ) : null}
      </div>
    </form>
  )
}
