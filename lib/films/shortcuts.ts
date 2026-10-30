/**
 * Timeline keyboard shortcuts (decision 13.126). Pure: a key press in, the
 * action out, so the editor and the shortcuts list share one table. Keys
 * typed into a field never count, and Ctrl/Cmd combinations other than
 * undo/redo (handled by the film editor) are left to the browser.
 */

export type ShortcutAction =
  | "play"
  | "split"
  | "freeze"
  | "caption"
  | "delete"
  | "back-frame"
  | "forward-frame"
  | "back-second"
  | "forward-second"
  | "start"
  | "end"
  | "help"

export const SHORTCUTS: readonly {
  action: ShortcutAction
  keys: string
  does: string
}[] = [
  { action: "play", keys: "Space or K", does: "Play / pause" },
  { action: "split", keys: "S", does: "Split at the playhead" },
  { action: "freeze", keys: "F", does: "Freeze frame" },
  { action: "caption", keys: "C", does: "Add a caption here" },
  {
    action: "delete",
    keys: "Delete",
    does: "Remove the selected clip or caption",
  },
  { action: "back-frame", keys: "←", does: "Back one frame" },
  { action: "forward-frame", keys: "→", does: "Forward one frame" },
  { action: "back-second", keys: "Shift + ←", does: "Back one second" },
  { action: "forward-second", keys: "Shift + →", does: "Forward one second" },
  { action: "start", keys: "Home", does: "To the start" },
  { action: "end", keys: "End", does: "To the end" },
  { action: "help", keys: "?", does: "Show these shortcuts" },
]

/** One frame at the editor's 30 fps. */
export const FRAME_SECONDS = 1 / 30

export function shortcutFor(event: {
  key: string
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  inField?: boolean
}): ShortcutAction | null {
  if (event.inField || event.ctrlKey || event.metaKey || event.altKey)
    return null
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  switch (key) {
    case " ":
    case "k":
      return "play"
    case "s":
      return "split"
    case "f":
      return "freeze"
    case "c":
      return "caption"
    case "Delete":
    case "Backspace":
      return "delete"
    case "ArrowLeft":
      return event.shiftKey ? "back-second" : "back-frame"
    case "ArrowRight":
      return event.shiftKey ? "forward-second" : "forward-frame"
    case "Home":
      return "start"
    case "End":
      return "end"
    case "?":
      return "help"
    default:
      return null
  }
}

/** Where a seek shortcut moves the playhead, kept inside the film. */
export function seekTarget(
  action: ShortcutAction,
  time: number,
  length: number
): number | null {
  const step =
    action === "back-frame"
      ? -FRAME_SECONDS
      : action === "forward-frame"
        ? FRAME_SECONDS
        : action === "back-second"
          ? -1
          : action === "forward-second"
            ? 1
            : null
  if (action === "start") return 0
  if (action === "end") return Math.max(0, length - FRAME_SECONDS)
  if (step === null) return null
  return Math.min(Math.max(0, length - FRAME_SECONDS), Math.max(0, time + step))
}
