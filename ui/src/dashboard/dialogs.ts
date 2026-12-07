// The window's dialogs: what's open (DashState.dialog) drawn over the window. Each kind's dialog lives with what it's
// about: the help and the small questions in common_dialogs.ts, the post and the extension in posting.ts, YouTube's
// API in youtube_api.ts, the profiles in profiles.ts, and the Settings tab's in settings.ts. A dialog that closes
// gives the keyboard back to what had it when it opened.

import type { Frame } from "tui"
import {
  disconnectDialog,
  episodeDialog,
  handleChangeDialog,
  helpDialog,
  logDialog,
  logoutDialog,
  removeDialog,
  signupDialog,
} from "./common_dialogs.ts"
import { apiDialog, apiPostDialog } from "./youtube_api.ts"
import { extensionDialog, postDialog } from "./posting.ts"
import { deleteProfileDialog, profilesDialog } from "./profiles.ts"
import { discardProfileDialog, factoryResetDialog, moveFolderDialog, uninstallDialog } from "./settings.ts"
import type { DashState } from "./state.ts"
import { placed } from "../kit/control.ts"

export function dialogs(frame: Frame, s: DashState) {
  // whether a dialog was open in the frame before, and what had the keyboard before the first of them opened (kept by
  // the window: another profile's window starts afresh)
  const k = s.keep("dialogs", () => ({ wasOpen: false, back: null as string | null, inside: new Set<string>() }))
  const d = s.dialog
  if (d && !k.wasOpen) k.back = frame.focused
  // closed: the keyboard goes back, unless something has taken it from the dialog's controls meanwhile (the row's
  // Cancel, after a post's yes): then it stays where it was put
  if (!d && k.wasOpen && k.back) {
    if (k.inside.has(frame.focused) || frame.focused === "") frame.focused = k.back
    k.back = null
    frame.redraw()
  }
  k.wasOpen = Boolean(d)
  if (!d) return
  const before = new Set(placed.keys())
  draw(frame, s, d)
  k.inside = new Set([...placed.keys()].filter((id) => !before.has(id))) // the open dialog's own controls
}

function draw(frame: Frame, s: DashState, d: NonNullable<DashState["dialog"]>) {
  const close = () => s.set({ dialog: null })
  switch (d.kind) {
    case "help":
      return helpDialog(frame, s, close)
    case "log":
      return logDialog(frame, s, d.data, close)
    case "remove":
      return removeDialog(frame, s, d.data, close)
    case "episode":
      return episodeDialog(frame, s, d.data, close)
    case "signup":
      return signupDialog(frame, s, d.data, close)
    case "disconnect":
      return disconnectDialog(frame, s, d.data, close)
    case "logout":
      return logoutDialog(frame, s, d.data, close)
    case "handle_change":
      return handleChangeDialog(frame, s, d.data, close)
    case "post":
      return postDialog(frame, s, d.data, close)
    case "extension":
      return extensionDialog(frame, s, d.from, close)
    case "youtube_api":
      return apiDialog(frame, s, d.connect, close)
    case "api_post":
      return apiPostDialog(frame, s, d.data, close)
    case "profiles":
      return profilesDialog(frame, s, d.data, close)
    case "delete_profile":
      return deleteProfileDialog(frame, s, d.data, close)
    case "discard_profile":
      return discardProfileDialog(frame, s, d.data, close)
    case "factory_reset":
      return factoryResetDialog(frame, s, d.data, close)
    case "uninstall":
      return uninstallDialog(frame, s, d.data, close)
    case "move_folder":
      return moveFolderDialog(frame, s, d.data, close)
  }
}
