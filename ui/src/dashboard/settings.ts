// The Settings tab (being ported to tui: see git show main:ui/src/dashboard/Settings.tsx).

import type { Frame, Rect } from "tui"
import { put } from "../kit/clip"
import type { Segs } from "../lib/styled"
import type { DashState } from "./state"

export interface ComputerRow {
  key: string
  label: string
  on: boolean
  value: string
  button: string
  switch?: boolean // a switch in place of the button: Background refresh, where this window can change it
  problem?: boolean // Background refresh: its value starts with what went wrong (the hourly job's last read, the daily backup)
  move?: string // ReelForge's folder: Move… beside its Open button, when it isn't in a folder of its own and can go there
}

/** A question and its answer (a little Markdown). */
export interface FaqItem {
  q: string
  a: string
}

export interface SettingsView {
  name: string
  onboarded: boolean
  rows: [string, string][]
  faq: FaqItem[]
  computer: ComputerRow[] | null // null while it's being looked up
  demo: boolean
  bin: string
  several: boolean
  profiles: ProfilesSettings
}

/** The Profiles panel (dashboard/service.py profiles_settings): every profile, then the deleted ones kept in backups. */
export interface ProfilesSettings {
  rows: { key: string; number: number; name: string; current: boolean; main: boolean; deletable: boolean; note: string }[]
  deleted: DeletedProfile[]
}

export interface DeletedProfile {
  id: string // its backup's folder name
  name: string
  when: string // "deleted today at 4:05 PM"
  size: string // "" until it's added up
  where: string // its backup, from the ReelForge folder
}

export interface ResetData {
  note: Segs
  word: string
}

export interface UninstallData {
  note: Segs
  word: string
  bin: string
  keep_to: string
  videos: number
  videos_size: string
  channels: string[]
}

/** The Move dialog (dashboard/settings_tab.py move_info): from where to where and what follows, or why it can't. */
export interface MoveData {
  note: Segs
  to: string
  problem: string // why it can't move ("" when it can)
}

/** What's typed matches the name to type: any case, spaces squeezed (studio/reset.py matches). */
export function typedMatches(typed: string, word: string): boolean {
  const norm = (t: string) => t.split(/\s+/).filter(Boolean).join(" ").toLowerCase()
  return norm(typed) !== "" && norm(typed) === norm(word)
}

export function settings(frame: Frame, rect: Rect, _s: DashState) {
  put(frame, rect.x + 1, rect.y + 1, "This tab is being drawn again.", { fg: "#a1a1a1" })
}

export function discardProfileDialog(_frame: Frame, _s: DashState, _data: DeletedProfile & { bin: string }, _close: () => void) {}
export function factoryResetDialog(_frame: Frame, _s: DashState, _data: ResetData, _close: () => void) {}
export function uninstallDialog(_frame: Frame, _s: DashState, _data: UninstallData, _close: () => void) {}
export function moveFolderDialog(_frame: Frame, _s: DashState, _data: MoveData, _close: () => void) {}
