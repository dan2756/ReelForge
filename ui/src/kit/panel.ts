// Panels, dialogs, pop-ups and a view that scrolls: the window's surfaces. A panel is a block of the panel colour with
// its corners cut a pixel, on the black of the window; a dialog is the overlay tone over everything, with the window
// dimmed behind it; pop-ups stack at the top right and go by themselves.

import { definePrimitive, matchesShortcut, type Frame, type PrimitiveContext, type Key, type Rect, type RootProps } from "tui"
import { cellLen, wrappedRows, type Segs } from "../lib/styled.ts"
import { DASH, PICKED, hex, mix, rgbOf } from "../theme.ts"
import { clip, fillRect, put } from "./clip.ts"
import { button, control, currentWheel, isPress, placed, resetControls, segs, withWheel } from "./control.ts"
import { resetFields } from "./fields.ts"
import { resetLists } from "./lists.ts"
import { picture, shown } from "./pixels.ts"
import { redrawIn, resetMotion, tween } from "./motion.ts"

type Hex = `#${string}`


export interface PanelOptions {
  /** Pixels drawn on the panel before it's written to the screen: a curve, bars, big numbers. */
  pixels?: (inner: Rect) => void
  /** Framed in amber for a few seconds: what a clicked notification is about. */
  picked?: boolean
  /** Cells of room inside it, [rows, columns]: [1, 2] unless given. */
  pad?: [number, number]
  /** Its colour (the panel colour unless given). */
  color?: string
}

/** A panel: its ground, its pixels, then `body` draws its words inside (on the panel's colour, inside its padding). */
export function panel(frame: Frame, rect: Rect, o: PanelOptions, body?: (inner: Rect) => void) {
  if (rect.columns <= 0 || rect.rows <= 0) return
  const [py, px] = o.pad ?? [1, 2]
  const inner = { x: rect.x + px, y: rect.y + py, columns: Math.max(0, rect.columns - 2 * px), rows: Math.max(0, rect.rows - 2 * py) }
  const color = o.color ?? DASH.surface
  picture.panel(rect, rgbOf(color))
  o.pixels?.(inner)
  if (o.picked) {
    const c = rgbOf(PICKED)
    const top = rect.y * 2
    const bottom = (rect.y + rect.rows) * 2
    picture.block(rect.x + 1, top, rect.x + rect.columns - 1, top + 1, c)
    picture.block(rect.x + 1, bottom - 1, rect.x + rect.columns - 1, bottom, c)
    picture.block(rect.x, top + 1, rect.x + 1, bottom - 1, c)
    picture.block(rect.x + rect.columns - 1, top + 1, rect.x + rect.columns, bottom - 1, c)
  }
  picture.flush(frame, rect)
  if (!body) return
  clip.push(rect, shown(color)) // the words sit on the colour its pixels show, with no seam round them
  try {
    body(inner)
  } finally {
    clip.pop()
  }
}

/** A panel's heading: its title in bold white, then quieter words after it. Returns the column after them. */
export function heading(frame: Frame, x: number, y: number, title: string, sub?: string, width?: number): number {
  const within = width === undefined ? undefined : { x, y, columns: width, rows: 1 }
  let col = put(frame, x, y, title, { fg: "#ffffff", bold: true }, within)
  if (sub) col = put(frame, col + 2, y, sub, { fg: DASH.faint as Hex }, within)
  return col
}

/** "Reading your stats…": what a part shows until its view arrives, and what to do if nothing has come in a while. */
export function reading(frame: Frame, rect: Rect, what: string, since: number, again = "press r to read again") {
  const late = frame.time - since > READING.lateMs
  put(frame, rect.x, rect.y, `Reading ${what}…`, { fg: DASH.muted as Hex }, rect)
  // (again: what reads this part again; r reads the stats, not the notifications or the version)
  const width = Math.min(rect.columns, clip.rect.x + clip.rect.columns - rect.x) // (never past the clip's edge)
  if (late) para(frame, rect.x, rect.y + 1, width, `This is taking a while. If nothing comes, ${again}, or close ReelForge and run reelforge doctor.`, { fg: DASH.faint })
  else redrawIn(frame, READING.lateMs - (frame.time - since)) // one redraw when it's late, not 60 a second till then
}
export const READING = { lateMs: 10_000 }

/** Text wrapped at its spaces to `width`, one line per row from `y`, in a style; returns the row after it. */
export function para(frame: Frame, x: number, y: number, width: number, text: string, style: { fg?: string; bold?: boolean } = {}): number {
  let row = y
  for (const line of wrapText(text, width)) put(frame, x, row++, line, { fg: (style.fg ?? DASH.text) as Hex, bold: style.bold })
  return row
}

/** Text in lines of at most `width` columns, broken at spaces (a word longer than a line is broken inside). */
export function wrapText(text: string, width: number): string[] {
  const out: string[] = []
  const room = Math.max(1, width)
  for (const raw of text.split("\n")) {
    const indent = raw.length - raw.trimStart().length
    let line = raw.slice(0, indent)
    for (const word of raw.trimStart().split(" ")) {
      const next = line.trim() ? `${line} ${word}` : `${line}${word}`
      if (cellLen(next) <= room) line = next
      else {
        if (line.trim()) out.push(line)
        let rest = word
        while (cellLen(rest) > room) {
          // a word wider than a line, broken by the columns its letters take (a CJK letter is two)
          const chars = [...rest]
          let piece = chars.shift() ?? ""
          while (chars.length && cellLen(piece + chars[0]) <= room) piece += chars.shift()
          out.push(piece)
          rest = chars.join("")
        }
        line = rest
      }
    }
    out.push(line)
  }
  return out
}

export { wrappedRows }

// ---------------------------------------------------------------- dialogs

/** The views that scroll inside each dialog (the last time it was drawn), and those of the dialog being drawn now. */
const within = new Map<string, Set<string>>()
let drawingIn: Set<string> | null = null

/** What Ctrl+Q does inside a dialog (the window's own keys don't reach in there): the window says. */
let quitKey: () => void = () => {}
export function setQuitKey(quit: () => void) {
  quitKey = quit
}

interface ModalProps extends RootProps {
  onClose: () => void
  dismissible?: boolean
}

const Modal = definePrimitive({
  name: "modal",
  state: (_context: PrimitiveContext<ModalProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => ({
    Root,
    Box: slot("box", {
      trap: true,
      keys: (key: Key, part) => {
        if (key.name === "escape" && part.props.dismissible !== false) {
          part.props.onClose()
          return true
        }
        // Ctrl+Q quits from inside a dialog too, as it does anywhere in the window
        if (matchesShortcut(key, "ctrl+q") || matchesShortcut(key, "ctrl+c")) {
          quitKey()
          return true
        }
        // (nothing behind a dialog takes keys, the window's own included: Page Up and Page Down scroll what scrolls in
        // it from here, the views named after it, never the tab behind it)
        if (key.name === "pageup" || key.name === "pagedown") {
          const inside = within.get(part.props.id ?? "") ?? new Set<string>()
          for (const [id, page] of [...pages].reverse()) if (inside.has(id) && page(key)) return true
        }
        return false
      },
    }),
  }),
})

export interface ModalOptions {
  title?: string
  /** Columns wide (it's never wider than the window allows). */
  width: number
  /** Rows tall: what its body needs (it scrolls when the window has less). */
  rows: number
  onClose: () => void
  dismissible?: boolean
  /** The colour of its title (a red one for what can't be undone). */
  titleColor?: string
}

/** Columns a dialog's words get in a window this wide. */
export const modalRoom = (width: number, windowWidth: number) => Math.min(width, Math.floor(windowWidth * 0.95)) - 6

/** A dialog over everything: the window dims behind it, keys and the mouse reach only it, Esc closes it. Its body is
 * drawn inside it and scrolls (Page Up / Page Down, the wheel) when the window is shorter than it. */
export function modal(frame: Frame, id: string, o: ModalOptions, body: (inner: Rect) => void) {
  const screen = frame.rect
  const fade = tween(frame, `${id}:fade`, 1, { from: 0, ms: 180 })
  // the window behind, dimmed
  dim(frame, screen, 0.55 * fade)
  const width = Math.min(o.width, Math.floor(screen.columns * 0.95), screen.columns - 2)
  const want = o.rows + (o.title ? 2 : 0) + 2
  const height = Math.min(want, screen.rows - 2)
  const box = { x: Math.floor((screen.columns - width) / 2), y: Math.max(1, Math.floor((screen.rows - height) / 2)), columns: width, rows: height }
  Modal.Root(frame, { id, label: o.title, onClose: o.onClose, dismissible: o.dismissible }, (root) => {
    Modal.Box(root, box, () => {
      clip.push(box, DASH.overlay)
      try {
        fillRect(frame, box, { bg: DASH.overlay as Hex })
        // a hairline round it, on the dimmed window
        for (let x = box.x; x < box.x + box.columns; x++) {
          put(frame, x, box.y, "▀", { fg: mix(DASH.overlay, "#ffffff", 0.12) as Hex, bg: DASH.overlay as Hex })
        }
        let top = box.y + 1
        if (o.title) {
          put(frame, box.x + 3, top, o.title, { fg: (o.titleColor ?? "#ffffff") as Hex, bold: true }, box)
          top += 2
        }
        const inner = { x: box.x + 3, y: top, columns: box.columns - 6, rows: box.y + box.rows - 1 - top }
        // the views that scroll inside it, whatever their names: Page Up and Page Down go to them
        const outer = drawingIn
        drawingIn = new Set()
        within.set(id, drawingIn)
        try {
          scroller(frame, `${id}:body`, inner, o.rows, body)
        } finally {
          drawingIn = outer
        }
      } finally {
        clip.pop()
      }
    })
  })
}

/** The buttons along a dialog's foot, from the left; returns the column after them. */
export function dialogButtons(frame: Frame, x: number, y: number, list: { id: string; label: string; onPress: () => void; variant?: import("./control.ts").Variant; disabled?: boolean }[]): number {
  let col = x
  for (const b of list) col = button(frame, b.id, col, y, b.label, b.onPress, { variant: b.variant, disabled: b.disabled }) + 2
  return col
}

/** Darkens what's drawn in a rect toward black (the window behind a dialog). */
export function dim(frame: Frame, rect: Rect, amount: number) {
  if (amount <= 0.01) return
  const { cells, styles } = frame
  const r = clip.cut(rect)
  if (!r) return
  const cache = new Map<number, number>()
  for (let y = r.y; y < r.y + r.rows; y++)
    for (let x = r.x; x < r.x + r.columns; x++) {
      const at = y * cells.columns + x
      const id = cells.styles[at] ?? 0
      let out = cache.get(id)
      if (out === undefined) {
        if (id & 0x80000000) out = styles.rgb(darken(unpack((id >>> 15) & 0x7fff), amount), darken(unpack(id & 0x7fff), amount))
        else {
          const a = styles.attributes[id] ?? 0
          out = styles.style({
            fg: hex(darken(plainColor(styles.foregrounds[id], 0xededed), amount)),
            bg: hex(darken(plainColor(styles.backgrounds[id], 0x000000), amount)),
            bold: (a & 1) !== 0,
            italic: (a & 4) !== 0,
            underline: (a & 8) !== 0,
            strikethrough: (a & 32) !== 0,
          })
        }
        cache.set(id, out)
      }
      cells.styles[at] = out
    }
}

function darken(color: number, amount: number): number {
  const k = 1 - amount
  return (Math.round(((color >> 16) & 255) * k) << 16) | (Math.round(((color >> 8) & 255) * k) << 8) | Math.round((color & 255) * k)
}

/** A colour of 5 bits a channel (a packed style's), as 0xrrggbb. */
function unpack(value: number): number {
  const r = (value >> 10) & 0x1f
  const g = (value >> 5) & 0x1f
  const b = value & 0x1f
  return (((r << 3) | (r >> 2)) << 16) | (((g << 3) | (g >> 2)) << 8) | ((b << 3) | (b >> 2))
}

/** A style's colour as tui keeps it (RGB | 0xrrggbb, a palette index, or -1), as 0xrrggbb. */
function plainColor(value: number | undefined, fallback: number): number {
  return value !== undefined && value >= 0x1000000 ? value & 0xffffff : fallback
}

// ---------------------------------------------------------------- a view that scrolls

const offsets = new Map<string, number>()
const lastFocus = new Map<string, string>()

/** Content `total` rows tall in a view `rect` tall: drawn at its scrolled position, clipped to the view, with a thin
 * bar at the right when it's taller. The wheel, Page Up and Page Down scroll it, and Tab moving to a control outside
 * the view brings that control into it. `body` gets the content's rect (its top above the view when scrolled). */
export function scroller(frame: Frame, id: string, rect: Rect, total: number, body: (content: Rect) => void) {
  const over = total > rect.rows
  const room = over ? rect.columns - 1 : rect.columns
  const max = Math.max(0, total - rect.rows)
  let offset = Math.min(offsets.get(id) ?? 0, max)
  /** Scroll to `to`: true when the view moved. */
  const scroll = (to: number) => {
    const next = Math.max(0, Math.min(max, to))
    if (next === offset) return false
    offsets.set(id, next)
    offset = next // (a second notch before the next frame goes on from here)
    return true
  }
  // the wheel anywhere over the view, and over the controls in it that don't scroll themselves (with nothing to
  // scroll, it does nothing: never an arrow key for what's under it)
  // ... and at its end (or with nothing to scroll) it goes on to the view round this one
  const outer = currentWheel()
  const wheel = (key: Key) => {
    const a = key.mouse?.action
    if (a !== "scroll-up" && a !== "scroll-down") return false
    return (over && scroll(offset + (a === "scroll-up" ? -3 : 3))) || (outer ? outer(key) : true)
  }
  if (over) control(frame, `${id}:wheel`, rect, { focusable: false, mouse: wheel }, () => {})
  const content = { x: rect.x, y: rect.y - offset, columns: room, rows: Math.max(total, rect.rows) }
  clip.push(rect)
  const before = new Set(placed.keys())
  try {
    withWheel(wheel, () => body(content))
  } finally {
    clip.pop()
  }
  if (over) {
    // keyboard: Page Up and Page Down, and the control that has the keyboard kept in view
    const focused = frame.focused
    const at = placed.get(focused)
    if (at && focused !== lastFocus.get(id) && (!before.has(focused) || at.y >= content.y)) {
      lastFocus.set(id, focused)
      const inside = at.y >= rect.y && at.y + at.rows <= rect.y + rect.rows
      if (!inside && at.y >= content.y && at.y < content.y + content.rows) {
        scroll(at.y < rect.y ? offset - (rect.y - at.y) : offset + (at.y + at.rows - (rect.y + rect.rows)))
        frame.redraw()
      }
    }
    // the newest drawn last, and only while it's drawn: a dialog that closed or a tab left behind keeps none
    const drawn = frame.generation
    pages.delete(id)
    drawingIn?.add(id)
    pages.set(id, (key) =>
      frame.generation !== drawn ? false : key.name === "pageup" ? scroll(offset - (rect.rows - 1)) : key.name === "pagedown" ? scroll(offset + (rect.rows - 1)) : false,
    )
    const size = Math.max(1, Math.round((rect.rows / total) * rect.rows))
    const start = Math.min(rect.rows - size, Math.round((offset / Math.max(max, 1)) * (rect.rows - size)))
    for (let y = 0; y < rect.rows; y++) {
      const thumb = y >= start && y < start + size
      put(frame, rect.x + rect.columns - 1, rect.y + y, thumb ? "┃" : "│", { fg: (thumb ? mix(clip.ground, DASH.muted, 0.6) : mix(clip.ground, DASH.border, 0.9)) as Hex })
    }
  } else pages.delete(id)
}

/** Page Up / Page Down for the views that scroll, newest first: the window sends those keys here. */
export const pages = new Map<string, (key: Key) => boolean>()

/** The maps the window's parts keep between frames (what the pointer is over on a chart), emptied for each new window. */
const windowMaps: Map<unknown, unknown>[] = []

/** A map a part of the window keeps between frames, which starts empty in each new window. */
export function windowMap<K, V>(): Map<K, V> {
  const map = new Map<K, V>()
  windowMaps.push(map as Map<unknown, unknown>)
  return map
}

/** A new window starts every view that scrolls at its top, and every table, list and field as new. */
export function resetScrolls() {
  offsets.clear()
  lastFocus.clear()
  pages.clear()
  within.clear()
  for (const map of windowMaps) map.clear()
  resetLists()
  resetFields()
  resetControls()
  resetMotion()
}

/** Scroll a view to `offset`. given: the control that's about to have the keyboard there, which shouldn't scroll the
 * view to itself (a step's first field, given the keyboard as the step opens: its words above it stay in view). */
export function scrollTo(id: string, offset: number, given?: string) {
  offsets.set(id, Math.max(0, offset))
  if (given) lastFocus.set(id, given)
}

/** How far a view that scrolls is scrolled now, in rows. */
export function scrollOffset(id: string): number {
  return offsets.get(id) ?? 0
}

// ---------------------------------------------------------------- pop-ups

export interface Toast {
  title?: string
  body: string
  severity?: "info" | "success" | "warning" | "error"
  timeout?: number // seconds
}

interface Shown extends Toast {
  id: number
  at: number
}

class Toasts {
  list: Shown[] = []
  private next = 1
  private redraw: () => void = () => {}
  /** When each one goes by itself. */
  private timers = new Map<number, ReturnType<typeof setTimeout>>()

  bind(redraw: () => void) {
    this.redraw = redraw
  }

  add(t: Toast) {
    const id = this.next++
    this.list = [...this.list.slice(-3), { ...t, id, at: Date.now() }]
    const ms = (t.timeout ?? 5) * 1000
    this.timers.set(id, setTimeout(() => this.remove(id), ms))
    // (one pushed out by a newer one goes now, with its timer)
    for (const [old, timer] of this.timers) if (!this.list.some((x) => x.id === old)) (clearTimeout(timer), this.timers.delete(old))
    this.redraw()
  }

  remove(id: number) {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    this.list = this.list.filter((t) => t.id !== id)
    this.redraw()
  }

  clear() {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.list = []
  }
}

export const toasts = new Toasts()

const SEVERITY: Record<string, string> = { info: DASH.info, success: DASH.good, warning: DASH.warn, error: DASH.bad }

/** The pop-ups, at the top right under the header, newest at the bottom; a click closes one. */
export function drawToasts(frame: Frame, top: number) {
  const width = Math.min(56, frame.rect.columns - 4)
  let y = top
  for (const t of toasts.list) {
    const lines = wrapText(t.body, width - 6)
    const rows = lines.length + (t.title ? 1 : 0) + 2
    const slide = tween(frame, `toast:${t.id}`, 0, { from: 6, ms: 220 })
    const rect = { x: frame.rect.columns - width - 2 + Math.round(slide), y, columns: width, rows }
    const color = SEVERITY[t.severity ?? "info"] ?? DASH.info
    // (the row under it too: a click between two pop-ups closes the one above, never what's under them)
    const hit = { ...rect, rows: rows + 1 }
    control(frame, `toast-${t.id}`, hit, { focusable: false, mouse: (key) => (isPress(key) ? (toasts.remove(t.id), true) : false) }, () => {
      fillRect(frame, rect, { bg: DASH.overlay as Hex })
      clip.on(DASH.overlay, () => {
        for (let r = 0; r < rows; r++) put(frame, rect.x, rect.y + r, "▌", { fg: color as Hex })
        let row = rect.y + 1
        if (t.title) put(frame, rect.x + 3, row++, t.title, { fg: color as Hex, bold: true }, rect)
        for (const line of lines) put(frame, rect.x + 3, row++, line, { fg: DASH.text as Hex }, rect)
        put(frame, rect.x + rect.columns - 3, rect.y + 1, "×", { fg: DASH.faint as Hex })
      })
    })
    y += rows + 1
  }
}

/** A note in a dialog or panel: styled lines, wrapped to the width; returns the row after it. */
export function note(frame: Frame, x: number, y: number, width: number, list: Segs): number {
  const text = list.map((s) => s[0]).join("")
  if (list.every((s) => !s[2])) {
    const fg = list.find((s) => s[1])?.[1]
    return para(frame, x, y, width, text, { fg: fg?.split(" ").find((w) => w.startsWith("#")) })
  }
  segs(frame, x, y, list, { width })
  return y + 1
}
