// The notifications drawer: it slides in from the right under the inbox, beside the tab (which makes room for it) or,
// in a narrower window, over it. Newest first, each with its unread dot and icon, its title, the start of its body and
// how long ago, and a small × on its right that deletes it. Click one to go to what it's about (with the keyboard: the
// arrows, then Enter); Delete (or Backspace, a Mac's delete) deletes the highlighted one; Mark all read and Clear all
// are at the top. With nothing in it, the mascot sleeps over what it says.

import type { Frame, Rect } from "tui"
import { control, isPress, segs } from "../kit/control.ts"
import { optionList, type Option } from "../kit/lists.ts"
import { asleep } from "../kit/mascot.ts"
import { tween } from "../kit/motion.ts"
import { dim, panel, reading, wrapText } from "../kit/panel.ts"
import { cellLen, plain, segsLen, truncate, type Segs } from "../lib/styled.ts"
import { DASH } from "../theme.ts"
import { TOP_ROWS, type DashState } from "./state.ts"
import type { NotesView } from "./types.ts"

export const DRAWER_WIDTH = 52
const BESIDE = 100 // columns the tab keeps beside the open drawer; a narrower window has the drawer over the tab
const SHADOW = 2 // columns of shadow down its left edge
const CLOSE: Segs = [[" Close ", `${DASH.text} on ${DASH.raised}`, ["close_drawer"]]]
const BODY_LINES = 3 // a notification shows at most this many lines of its body
const ASIDE = 3 // the ×'s column, and a space either side
// What reads them again, for a drawer whose notifications don't come.
const AGAIN = "press n twice (closing the notifications and opening them again reads them again)"

/** Whether the open drawer sits beside the tab (which makes room for it) rather than over it. */
export function drawerBeside(windowWidth: number): boolean {
  return windowWidth - (DRAWER_WIDTH + 2) >= BESIDE
}

/** Plain text wrapped at spaces to `width` columns (a word longer than that is cut). Columns, not characters: a
 * title in Chinese or with an emoji in it takes two for each of those, and would run past the drawer's edge. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of text.split("\n")) {
    let line = ""
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word
      else if (cellLen(line) + 1 + cellLen(word) <= width) line += " " + word
      else {
        out.push(line)
        line = word
      }
      while (cellLen(line) > width) {
        const head = plain(truncate([[line]], width)) || [...line][0]! // (a column narrower than one wide character)
        out.push(head)
        line = line.slice(head.length)
      }
    }
    out.push(line)
  }
  return out
}

/** What the drawer keeps, for as long as its window lasts. openedAt: when it last opened, what "Reading your
 * notifications…" counts from. waiting: the keyboard went to Close as it opened because its list wasn't there yet: it
 * moves onto the newest notification when the list comes, unless it has been moved since. */
const own = (s: DashState) => s.keep("drawer", () => ({ openedAt: null as number | null, waiting: false }))

/** The drawer, sliding in while it's open and out when it closes. */
export function drawer(frame: Frame, s: DashState) {
  const d = own(s)
  const shown = tween(frame, "drawer", s.drawer ? 1 : 0, { ms: s.drawer ? 220 : 160 })
  if (!s.drawer) {
    d.openedAt = null
    d.waiting = false
  } else if (d.openedAt === null || frame.time < d.openedAt) {
    d.openedAt = frame.time
    // the keyboard goes into the drawer as it opens (n and the inbox give it there already; a window that starts with
    // the drawer open hasn't), on the newest notification, so Enter opens it
    if (!frame.focused.startsWith("notes")) frame.focused = "notes-list/face"
  }
  if (!s.drawer && shown <= 0.01) return
  const { columns, rows } = frame.rect
  const over = !drawerBeside(columns)
  const width = DRAWER_WIDTH + SHADOW
  const rect = { x: columns - width + Math.round((1 - shown) * width), y: TOP_ROWS, columns: width, rows: Math.max(1, rows - TOP_ROWS - 1) }
  // a soft shadow down its left edge, two columns darkening what's beside it
  dim(frame, { ...rect, columns: 1 }, 0.25)
  dim(frame, { ...rect, x: rect.x + 1, columns: 1 }, 0.55)
  const box = { ...rect, x: rect.x + SHADOW, columns: DRAWER_WIDTH }
  // what's under it doesn't take a click on it
  control(frame, "notes-ground", box, { focusable: false, mouse: (key) => isPress(key) || /^scroll/.test(key.mouse?.action ?? "") }, () => {})
  panel(frame, box, { pad: [1, 2] }, (inner) => notes(frame, { ...inner, columns: inner.columns + 1 }, s, over))
  // Over the tab, Tab stays in the drawer: what it would reach under it can't be seen.
  if (over && s.drawer) {
    const keep = frame.focusables.filter((f) => f.id.startsWith("notes"))
    frame.focusables.splice(0, frame.focusables.length, ...keep)
  }
}

function notes(frame: Frame, rect: Rect, s: DashState, over: boolean) {
  const d = own(s)
  const view = s.bridge.view<NotesView>("notes")
  const y = rect.y
  // Nothing in the list (it hasn't come, or Clear all left nothing): the keyboard goes to Close, not nowhere, and back
  // onto the newest notification when a list that hadn't come comes.
  const empty = !view?.items.length
  if (empty && /^notes-(list|tools)/.test(frame.focused)) {
    frame.focused = "notes-close/face"
    d.waiting = !view
    frame.redraw()
  } else if (!empty && d.waiting && frame.focused === "notes-close/face") {
    frame.focused = "notes-list/face"
    d.waiting = false
    frame.redraw()
  } else if (frame.focused !== "notes-close/face") d.waiting = false
  // the heading, and Close at its right (drawn by the window itself until the list comes: a drawer still reading has
  // Close for the keyboard too)
  const close = view?.close ?? CLOSE
  segs(frame, rect.x, y, view?.head, { width: rect.columns - segsLen(close) - 1, base: DASH.text })
  segs(frame, rect.x + rect.columns - segsLen(close), y, close, { focus: "notes-close" })
  segs(frame, rect.x, y + 2, view?.tools, { width: rect.columns, focus: "notes-tools" })
  const list = { ...rect, y: y + 4, rows: rect.y + rect.rows - y - 4 }
  if (!view) return reading(frame, { ...rect, y: y + 2, rows: rect.rows - 2 }, "your notifications", d.openedAt ?? frame.time, AGAIN)
  if (list.rows < 1) return
  const markW = 4
  const textW = Math.max(list.columns - 3 - markW - ASIDE, 8) // 3: the highlighted one's edge and its gap, and the scrollbar
  const items: Option[] = view.items.map((n) => {
    const title = wrap(plain(n.title), textW)
    const body = n.body ? wrap(n.body, textW).slice(0, BODY_LINES) : []
    const indent: Segs[number] = [" ".repeat(segsLen(n.mark)), ""]
    const titleStyle = `bold ${n.read ? DASH.muted : DASH.text}`
    const lines: Segs[] = [
      [...n.mark, [title[0] ?? "", titleStyle]],
      ...title.slice(1).map((t): Segs => [indent, [t, titleStyle]]),
      ...body.map((b): Segs => [indent, [b, n.read ? DASH.faint : DASH.muted]]),
      [indent, [n.ago, DASH.faint]],
    ]
    return { id: String(n.id), lines }
  })
  // the highlight is always on one of them: the newest, as the drawer opens, so n then Enter opens it
  if (items.length && !items.some((it) => it.id === s.note)) s.note = items[0]!.id
  if (!items.length) {
    const room = asleep(frame, "notes-asleep", list)
    const words = wrapText(view.empty ?? "", room.text.columns - 2)
    words.forEach((line, i) => {
      const x = room.shown ? room.text.x + Math.floor((room.text.columns - cellLen(line)) / 2) : room.text.x
      segs(frame, x, room.text.y + i, [[line, DASH.muted]])
    })
    return
  }
  const del = (id: string) => {
    // the highlight moves on to the one after it (or before, at the end), so Delete again deletes that one
    const at = items.findIndex((it) => it.id === id)
    if (s.note === id) s.set({ note: items[at + 1]?.id ?? items[at - 1]?.id ?? null })
    s.bridge.send("delete_note", Number(id))
  }
  optionList(frame, "notes-list", list, items, {
    spaced: true,
    selected: s.note,
    clickOpens: true,
    onSelect: (id) => s.set({ note: id }),
    onActivate: (id) => {
      s.bridge.send("open_note", Number(id))
      // over the tab, the drawer would hide what the notification opens: it steps aside
      if (over) s.toggleDrawer(false)
    },
    onDelete: del,
    aside: { text: "×", press: del, first: true },
  })
}

