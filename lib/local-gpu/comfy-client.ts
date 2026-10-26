import type { ApiWorkflow } from "./workflows"

/**
 * A minimal ComfyUI HTTP client (routes from docs.comfy.org "Routes" and
 * ComfyUI's server.py): POST /prompt, GET /history/{id}, GET /view,
 * POST /upload/image, GET|POST /queue, POST /interrupt, GET /system_stats,
 * GET /object_info. LOCAL_GPU_TOKEN goes out as `Authorization: Bearer` for
 * a reverse proxy in front of a rented server (ComfyUI itself has no auth).
 */

export type ComfyFile = { filename: string; subfolder: string; type: string }

export type ComfyHistoryEntry = {
  outputs: Record<
    string,
    { images?: ComfyFile[]; gifs?: ComfyFile[]; videos?: ComfyFile[] }
  >
  status?: { status_str?: string; completed?: boolean; messages?: unknown[] }
}

export type SystemStats = {
  system?: { comfyui_version?: string; ram_total?: number; ram_free?: number }
  devices?: {
    name?: string
    type?: string
    vram_total?: number
    vram_free?: number
  }[]
}

export type ObjectInfo = Record<
  string,
  { input?: { required?: Record<string, unknown> } }
>

export class ComfyError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = "ComfyError"
    this.status = status
  }
}

export type ComfyClientOptions = {
  url: string
  token?: string
  fetch?: typeof fetch
  timeoutMs?: number
}

export function createComfyClient(options: ComfyClientOptions) {
  const base = options.url.replace(/\/+$/, "")
  const doFetch = options.fetch ?? fetch
  const headers = (extra: Record<string, string> = {}) => ({
    ...extra,
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
  })

  async function request(path: string, init: RequestInit = {}) {
    let response: Response
    try {
      response = await doFetch(`${base}${path}`, {
        ...init,
        headers: headers(init.headers as Record<string, string>),
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
        cache: "no-store",
      })
    } catch {
      throw new ComfyError(
        `Cannot reach ComfyUI at ${base}. Is it running (and LOCAL_GPU_URL right)?`
      )
    }
    if (response.status === 401 || response.status === 403)
      throw new ComfyError(
        "ComfyUI (or its proxy) refused the request: check LOCAL_GPU_TOKEN.",
        response.status
      )
    return response
  }

  async function json<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await request(path, init)
    const body = (await response.json().catch(() => null)) as T | null
    if (!response.ok) {
      const error = body as { error?: { message?: string } | string } | null
      const detail =
        typeof error?.error === "string" ? error.error : error?.error?.message
      throw new ComfyError(
        `ComfyUI ${path.split("?")[0]} answered ${response.status}${detail ? `: ${detail}` : ""}`,
        response.status
      )
    }
    return body as T
  }

  const post = (path: string, body: unknown) =>
    json<unknown>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })

  return {
    systemStats: () => json<SystemStats>("/system_stats"),
    objectInfo: () => json<ObjectInfo>("/object_info"),
    /** Queues an API-format workflow; answers the prompt id. */
    async submit(workflow: ApiWorkflow, clientId: string): Promise<string> {
      const body = (await post("/prompt", {
        prompt: workflow,
        client_id: clientId,
      })) as { prompt_id?: string; node_errors?: Record<string, unknown> }
      if (!body?.prompt_id)
        throw new ComfyError("ComfyUI returned no prompt id.")
      return body.prompt_id
    },
    /** The finished entry, or null while it is still queued or running. */
    async history(promptId: string): Promise<ComfyHistoryEntry | null> {
      const body = await json<Record<string, ComfyHistoryEntry>>(
        `/history/${encodeURIComponent(promptId)}`
      )
      return body?.[promptId] ?? null
    },
    async view(file: ComfyFile): Promise<Buffer> {
      const query = new URLSearchParams({
        filename: file.filename,
        subfolder: file.subfolder ?? "",
        type: file.type ?? "output",
      })
      const response = await request(`/view?${query}`)
      if (!response.ok)
        throw new ComfyError(`ComfyUI /view answered ${response.status}`)
      return Buffer.from(await response.arrayBuffer())
    },
    /** Uploads to ComfyUI's input folder; answers the name LoadImage uses. */
    async uploadImage(bytes: Uint8Array, name: string): Promise<string> {
      const form = new FormData()
      form.append("image", new Blob([new Uint8Array(bytes)]), name)
      form.append("type", "input")
      form.append("subfolder", "artifix")
      form.append("overwrite", "true")
      const body = await json<{ name: string; subfolder?: string }>(
        "/upload/image",
        { method: "POST", body: form }
      )
      return body.subfolder ? `${body.subfolder}/${body.name}` : body.name
    },
    queue: () =>
      json<{ queue_running: unknown[][]; queue_pending: unknown[][] }>(
        "/queue"
      ),
    /**
     * A LoRA's safetensors header, read-only (decision 13.65): tensor shapes
     * and metadata from the Artifix node route, else the training metadata
     * alone from ComfyUI's built-in /view_metadata. Null when neither has it.
     */
    async loraInfo(name: string): Promise<LoraInfo | null> {
      const query = new URLSearchParams({ name })
      const response = await request(`/artifix/lora_info?${query}`)
      const body = (await response.json().catch(() => null)) as
        (LoraInfo & { error?: string }) | null
      if (response.ok && body?.tensors) return { ...body, source: "artifix" }
      // Our route answers JSON errors; a plain-text 404 means the node is
      // not installed, so only the metadata route can help.
      if (body?.error)
        throw new ComfyError(`${name}: ${body.error}`, response.status)
      const meta = await request(
        `/view_metadata/loras?${new URLSearchParams({ filename: name })}`
      )
      if (!meta.ok) return null
      const metadata = (await meta.json().catch(() => null)) as Record<
        string,
        string
      > | null
      return metadata ? { name, metadata, source: "metadata" } : null
    },
    /** Unloads ComfyUI's models and frees its memory (before LoRA training). */
    async free(): Promise<void> {
      await post("/free", { unload_models: true, free_memory: true })
    },
    /** Removes a pending prompt; interrupts it when it is the running one. */
    async cancel(promptId: string): Promise<void> {
      const queue = await json<{ queue_running?: unknown[][] }>("/queue")
      const running = queue.queue_running?.some((item) => item[1] === promptId)
      if (running) await post("/interrupt", { prompt_id: promptId })
      await post("/queue", { delete: [promptId] })
    },
  }
}

export type LoraInfo = {
  name: string
  size?: number
  mtime?: number
  metadata?: Record<string, string>
  tensors?: Record<string, number[]>
  /** artifix: header shapes (our node); metadata: /view_metadata only. */
  source: "artifix" | "metadata"
}

export type ComfyClient = ReturnType<typeof createComfyClient>

/** The combo options of `node.input.required[input]` (old and new formats). */
export function comboOptions(
  info: ObjectInfo,
  node: string,
  input: string
): string[] {
  const spec = info[node]?.input?.required?.[input]
  if (!Array.isArray(spec)) return []
  if (Array.isArray(spec[0]))
    return spec[0].filter((v) => typeof v === "string")
  const options = (spec[1] as { options?: unknown[] } | undefined)?.options
  return Array.isArray(options)
    ? options.filter((v): v is string => typeof v === "string")
    : []
}

export type ModelLists = {
  checkpoints: string[]
  unets: string[]
  gguf: string[]
  loras: string[]
  upscalers: string[]
}

/** What the model and LoRA selectors offer, read from /object_info. */
export function modelLists(info: ObjectInfo): ModelLists {
  return {
    checkpoints: comboOptions(info, "CheckpointLoaderSimple", "ckpt_name"),
    unets: comboOptions(info, "UNETLoader", "unet_name"),
    gguf: comboOptions(info, "UnetLoaderGGUF", "unet_name"),
    loras: comboOptions(info, "LoraLoader", "lora_name"),
    upscalers: comboOptions(info, "UpscaleModelLoader", "model_name"),
  }
}

/** Output files of a finished history entry (images, then videos). */
export function historyFiles(entry: ComfyHistoryEntry): ComfyFile[] {
  return Object.values(entry.outputs ?? {})
    .flatMap((out) => [
      ...(out.images ?? []),
      ...(out.gifs ?? []),
      ...(out.videos ?? []),
    ])
    .filter((file) => file.type !== "temp")
}

export function historyFailed(entry: ComfyHistoryEntry): string | null {
  if (entry.status?.status_str !== "error") return null
  const message = entry.status.messages?.find(
    (m) => Array.isArray(m) && m[0] === "execution_error"
  ) as [string, { exception_message?: string; node_type?: string }] | undefined
  return message?.[1]?.exception_message
    ? `${message[1].node_type ?? "node"}: ${message[1].exception_message}`
    : "ComfyUI reported an execution error."
}
