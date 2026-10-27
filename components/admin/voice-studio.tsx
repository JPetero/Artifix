"use client"

import { useCallback, useEffect, useState } from "react"

import { FIELD, Panel, PRIMARY, TEXTAREA } from "./admin-ui"

/**
 * The voice creator (decision 13.70): design a character's voice once from
 * a description, keep the best of three takes, then speak any line in that
 * voice with a phone-mic finish. Runs on this PC (Qwen3-TTS).
 */

const API = "/api/admin/voice"
const LANGUAGES = [
  "English",
  "Spanish",
  "Portuguese",
  "French",
  "German",
  "Italian",
  "Japanese",
  "Korean",
  "Chinese",
  "Russian",
]

type Voice = {
  id: string
  name: string
  description: string
  language: string
  sample: string
}
type Talk = {
  id: string
  status: "running" | "done" | "failed"
  video?: string
  error?: string
  createdAt: string
}
type Status = {
  available: boolean
  reason: string | null
  busy: boolean
  defaultSample: string
  voices: Voice[]
  talks: Talk[]
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]+,/, ""))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

const clipUrl = (clip: string) => `${API}?clip=${encodeURIComponent(clip)}`

async function post<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const json = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new Error(json.error ?? "The voice engine did not answer.")
  return json
}

export function VoiceStudio({ attestation }: { attestation: string }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  // Design
  const [description, setDescription] = useState(
    "A warm, playful woman in her mid-twenties with a slightly husky, relaxed voice, a friendly smile in it, natural and conversational."
  )
  const [sampleText, setSampleText] = useState("")
  const [language, setLanguage] = useState("English")
  const [options, setOptions] = useState<string[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  const [name, setName] = useState("")
  // Speak
  const [voiceId, setVoiceId] = useState("")
  const [line, setLine] = useState("")
  const [finish, setFinish] = useState("phone")
  const [spoken, setSpoken] = useState<string | null>(null)
  // Talking video
  const [photo, setPhoto] = useState<File | null>(null)
  const [scene, setScene] = useState(
    "She talks to the camera in a relaxed, friendly way with natural lip movement, small head movements and blinks; handheld phone camera; soft daylight."
  )
  const [attested, setAttested] = useState(false)

  const apply = useCallback((body: Status) => {
    setStatus(body)
    setSampleText((s) => s || body.defaultSample)
    setVoiceId((v) => v || body.voices[0]?.id || "")
  }, [])

  const load = useCallback(async () => {
    const response = await fetch(API, { cache: "no-store" })
    const body = (await response.json()) as Status & { error?: string }
    if (!response.ok) throw new Error(body.error ?? "Not available.")
    apply(body)
  }, [apply])

  useEffect(() => {
    let live = true
    fetch(API, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as Status & { error?: string }
        if (!live) return
        if (response.ok) apply(body)
        else setError(body.error ?? "Not available.")
      })
      .catch(() => live && setError("Could not reach the voice creator."))
    return () => {
      live = false
    }
  }, [apply])

  async function run(label: string, fn: () => Promise<void>) {
    setError(null)
    setWorking(label)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWorking(null)
    }
  }

  const ready = status?.available && !working

  return (
    <Panel title="Voice creator (runs on this PC)">
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">
          Design a character&apos;s voice once, keep the take you like, then every
          line is spoken in that same voice. Free and local (Qwen3-TTS). Use only
          voices you designed here, never a real person&apos;s voice without
          their written consent, and label AI voices where you post.
        </p>
        {status && !status.available ? (
          <p className="text-sm text-destructive" role="alert">
            {status.reason}
          </p>
        ) : null}

        <section className="flex flex-col gap-2" aria-labelledby="voice-design">
          <h3 id="voice-design" className="text-sm font-semibold">
            1. Design a voice
          </h3>
          <label className="text-xs text-muted-foreground" htmlFor="voice-desc">
            Describe the voice: age, warmth, pitch, accent, energy
          </label>
          <textarea
            id="voice-desc"
            className={TEXTAREA}
            rows={2}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <label className="text-xs text-muted-foreground" htmlFor="voice-sample">
            Sample line (written the way people talk)
          </label>
          <textarea
            id="voice-sample"
            className={TEXTAREA}
            rows={2}
            maxLength={600}
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              className={FIELD}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Language"
            >
              {LANGUAGES.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
            <button
              type="button"
              className={PRIMARY}
              disabled={!ready}
              onClick={() =>
                run("Making 3 takes…", async () => {
                  const r = await post<{ options: string[] }>({
                    action: "design",
                    description,
                    sampleText,
                    language,
                  })
                  setOptions(r.options)
                  setPicked(r.options[0] ?? null)
                })
              }
            >
              Make 3 takes
            </button>
          </div>
          {options.length ? (
            <div className="flex flex-col gap-2">
              {options.map((clip, i) => (
                <label key={clip} className="flex items-center gap-3 text-sm">
                  <input
                    type="radio"
                    name="voice-option"
                    checked={picked === clip}
                    onChange={() => setPicked(clip)}
                  />
                  Take {i + 1}
                  <audio controls preload="none" src={clipUrl(clip)} />
                </label>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={FIELD}
                  placeholder="Voice name, e.g. Maya"
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-label="Voice name"
                />
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={!ready || !picked || !name.trim()}
                  onClick={() =>
                    run("Saving…", async () => {
                      const r = await post<{ voice: Voice }>({
                        action: "save",
                        option: picked,
                        name,
                        description,
                        sampleText,
                        language,
                      })
                      setOptions([])
                      setName("")
                      setVoiceId(r.voice.id)
                      await load()
                    })
                  }
                >
                  Save this voice
                </button>
              </div>
            </div>
          ) : null}
        </section>

        <section className="flex flex-col gap-2" aria-labelledby="voice-speak">
          <h3 id="voice-speak" className="text-sm font-semibold">
            2. Speak a line
          </h3>
          {status?.voices.length ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={FIELD}
                  value={voiceId}
                  onChange={(e) => setVoiceId(e.target.value)}
                  aria-label="Voice"
                >
                  {status.voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.language})
                    </option>
                  ))}
                </select>
                <select
                  className={FIELD}
                  value={finish}
                  onChange={(e) => setFinish(e.target.value)}
                  aria-label="Sound"
                >
                  <option value="phone">Phone mic + room tone (sounds real)</option>
                  <option value="clean">Clean</option>
                </select>
                <button
                  type="button"
                  className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50"
                  disabled={!ready || !voiceId}
                  onClick={() =>
                    run("Deleting…", async () => {
                      await post({ action: "delete", voiceId })
                      setVoiceId("")
                      await load()
                    })
                  }
                >
                  Delete voice
                </button>
              </div>
              <textarea
                className={TEXTAREA}
                rows={3}
                maxLength={600}
                placeholder="What she says. Short sentences, like, honestly, a laugh: that is what sounds human."
                value={line}
                onChange={(e) => setLine(e.target.value)}
                aria-label="Line to speak"
              />
              <div>
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={!ready || !voiceId || !line.trim()}
                  onClick={() =>
                    run("Speaking…", async () => {
                      const r = await post<{ clip: string }>({
                        action: "speak",
                        voiceId,
                        text: line,
                        finish,
                      })
                      setSpoken(r.clip)
                    })
                  }
                >
                  Speak
                </button>
              </div>
              {spoken ? (
                <div className="flex flex-wrap items-center gap-3">
                  <audio controls src={clipUrl(spoken)} />
                  <a className="text-sm underline" href={clipUrl(spoken)} download>
                    Download
                  </a>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Save a voice first; then every line uses it.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2" aria-labelledby="voice-talk">
          <h3 id="voice-talk" className="text-sm font-semibold">
            3. Talking video (lip-synced, from her photo)
          </h3>
          <p className="text-xs text-muted-foreground">
            Uses the line you just spoke. Wan 2.2 S2V on this GPU: hours per clip
            on 8 GB, so run it overnight. Face toward the camera, well lit,
            nothing covering the mouth.
          </p>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
            className="text-xs"
            aria-label="Her photo"
          />
          <textarea
            className={TEXTAREA}
            rows={2}
            maxLength={400}
            value={scene}
            onChange={(e) => setScene(e.target.value)}
            aria-label="Scene and motion"
          />
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={attested}
              onChange={(e) => setAttested(e.target.checked)}
            />
            {attestation}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={PRIMARY}
              disabled={!ready || !spoken || !photo || !attested}
              onClick={() =>
                run("Queueing the video…", async () => {
                  if (!photo || photo.size > 6 * 1024 * 1024)
                    throw new Error("Use a photo under 6 MB.")
                  await post({
                    action: "talk",
                    voiceClip: spoken,
                    photo: await toBase64(photo),
                    photoType: photo.type,
                    scene,
                    attested,
                  })
                  await load()
                })
              }
            >
              Make talking video
            </button>
            <button
              type="button"
              className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50"
              disabled={!!working}
              onClick={() => run("Checking…", load)}
            >
              Check progress
            </button>
          </div>
          {status?.talks.length ? (
            <ul className="flex flex-col gap-2">
              {[...status.talks].reverse().map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-muted-foreground">
                    {new Date(t.createdAt).toLocaleString()}
                  </span>
                  {t.status === "done" && t.video ? (
                    <>
                      <video controls preload="none" className="max-h-64" src={clipUrl(t.video)} />
                      <a className="underline" href={clipUrl(t.video)} download>
                        Download
                      </a>
                    </>
                  ) : t.status === "failed" ? (
                    <span className="text-destructive">{t.error ?? "Failed."}</span>
                  ) : (
                    <span>Rendering in ComfyUI…</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {working ? (
          <p className="text-xs text-muted-foreground" role="status">
            {working} (the first run loads the model, about a minute)
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Panel>
  )
}
