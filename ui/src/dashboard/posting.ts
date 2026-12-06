// Posting the picked video (being ported to tui: see git show main:ui/src/dashboard/Posting.tsx): where each post
// stands on the Publish tab, the question before a post, and the browser extension's dialog.

import type { Frame } from "tui"
import type { DashState, PostData } from "./state"

export function postDialog(_frame: Frame, _s: DashState, _data: PostData, _close: () => void) {}

export function extensionDialog(_frame: Frame, _s: DashState, _from: "post" | undefined, _close: () => void) {}
