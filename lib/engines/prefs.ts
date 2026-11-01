import { create } from "zustand"
import { persist } from "zustand/middleware"

import { browserStorage } from "@/generation/stores/browser-storage"

import {
  DEFAULT_ENGINE_URL,
  type EnginePowerChoice,
  type LocalQuality,
  type LocalVideoModel,
} from "./local-plan"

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
  /** The PC's video model (13.141, 13.144): Auto, Wan 2.2 or MiniMax H3. */
  videoModel: LocalVideoModel
  /** Engine power (13.155): Auto follows the card ComfyUI reports. */
  power: EnginePowerChoice
  setEngine: (engine: EngineId) => void
  setUrl: (url: string) => void
  setQuality: (quality: LocalQuality) => void
  setVideoModel: (videoModel: LocalVideoModel) => void
  setPower: (power: EnginePowerChoice) => void
}

export const useEnginePrefs = create<EnginePrefs>()(
  persist(
    (set) => ({
      hydrated: false,
      engine: "higgsfield",
      url: DEFAULT_ENGINE_URL,
      quality: "fast",
      // H3 from words, Wan from a picture (13.144).
      videoModel: "auto",
      power: "auto",
      setEngine: (engine) => set({ engine }),
      setUrl: (url) => set({ url }),
      setQuality: (quality) => set({ quality }),
      setVideoModel: (videoModel) => set({ videoModel }),
      setPower: (power) => set({ power }),
    }),
    {
      name: "artifix.engine.v1",
      storage: browserStorage(),
      skipHydration: true,
      partialize: (state) => ({
        engine: state.engine,
        url: state.url,
        quality: state.quality,
        videoModel: state.videoModel,
        power: state.power,
      }),
      onRehydrateStorage: () => () => {
        useEnginePrefs.setState({ hydrated: true })
      },
    }
  )
)
