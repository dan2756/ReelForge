// The profile menu and deleting a profile (being ported to tui: see git show main:ui/src/dashboard/Profiles.tsx).

import type { Segs } from "../lib/styled"

/** What the dialog before deleting a profile shows (dashboard/service.py delete_profile_info). */
export interface DeleteProfileData {
  key: string
  name: string
  note: Segs
  word: string // what to type: its name
}

import type { Frame } from "tui"
import type { DashState } from "./state"
import type { ProfilesMenu } from "./types"

export function profilesDialog(_frame: Frame, _s: DashState, _data: ProfilesMenu, _close: () => void) {}

export function deleteProfileDialog(_frame: Frame, _s: DashState, _data: DeleteProfileData, _close: () => void) {}
