import { create } from "zustand"
import { persist } from "zustand/middleware"

import type { Surface } from "@/generation/catalog"
import { browserStorage } from "@/generation/stores/browser-storage"

/**
 * Per-viewer generator preferences (decision 5.4: localStorage): the last
 * model per surface and the History / How it works choice. Hydrated after
 * mount (`skipHydration`), so the server render and the first client render
 * agree; the generator renders once `hydrated` is true.
 */
type GeneratorPrefs = {
  hydrated: boolean
  models: Partial<Record<Surface, string>>
  view: "history" | "how"
  setModel: (surface: Surface, id: string) => void
  setView: (view: "history" | "how") => void
}

export const useGeneratorPrefs = create<GeneratorPrefs>()(
  persist(
    (set) => ({
      hydrated: false,
      models: {},
      view: "history",
      setModel: (surface, id) =>
        set((state) =>
          state.models[surface] === id
            ? state
            : { models: { ...state.models, [surface]: id } }
        ),
      setView: (view) => set({ view }),
    }),
    {
      name: "artifix.generator.v1",
      storage: browserStorage(),
      skipHydration: true,
      partialize: (state) => ({ models: state.models, view: state.view }),
      onRehydrateStorage: () => () => {
        useGeneratorPrefs.setState({ hydrated: true })
      },
    }
  )
)
