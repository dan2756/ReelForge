// Posting to YouTube through its own API (being ported to tui: see git show main:ui/src/dashboard/YouTubeApi.tsx).

import type { Frame } from "tui"
import type { ApiPostData, DashState } from "./state"

export function apiDialog(_frame: Frame, _s: DashState, _connect: boolean | undefined, _close: () => void) {}

export function apiPostDialog(_frame: Frame, _s: DashState, _data: ApiPostData, _close: () => void) {}
