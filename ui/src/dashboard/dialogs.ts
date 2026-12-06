// The window's dialogs: what's open (DashState.dialog) drawn over the window. Each kind's dialog lives with what it's
// about: the help and the small questions here, the post and the extension in posting.ts, YouTube's API in
// youtube_api.ts, the profiles in profiles.ts, and the Settings tab's in settings.ts.

import type { Frame } from "tui"
import { modal } from "../kit/panel"
import { put } from "../kit/clip"
import { apiDialog, apiPostDialog } from "./youtube_api"
import { extensionDialog, postDialog } from "./posting"
import { deleteProfileDialog, profilesDialog } from "./profiles"
import { discardProfileDialog, factoryResetDialog, moveFolderDialog, uninstallDialog } from "./settings"
import type { DashState } from "./state"

export function dialogs(frame: Frame, s: DashState) {
  const d = s.dialog
  if (!d) return
  const close = () => s.set({ dialog: null })
  switch (d.kind) {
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
    default:
      // help, log, remove, episode, signup, disconnect, logout, handle_change: being drawn again
      modal(frame, `dialog-${d.kind}`, { title: d.kind, width: 60, rows: 2, onClose: close }, (inner) => {
        put(frame, inner.x, inner.y, "This dialog is being drawn again.", { fg: "#a1a1a1" })
      })
  }
}
