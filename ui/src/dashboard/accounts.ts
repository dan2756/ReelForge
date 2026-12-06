// The accounts tab (being ported to tui: see git show main:ui/src/dashboard/).

import type { Frame, Rect } from "tui"
import { put } from "../kit/clip"
import type { DashState } from "./state"

export function accounts(frame: Frame, rect: Rect, _s: DashState) {
  put(frame, rect.x + 1, rect.y + 1, "This tab is being drawn again.", { fg: "#a1a1a1" })
}
