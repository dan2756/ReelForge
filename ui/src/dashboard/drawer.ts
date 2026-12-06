// The notifications drawer (being ported to tui: see git show main:ui/src/dashboard/Drawer.tsx).

import type { Frame } from "tui"
import type { DashState } from "./state"

export const DRAWER_WIDTH = 52
const BESIDE = 100 // columns the tab keeps beside the open drawer; a narrower window has the drawer over the tab

/** Whether the open drawer sits beside the tab (which makes room for it) rather than over it. */
export function drawerBeside(windowWidth: number): boolean {
  return windowWidth - (DRAWER_WIDTH + 2) >= BESIDE
}

export function drawer(_frame: Frame, _s: DashState) {}
