// Profiles: one for each channel (studio/profiles.py). The button at the top left (app.ts) shows this window's profile,
// with a red dot when another one has unread notifications; its menu (p, or a click on it) lists every profile, with
// the platforms each has connected and its unread notifications, and offers a new profile, this one's settings, and
// deleting another one (the Settings tab's Profiles panel deletes them too, and restores them). Picking a profile shows
// it in this window: ui/src/root.ts starts the Python side again on it.

import { definePrimitive, matchesShortcut, truncate, type Frame, type Key, type PrimitiveContext, type Rect, type RootProps } from "tui"
import { clip, fillRect, put } from "../kit/clip.ts"
import { control, focusId, isPress, placed, segs } from "../kit/control.ts"
import { wrapSegs } from "../kit/markdown.ts"
import { dialogButtons, dim } from "../kit/panel.ts"
import { cellLen, type Segs } from "../lib/styled.ts"
import { DASH, mix } from "../theme.ts"
import { ask, closing, CONFIRM_ROWS, confirmBox, firstFocus, typedIn, typedMatches } from "./settings.ts"
import type { DashState } from "./state.ts"
import type { ProfileRow, ProfilesMenu } from "./types.ts"

type Hex = `#${string}`

/** What the dialog before deleting a profile shows (dashboard/service.py delete_profile_info). */
export interface DeleteProfileData {
  key: string
  name: string
  note: Segs
  word: string // what to type: its name
}

export const MENU_WIDTH = 64 // at most: a narrower window's menu is the window's width

type Item = { kind: "profile"; row: ProfileRow } | { kind: "new" } | { kind: "settings" }

/** One row of the menu, as styled text fitted to the menu's width. */
function rowSegs(row: ProfileRow, width: number, highlighted: boolean): Segs {
  const out: Segs = []
  out.push([highlighted ? "▌" : " ", DASH.focus])
  out.push([row.current ? " ● " : "   ", `bold ${DASH.good}`])
  out.push([`${row.number}  `, DASH.faint])
  const tags: Segs = []
  for (const p of row.platforms) tags.push([`${p.short} `, `bold ${p.color}`])
  if (!row.platforms.length) tags.push(["nothing connected ", DASH.muted])
  const unread: Segs = row.unread ? [[`${row.unread} new `, `bold ${DASH.bad}`]] : []
  const remove: Segs = !row.current && !row.main ? [[" Delete ", highlighted ? `${DASH.text} on ${mix(DASH.bad, DASH.cursor, 0.55)}` : DASH.faint]] : []
  const right = [...tags, ...unread, ...(remove.length ? [[" ", ""] as [string, string]] : []), ...remove]
  const used = cellLen(out.map((x) => x[0]).join("")) + cellLen(right.map((x) => x[0]).join("")) + 2
  let name = row.name
  const room = Math.max(width - used, 8)
  if (cellLen(name) > room) name = truncate(name, room, "…") // (by the columns it takes: a CJK letter is two)
  out.push([name, row.current ? `bold ${DASH.text}` : highlighted ? DASH.text : DASH.muted])
  out.push([" ".repeat(Math.max(width - used - cellLen(name) + 2, 1)), ""])
  return [...out, ...right]
}

interface MenuProps extends RootProps {
  onKey: (key: Key) => boolean
  onMouse: (key: Key) => boolean
}

/** The menu over everything: the keys and the mouse reach only it while it's open, and a click outside it closes it. */
const Menu = definePrimitive({
  name: "profile-menu",
  state: (_context: PrimitiveContext<MenuProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => ({
    Root,
    Box: slot("box", {
      trap: true,
      keys: (key: Key, part) => part.props.onKey(key),
      mouse: (key: Key, part) => part.props.onMouse(key),
    }),
  }),
})

/** The highlighted item in each open menu (by its data). */
const highlighted = new WeakMap<ProfilesMenu, number>()

/** The menu, under the profile button: every profile (its number picks it), New profile, and this profile's settings.
 * The arrows move, Enter opens, Del (a Mac's delete) deletes, p or Esc closes. */
export function profilesDialog(frame: Frame, s: DashState, data: ProfilesMenu, close: () => void) {
  const current = data.rows.find((r) => r.current)
  const items: Item[] = [...data.rows.map((row) => ({ kind: "profile", row }) as Item), { kind: "new" }]
  if (current) items.push({ kind: "settings" })
  if (!highlighted.has(data)) highlighted.set(data, Math.max(data.rows.findIndex((r) => r.current), 0))
  const index = highlighted.get(data)!
  const pick = (i: number) => {
    highlighted.set(data, i)
    frame.redraw()
  }
  const screen = frame.rect
  const menu = Math.min(MENU_WIDTH, screen.columns)
  const width = menu - 4
  // under its button, and inside the window
  const button = placed.get(focusId("profile-button"))
  const left = Math.max(Math.min(button?.x ?? 1, screen.columns - menu), 0)
  const top = button ? button.y + button.rows : 1
  const run = (item: Item | undefined, remove = false) => {
    if (!item || (remove && item.kind !== "profile")) return
    if (remove && item.kind === "profile" && item.row.why) {
      // this window's own profile, the first one, or one open in another window: say why, and stay in the menu
      s.bridge.emit("toast", { title: "Can't delete it", body: item.row.why, severity: "warning", timeout: 10 })
      return
    }
    if (data.demo) {
      close()
      s.bridge.emit("toast", { title: "Demo mode", body: "Profiles can't be switched, added or deleted in the demo.", severity: "info", timeout: 5 })
      return
    }
    if (item.kind === "new") {
      close()
      return s.nav.onboard("new", s.tab)
    }
    if (item.kind === "settings") {
      close()
      return s.nav.onboard("settings", s.tab)
    }
    if (remove) return void s.openDialog("delete_profile", s.bridge.call("delete_profile_info", item.row.key))
    s.showProfile(item.row.key)
  }
  const onKey = (key: Key) => {
    const n = items.length
    if (matchesShortcut(key, "ctrl+q") || matchesShortcut(key, "ctrl+c")) s.quit(0) // (as anywhere in the window)
    else if (key.name === "escape") close()
    else if (key.name === "up") pick((index - 1 + n) % n)
    else if (key.name === "down") pick((index + 1) % n)
    else if (isPress(key)) run(items[index])
    else if (key.name === "delete" || key.name === "backspace") run(items[index], true)
    else if (key.name === "char" && /^[1-9]$/.test(key.text) && Number(key.text) <= data.rows.length) run(items[Number(key.text) - 1])
    else if (key.name === "char" && key.text === "p") close()
    else if (key.name === "pageup" || key.name === "pagedown") return true // (the menu doesn't scroll, and the tab under it mustn't)
    else return false
    return true
  }
  const sub = wrapSegs([["one for each channel: its own accounts, stats and log-ins", DASH.faint]], width - 1)
  const hint = wrapSegs([["↑↓ pick   Enter opens   Del deletes   Esc closes", DASH.faint]], width - 2)
  const actions = [" +  New profile", ...(current ? [` ›  ${data.onboarded ? "Settings for" : "Set up"} ${current.name}`] : [])]
  const rows = 1 + sub.length + 1 + data.rows.length + 2 + actions.length + 1 + hint.length
  const box: Rect = { x: left, y: top, columns: menu, rows: Math.min(rows + 2, screen.rows - top) }
  const inside = (x: number, y: number) => x >= box.x && x < box.x + box.columns && y >= box.y && y < box.y + box.rows
  const onMouse = (key: Key) => {
    const m = key.mouse
    if (m && isPress(key) && !inside(m.x, m.y)) close()
    return true // nothing under the menu takes the mouse while it's open
  }
  dim(frame, screen, 0.35) // the window behind, a little darker
  Menu.Root(frame, { id: "profile-menu", label: "Profiles", onKey, onMouse }, (root) => {
    Menu.Box(root, screen, () => {
      clip.push(box, DASH.overlay)
      try {
        fillRect(frame, box, { bg: DASH.overlay as Hex })
        // a hairline over it, against the header
        put(frame, box.x, box.y, "▀".repeat(box.columns), { fg: mix(DASH.overlay, "#ffffff", 0.12) as Hex })
        const x = box.x + 2
        let y = box.y + 1
        put(frame, x, y++, " PROFILES", { fg: "#ffffff" as Hex, bold: true })
        sub.forEach((line) => segs(frame, x + 1, y++, line, { width: width - 1 }))
        y++
        // a profile's row: a click opens it, or deletes it on its Delete
        data.rows.forEach((row, i) => {
          const rowRect = { x, y, columns: width, rows: 1 }
          // where Delete is drawn on this row, the whole pill (-1: it has none)
          const drawn = rowSegs(row, width, i === index)
          const pill = drawn.findIndex((sg) => sg[0] === " Delete ")
          const removeAt = pill < 0 ? -1 : cellLen(drawn.slice(0, pill).map((sg) => sg[0]).join(""))
          const mouse = (key: Key) => {
            const m = key.mouse
            if (!m) return false
            if (m.action === "move") {
              if (index !== i) pick(i)
              return true
            }
            if (!isPress(key)) return false
            run(items[i], removeAt >= 0 && m.x - x >= removeAt)
            return true
          }
          control(frame, `profile-menu-${i}`, rowRect, { focusable: false, mouse, label: row.name }, () => {
            const on = i === index
            const draw = () => segs(frame, x, rowRect.y, rowSegs(row, width, on), { base: DASH.text, width })
            if (on) {
              fillRect(frame, rowRect, { bg: DASH.cursor as Hex })
              clip.on(DASH.cursor, draw)
            } else draw()
          })
          y++
        })
        y++
        put(frame, x, y++, "─".repeat(width), { fg: DASH.border as Hex })
        actions.forEach((label, k) => {
          const i = data.rows.length + k
          const rowRect = { x, y, columns: width, rows: 1 }
          const mouse = (key: Key) => {
            const m = key.mouse
            if (!m) return false
            if (m.action === "move") {
              if (index !== i) pick(i)
              return true
            }
            if (!isPress(key)) return false
            run(items[i])
            return true
          }
          control(frame, `profile-menu-${i}`, rowRect, { focusable: false, mouse, label: label.trim() }, () => {
            const on = i === index
            const draw = () => {
              const c = put(frame, x, rowRect.y, on ? "▌" : " ", { fg: DASH.focus as Hex })
              put(frame, c, rowRect.y, label, { fg: (on ? DASH.text : DASH.muted) as Hex }, rowRect)
            }
            if (on) {
              fillRect(frame, rowRect, { bg: DASH.cursor as Hex })
              clip.on(DASH.cursor, draw)
            } else draw()
          })
          y++
        })
        y++
        hint.forEach((line) => segs(frame, x + 2, y++, line, { width: width - 2 }))
      } finally {
        clip.pop()
      }
    })
  })
}

/** Are you sure? Deleting a profile takes it out of ReelForge once you type its name: its folder moves whole into
 * backups, and Restore on the Settings tab puts it back. */
export function deleteProfileDialog(frame: Frame, s: DashState, data: DeleteProfileData, close: () => void) {
  firstFocus(frame, data, "dp-word/field")
  const done = closing(frame, data, close)
  const t = typedIn(data)
  const ok = typedMatches(t.typed, data.word)
  const go = () => {
    if (!typedMatches(t.typed, data.word)) return
    done()
    s.bridge.send("delete_profile", data.key, t.typed)
  }
  ask(frame, "delete-profile", { title: `DELETE ${data.name.toUpperCase()}`, width: 84, onClose: done, titleColor: DASH.bad }, data.note, CONFIRM_ROWS + 2, (x, y, w) => {
    confirmBox(frame, "dp-word", x, y, w, data.word, t.typed, (typed) => (t.typed = typed), go)
    dialogButtons(frame, x, y + CONFIRM_ROWS + 1, [
      { id: "dp-cancel", label: "Cancel", onPress: done },
      { id: "dp-delete", label: `Delete ${data.name}`, variant: "error", disabled: !ok, onPress: go },
    ])
  })
}
