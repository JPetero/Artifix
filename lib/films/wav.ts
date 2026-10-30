/**
 * Voiceover audio (decision 13.127): the browser records compressed audio,
 * but uploads take WAV, so a take is mixed to mono, trimmed of the silence
 * before and after the voice, and written as 16-bit PCM WAV here. Pure.
 */

/** 16-bit mono PCM WAV of samples in -1..1. */
export function encodeWav(samples: Float32Array, rate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, "RIFF")
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, "WAVE")
  text(12, "fmt ")
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true) // bytes per second
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  text(36, "data")
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!))
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return buffer
}

/**
 * The samples without the quiet before and after the voice: from the first
 * 20 ms window louder than `threshold` (RMS) to the last, with `pad`
 * seconds kept on each side. All silence answers an empty array.
 */
export function trimSilence(
  samples: Float32Array,
  rate: number,
  threshold = 0.02,
  pad = 0.15
): Float32Array {
  const size = Math.max(1, Math.round(rate * 0.02))
  let first = -1
  let last = -1
  for (let at = 0; at < samples.length; at += size) {
    let sum = 0
    const end = Math.min(samples.length, at + size)
    for (let i = at; i < end; i++) sum += samples[i]! * samples[i]!
    if (Math.sqrt(sum / (end - at)) > threshold) {
      if (first < 0) first = at
      last = end
    }
  }
  if (first < 0) return new Float32Array(0)
  const keep = Math.round(pad * rate)
  return samples.slice(
    Math.max(0, first - keep),
    Math.min(samples.length, last + keep)
  )
}
