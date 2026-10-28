/**
 * The free engine's public values (decisions 13.81, 13.83). Client-safe: no
 * secrets. The live site is the one origin the engine accepts by default
 * (installer/ArtifixSetup.ps1 -SiteOrigin, public/engine/artifix-engine.sh
 * ARTIFIX_ORIGIN); tests/cloud-engine.test.mjs keeps the three in step.
 */
export const ENGINE_SITE_ORIGIN = "https://artifix-studio.vercel.app"

/** The setup script for rented Linux GPUs (RunPod, Colab), served from public/. */
export const ENGINE_SCRIPT_PATH = "/engine/artifix-engine.sh"

/** The Google Colab notebook, served from public/. */
export const ENGINE_NOTEBOOK_PATH = "/engine/artifix-engine.ipynb"
