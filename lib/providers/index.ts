import "server-only"

import { readFile } from "node:fs/promises"

import type { ProviderId } from "@/generation/catalog/platforms"
import { getLocalStorage, getStorage } from "@/lib/storage"
import { meter, openSource } from "@/lib/storage/source"

import { createBytePlusProvider } from "./byteplus"
import { getProviderSettings } from "./config"
import { createElevenLabsProvider } from "./elevenlabs"
import { createGoogleProvider } from "./google"
import { ProviderError } from "./http"
import { createOpenAiProvider } from "./openai"
import type { InputReader, Provider } from "./types"

export type { Provider, ProviderOutput, ProviderResult } from "./types"

/** The adapter for a provider, with the env's key. Throws ProviderConfigError when unset. */
export function getProvider(id: ProviderId): Provider {
  const settings = getProviderSettings(id)
  switch (id) {
    case "google":
      return createGoogleProvider(settings)
    case "openai":
      return createOpenAiProvider(settings)
    case "elevenlabs":
      return createElevenLabsProvider(settings)
    case "byteplus":
      return createBytePlusProvider(settings)
  }
}

/** The biggest reference we inline (OpenAI's documented edit cap is 50 MB). */
const MAX_INPUT_BYTES = 20 * 1024 * 1024
const INPUT_TIMEOUT_MS = 60_000

/**
 * Reads our stored references for an inline upload. Only our own storage
 * URLs are read (submitGeneration already proved the user owns each,
 * decision 8.3): from the local folder in development, else the public R2
 * URL, size-capped and time-boxed. Never logs a URL.
 */
export function storedInputReader(provider: ProviderId): InputReader {
  const fail = () =>
    new ProviderError({
      provider,
      kind: "input",
      detail: "Could not prepare your references. Try again.",
    })
  return async (url) => {
    const key = getStorage().keyFromUrl(url)
    if (!key) throw fail()
    try {
      const local = getLocalStorage()
      if (local) {
        const object = await local.readObject(key)
        if (!object || object.bytes > MAX_INPUT_BYTES) throw fail()
        return {
          bytes: new Uint8Array(await readFile(object.path)),
          contentType: object.contentType,
        }
      }
      const opened = await openSource(url, {
        maxBytes: MAX_INPUT_BYTES,
        kind: "image",
        signal: AbortSignal.timeout(INPUT_TIMEOUT_MS),
        allowUrl: (target) => target.protocol === "https:",
      })
      const metered = meter(opened.body, {
        maxBytes: MAX_INPUT_BYTES,
        expected: opened.length,
        headBytes: 0,
      })
      return {
        bytes: new Uint8Array(await new Response(metered.stream).arrayBuffer()),
        contentType: opened.contentType ?? "application/octet-stream",
      }
    } catch (caught) {
      if (caught instanceof ProviderError) throw caught
      throw fail()
    }
  }
}
