/**
 * The owner's own-machine tools (decision 13.44): Local GPU mode (the AI OFM
 * engine, 13.41), the clipper (13.42) and the movie creator (13.43) run
 * local-only by default. They use this PC's GPU, RAM and free downloads
 * (open models, ffmpeg, faster-whisper, Piper voices) and never call a paid
 * API: no Higgsfield shots, no OpenAI planners, no ElevenLabs voices or
 * music. LOCAL_TOOLS_PAID_APIS=1 opts back in to those. Read straight from
 * process.env, kept out of the deploy env schema like the tools themselves.
 */
export function paidApisAllowed(
  source: Record<string, string | undefined> = process.env
): boolean {
  return source.LOCAL_TOOLS_PAID_APIS?.trim() === "1"
}
