/**
 * Live progress from ComfyUI's WebSocket (/ws?clientId=…, decision 13.65):
 * `execution_start`, `executing` (the node now running), `progress` (sampler
 * step value/max) and `execution_cached`. ComfyUI reports progress only
 * there; /history has nothing until a prompt ends. Kept in memory per
 * prompt id; the queue state itself stays in jobs.json.
 */

export type PromptProgress = {
  /** The node running now (ComfyUI node id), null when finished. */
  node: string | null
  /** Sampler step of the running node, when it reports one. */
  value?: number
  max?: number
  /** Distinct nodes that started or came from cache. */
  nodesSeen: number
  updatedAt: number
}

type Message = { type?: string; data?: Record<string, unknown> }

export function createProgressState() {
  const prompts = new Map<string, PromptProgress & { seen: Set<string> }>()

  function entry(id: string) {
    let current = prompts.get(id)
    if (!current) {
      current = {
        node: null,
        nodesSeen: 0,
        updatedAt: Date.now(),
        seen: new Set(),
      }
      prompts.set(id, current)
    }
    return current
  }

  /** Applies one text frame; binary preview frames are ignored. */
  function handle(raw: unknown) {
    if (typeof raw !== "string") return
    let message: Message
    try {
      message = JSON.parse(raw) as Message
    } catch {
      return
    }
    const data = message.data ?? {}
    const id = typeof data.prompt_id === "string" ? data.prompt_id : null
    if (!id) return
    const current = entry(id)
    current.updatedAt = Date.now()
    if (message.type === "executing") {
      const node = typeof data.node === "string" ? data.node : null
      current.node = node
      current.value = current.max = undefined
      if (node) current.seen.add(node)
    } else if (message.type === "execution_cached") {
      for (const node of (data.nodes as unknown[]) ?? [])
        if (typeof node === "string") current.seen.add(node)
    } else if (message.type === "progress") {
      if (typeof data.node === "string") current.node = data.node
      if (typeof data.value === "number") current.value = data.value
      if (typeof data.max === "number") current.max = data.max
    }
    current.nodesSeen = current.seen.size
  }

  return {
    handle,
    get(id: string): PromptProgress | undefined {
      const current = prompts.get(id)
      if (!current) return undefined
      const { node, value, max, nodesSeen, updatedAt } = current
      return { node, value, max, nodesSeen, updatedAt }
    },
    forget(id: string) {
      prompts.delete(id)
    },
  }
}

export type ProgressState = ReturnType<typeof createProgressState>

/**
 * Keeps one socket open while the worker runs; reconnects with backoff
 * (5 s up to 60 s) when ComfyUI restarts. A reverse-proxy token goes as a
 * header (Node's WebSocket accepts `headers`; browsers never open this).
 */
export function connectProgress(options: {
  url: string
  token?: string
  clientId: string
  state: ProgressState
}) {
  let socket: WebSocket | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let delay = 5000
  let closed = false

  const wsUrl = `${options.url.replace(/^http/, "ws")}/ws?${new URLSearchParams(
    { clientId: options.clientId }
  )}`

  function open() {
    if (closed || typeof WebSocket === "undefined") return
    try {
      const init = options.token
        ? { headers: { Authorization: `Bearer ${options.token}` } }
        : undefined
      socket = new (
        WebSocket as unknown as new (url: string, init?: unknown) => WebSocket
      )(wsUrl, init)
    } catch {
      return retry()
    }
    socket.addEventListener("open", () => {
      delay = 5000
    })
    socket.addEventListener("message", (event) =>
      options.state.handle(event.data)
    )
    // An error (refused handshake, reset) is always followed by "close";
    // calling close() from the error handler re-enters it in Node.
    socket.addEventListener("close", retry)
  }

  function retry() {
    socket = null
    if (closed || timer) return
    timer = setTimeout(() => {
      timer = undefined
      open()
    }, delay)
    delay = Math.min(60_000, delay * 2)
  }

  open()
  return {
    close() {
      closed = true
      if (timer) clearTimeout(timer)
      socket?.close()
    },
  }
}
