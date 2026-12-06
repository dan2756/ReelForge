// What the window shows at a time (ReelForge's window for a profile, or the first-run screens): something that draws
// itself into a frame and takes the keys nothing in it took.

import type { Frame, Key } from "tui"

export interface Screen {
  view: (frame: Frame) => void
  keys: (key: Key, frame: Frame) => boolean
  /** It's no longer shown: stop listening to its Python side. */
  close: () => void
}

/** How the window ends: with an exit code (75: ReelForge updated itself, or Restart was pressed), and what the launcher
 * should do next (open ReelForge on a tab, or start again). */
export type Exit = (code?: number, result?: object) => void
