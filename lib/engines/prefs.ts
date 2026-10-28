import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "@/generation/stores/browser-storage"

import { DEFAULT_ENGINE_URL, type LocalQuality } from "./local-plan"

/**
 * The engine a viewer picked for Cast and films (decision 13.81), kept per
 * viewer in localStorage (decision 5.4): Higgsfield (credits) or Your PC
 * (free, the user's own ComfyUI), its address and the speed/quality choice.
 * Hydrated after mount, like the generator's preferences.
 */

export type EngineId = "higgsfield" | "local"

type EnginePrefs = {
  hydrated: boolean
  engine: EngineId
  url: string
  quality: LocalQuality
  setEngine: (engine: EngineId) => void
  setUrl: (url: string) => void
  setQuality: (quality: LocalQuality) => void
}

export const useEnginePrefs = create<EnginePrefs>()(
  persist(
    (set) => ({
      hydrated: false,
      engine: "higgsfield",
      url: DEFAULT_ENGINE_URL,
      quality: "fast",
      setEngine: (engine) => set({ engine }),
      setUrl: (url) => set({ url }),
      setQuality: (quality) => set({ quality }),
    }),
    {
      name: "artifix.engine.v1",
      storage: browserStorage(),
      skipHydration: true,
      partialize: (state) => ({
        engine: state.engine,
        url: state.url,
        quality: state.quality,
      }),
      onRehydrateStorage: () => () => {
        useEnginePrefs.setState({ hydrated: true })
      },
    }
  )
)
