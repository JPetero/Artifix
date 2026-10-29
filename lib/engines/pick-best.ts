/**
 * Best-of-N picking for local images (decision 13.91). Scores a candidate
 * from its pixels, no model: fine-detail energy (Laplacian spread on the
 * luminance, which drops for soft, smeared or out-of-focus renders), with
 * a penalty for clipped highlights and crushed shadows. Pure and
 * client-safe; the browser runner feeds it canvas pixels.
 */
export function imageScore(
  rgba: ArrayLike<number>,
  width: number,
  height: number
): number {
  const gray = new Float32Array(width * height)
  let clipped = 0
  for (let i = 0; i < gray.length; i++) {
    const y =
      (0.2126 * rgba[i * 4]! + 0.7152 * rgba[i * 4 + 1]! + 0.0722 * rgba[i * 4 + 2]!) / 255
    gray[i] = y
    if (y > 0.985 || y < 0.015) clipped++
  }
  let sum = 0
  let sumSq = 0
  let n = 0
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      const lap =
        gray[i - 1]! + gray[i + 1]! + gray[i - width]! + gray[i + width]! - 4 * gray[i]!
      sum += lap
      sumSq += lap * lap
      n++
    }
  if (!n) return 0
  const detail = Math.sqrt(Math.max(0, sumSq / n - (sum / n) ** 2))
  return detail * (1 - Math.min(0.8, (clipped / gray.length) * 4))
}

/** Index of the best-scoring candidate (the first on a tie). */
export function bestIndex(scores: readonly number[]): number {
  let best = 0
  for (let i = 1; i < scores.length; i++) if (scores[i]! > scores[best]!) best = i
  return best
}
