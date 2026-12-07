// A table (headings, rows of styled cells, one highlighted row) and a list of options (each one or more lines). Both
// scroll with the wheel, keep the highlighted one in view, and take the arrows while they have the keyboard: Enter (or
// a click on the highlighted one) opens it. A table's headings sort it: click one, or Tab to them, pick one with Left
// and Right, and press Enter.

import type { Frame, Key, Rect } from "tui"
import { pad, segsLen, type Segs } from "../lib/styled.ts"
import { DASH, mix } from "../theme.ts"
import { clip, fillRect, put } from "./clip.ts"
import { control, isPress, segs } from "./control.ts"

type Hex = `#${string}`

export interface Column {
  key: string
  label: Segs
  width: number
  right: boolean
}

export interface Row {
  key: string | null
  cells: Segs[]
}

export interface TableData {
  columns: Column[]
  rows: Row[]
  /** What to say under the headings while there are no rows: what goes here, and what to do to get one. */
  empty?: string
}

export interface Option {
  id: string
  lines: Segs[]
  disabled?: boolean
}

const NARROWEST = 24 // columns the stretching column keeps in a table too narrow for all of its columns
const SORTED = /[▲▼]/ // a heading the table is sorted by carries its arrow

/** A column as drawn: `at` is where its cells are in each row. */
export interface Placed extends Column {
  at: number
}

/** The columns, the stretching one widened to take whatever room the others leave. Each is at least as wide as its
 * heading. In a table too narrow for them all the stretching one gives way instead, down to NARROWEST columns, and if
 * they still don't fit, whole columns after it go from the right (never the one it's sorted by), so the table's edge
 * never cuts a number or a heading in half. */
export function stretched(columns: Column[], width: number, key: string, hold?: string | null): Placed[] {
  const used = (cols: Placed[]) => cols.reduce((n, c) => n + c.width + 2, 0) + 1 // 1: the scrollbar
  const fitTo = (cols: Placed[]): Placed[] => {
    const extra = width - used(cols)
    return cols.map((c) => (c.key === key ? { ...c, width: extra > 0 ? c.width + extra : Math.max(c.width + extra, Math.min(c.width, NARROWEST)) } : c))
  }
  let keep: Placed[] = columns.map((c, at) => ({ ...c, at, width: Math.max(c.width, segsLen(c.label)) }))
  if (!width) return keep
  let out = fitTo(keep)
  const from = keep.findIndex((c) => c.key === key)
  for (let i = keep.length - 1; from >= 0 && i > from && used(out) > width; i--) {
    const c = keep[i]!
    if (c.key === hold || SORTED.test(c.label.map((x) => x[0]).join(""))) continue
    keep = keep.filter((x) => x !== c)
    out = fitTo(keep)
  }
  return out
}

const offsets = new Map<string, number>()
const headAt = new Map<string, string>() // the heading the keyboard is on, by its column's key
const following = new Map<string, string | null>() // the option each list last brought into view

function move(key: Key, index: number, count: number, page: number): number | null {
  switch (key.name) {
    case "up":
      return Math.max(index - 1, 0)
    case "down":
      return Math.min(index + 1, count - 1)
    case "pageup":
      return Math.max(index - page, 0)
    case "pagedown":
      return Math.min(index + page, count - 1)
    case "home":
      return 0
    case "end":
      return count - 1
  }
  return null
}

function paging(key: Key): boolean {
  return key.name === "pageup" || key.name === "pagedown"
}

/** Keeps `index` in a view of `shown` rows from `offset`. */
function follow(offset: number, index: number, shown: number, total: number): number {
  let o = offset
  if (index >= 0 && index < o) o = index
  if (index >= 0 && index >= o + shown) o = index - shown + 1
  return Math.max(0, Math.min(o, Math.max(0, total - shown)))
}

/** A new window starts every table and list at its top. */
export function resetLists() {
  offsets.clear()
  headAt.clear()
  following.clear()
}

export interface TableOptions {
  selected?: string | null
  onSelect?: (key: string | null) => void
  onActivate?: (key: string) => void
  onSort?: (column: string) => void
  /** Shows the highlighted row even while the table doesn't have the keyboard. */
  cursor?: boolean
  /** The column that takes the room left over (the title, unless given). */
  stretch?: string
  zebra?: boolean
}

/** A table in `rect`: its headings on the first row, its rows under them. */
export function table(frame: Frame, id: string, rect: Rect, data: TableData | undefined, o: TableOptions = {}) {
  if (!data || rect.rows < 1) return
  const rows = data.rows
  const keys = rows.map((r) => r.key)
  const index = o.selected ? keys.indexOf(o.selected) : -1
  const shown = Math.max(0, rect.rows - 1)
  // the highlighted row is kept in view when it moves (or the table's height changes); otherwise the wheel's scroll
  // stays where the wheel put it
  const seen = `${o.selected ?? ""}|${shown}`
  const moved = following.get(id) !== seen
  following.set(id, seen)
  const start = offsets.get(id) ?? 0
  const offset = moved ? follow(start, index, shown, rows.length) : Math.max(0, Math.min(start, Math.max(0, rows.length - shown)))
  offsets.set(id, offset)
  const over = rows.length > shown
  const width = rect.columns - (over ? 1 : 0)
  const cols = stretched(data.columns, width, o.stretch ?? "title", headAt.get(id) ?? null)
  const headIndex = () => Math.max(0, cols.findIndex((c) => c.key === headAt.get(id)))
  // the headings: each one sorts by its column
  const headRect = { x: rect.x, y: rect.y, columns: rect.columns, rows: 1 }
  const sortable = Boolean(o.onSort)
  const where: [number, number, string][] = []
  {
    let x = rect.x + 1
    for (const c of cols) {
      where.push([x, x + c.width, c.key])
      x += c.width + 2
    }
  }
  control(
    frame,
    `${id}-head`,
    headRect,
    {
      focusable: sortable,
      keys: (key) => {
        const at = headIndex()
        if (key.name === "left" || key.name === "right") {
          const next = cols[Math.max(0, Math.min(cols.length - 1, at + (key.name === "left" ? -1 : 1)))]
          if (next) headAt.set(id, next.key)
          return true
        }
        if (isPress(key) && cols[at]) {
          o.onSort?.(cols[at]!.key)
          return true
        }
        return false
      },
      mouse: (key) => {
        if (!sortable || !isPress(key) || !key.mouse) return false
        const hit = where.find(([a, b]) => key.mouse!.x >= a && key.mouse!.x < b)
        if (hit) o.onSort?.(hit[2])
        return Boolean(hit)
      },
    },
    (focused) => {
      if (!focused) headAt.delete(id)
      const at = headIndex()
      cols.forEach((c, i) => {
        const [x] = where[i]!
        const label = pad(c.label, c.width, c.right)
        const keyboard = focused && i === at
        const base = keyboard ? `bold underline ${DASH.focus} on ${DASH.raised}` : `bold ${DASH.muted}`
        segs(frame, x, rect.y, label.map((s) => [s[0], keyboard ? base : s[1] ? `bold ${s[1]}` : base]), { width: c.width })
      })
    },
  )
  // the rows
  const body = { x: rect.x, y: rect.y + 1, columns: rect.columns, rows: shown }
  if (!rows.length) {
    if (data.empty) put(frame, rect.x + 1, rect.y + 1, data.empty, { fg: DASH.faint as Hex }, body)
    return
  }
  control(
    frame,
    id,
    body,
    {
      keys: (key) => {
        const i = move(key, Math.max(index, 0), rows.length, Math.max(1, shown - 1))
        // (Page Up or Page Down that can't move the highlight goes on to the view round the table)
        if (i !== null && i === index && paging(key)) return false
        if (i !== null) {
          o.onSelect?.(keys[i] ?? null)
          return true
        }
        if (isPress(key) && o.selected) {
          o.onActivate?.(o.selected)
          return true
        }
        return false
      },
      mouse: (key) => {
        const m = key.mouse
        if (!m) return false
        if (m.action === "scroll-up" || m.action === "scroll-down") {
          // (one that can't move that way leaves the wheel to the view round it)
          const from = offsets.get(id) ?? offset // (a second notch before the next frame goes on from the first)
          const next = Math.max(0, Math.min(Math.max(0, rows.length - shown), from + (m.action === "scroll-up" ? -3 : 3)))
          offsets.set(id, next)
          return next !== from
        }
        if (!isPress(key)) return false
        const row = rows[offset + m.y - body.y]
        if (!row?.key) return false
        if (row.key === o.selected) o.onActivate?.(row.key)
        else o.onSelect?.(row.key)
        return true
      },
    },
    (focused) => {
      for (let r = 0; r < shown && offset + r < rows.length; r++) {
        const row = rows[offset + r]!
        const y = body.y + r
        const here = row.key !== null && row.key === o.selected && (focused || o.cursor)
        const hover = frame.pointer.y === y && frame.pointer.x >= rect.x && frame.pointer.x < rect.x + width && clip.has(frame.pointer.x, y)
        const bg = here ? (focused ? DASH.cursor : DASH.cursorIdle) : hover ? mix(clip.ground, "#ffffff", 0.04) : o.zebra && r % 2 ? mix(clip.ground, "#ffffff", 0.015) : null
        const line = { x: rect.x, y, columns: width, rows: 1 }
        const paint = () => {
          put(frame, rect.x, y, here ? "▌" : " ", { fg: (focused ? DASH.focus : DASH.faint) as Hex })
          cols.forEach((c, i) => {
            const cell = row.cells[c.at] ?? []
            segs(frame, where[i]![0], y, pad(cell, c.width, c.right), { width: c.width })
          })
        }
        if (bg) {
          fillRect(frame, line, { bg: bg as Hex })
          clip.on(bg, paint)
        } else paint()
      }
      if (over) scrollbar(frame, rect.x + rect.columns - 1, body.y, shown, rows.length, offset)
    },
  )
}

/** A thin one-column scrollbar: `shown` of `total` rows, from `offset`. */
export function scrollbar(frame: Frame, x: number, y: number, shown: number, total: number, offset: number) {
  if (total <= shown || shown <= 0) return
  const size = Math.max(1, Math.round((shown / total) * shown))
  const start = Math.min(shown - size, Math.round((offset / Math.max(total - shown, 1)) * (shown - size)))
  for (let i = 0; i < shown; i++) {
    const thumb = i >= start && i < start + size
    put(frame, x, y + i, thumb ? "┃" : "│", { fg: (thumb ? mix(clip.ground, DASH.muted, 0.6) : mix(clip.ground, DASH.border, 0.9)) as Hex })
  }
}

export interface OptionsOptions {
  selected?: string | null
  onSelect?: (id: string) => void
  onActivate?: (id: string) => void
  /** One click on an option opens it (a notification); otherwise the first click highlights it and a second opens. */
  clickOpens?: boolean
  onDelete?: (id: string) => void
  /** A blank line after each option. */
  spaced?: boolean
  /** No row backgrounds: only the lit edge marks the highlighted one. */
  flat?: boolean
  /** Drawn at the right of each option (a notification's ×): what it draws, what a click on it does, and first: beside
   * its first line (the middle one unless so). */
  aside?: { text: string; press: (id: string) => void; first?: boolean }
  /** Shows the highlighted option even while the list doesn't have the keyboard. */
  cursor?: boolean
}

/** A list of options in `rect`, each its lines; returns nothing (it takes the rect). */
export function optionList(frame: Frame, id: string, rect: Rect, items: Option[], o: OptionsOptions = {}) {
  const heights = items.map((it) => it.lines.length + (o.spaced ? 1 : 0))
  const total = heights.reduce((a, b) => a + b, 0)
  const index = o.selected ? items.findIndex((it) => it.id === o.selected) : -1
  const tops: number[] = []
  let acc = 0
  for (const h of heights) {
    tops.push(acc)
    acc += h
  }
  let offset = offsets.get(id) ?? 0
  // the highlighted one is brought into view when it changes (the wheel can scroll it away after that)
  const moved = following.get(id) !== (o.selected ?? null)
  following.set(id, o.selected ?? null)
  if (index >= 0 && moved) {
    const top = tops[index]!
    const bottom = top + (items[index]!.lines.length)
    if (top < offset) offset = top
    if (bottom > offset + rect.rows) offset = bottom - rect.rows
  }
  offset = Math.max(0, Math.min(offset, Math.max(0, total - rect.rows)))
  offsets.set(id, offset)
  const over = total > rect.rows
  const width = rect.columns - (over ? 1 : 0)
  const at = (y: number) => {
    const line = y - rect.y + offset
    return tops.findIndex((t, i) => line >= t && line < t + items[i]!.lines.length)
  }
  control(
    frame,
    id,
    rect,
    {
      keys: (key) => {
        let i = move(key, Math.max(index, 0), items.length, 3)
        if (i !== null && i === index && paging(key)) return false // (on to the view round the list)
        if (i !== null) {
          // past the ones that can't be picked, the way the keys went (or back, at an end)
          const step = i < index || key.name === "home" ? (key.name === "home" ? 1 : -1) : 1
          while (items[i]?.disabled && items[i + step]) i += step
          while (items[i]?.disabled && items[i - step]) i -= step
          const it = items[i]
          if (it && !it.disabled) o.onSelect?.(it.id)
          return true
        }
        if (isPress(key) && o.selected && !items.find((it) => it.id === o.selected)?.disabled) {
          o.onActivate?.(o.selected)
          return true
        }
        if ((key.name === "delete" || key.name === "backspace") && o.selected && o.onDelete) {
          o.onDelete(o.selected)
          return true
        }
        return false
      },
      mouse: (key) => {
        const m = key.mouse
        if (!m) return false
        if (m.action === "scroll-up" || m.action === "scroll-down") {
          const from = offsets.get(id) ?? offset
          const next = Math.max(0, Math.min(Math.max(0, total - rect.rows), from + (m.action === "scroll-up" ? -3 : 3)))
          offsets.set(id, next)
          return next !== from
        }
        if (!isPress(key)) return false
        const i = at(m.y)
        const it = items[i]
        if (!it || it.disabled) return false
        if (o.aside && m.x >= rect.x + width - 3) {
          o.aside.press(it.id)
          return true
        }
        if (o.clickOpens || it.id === o.selected) o.onActivate?.(it.id)
        else o.onSelect?.(it.id)
        return true
      },
    },
    (focused) => {
      items.forEach((it, i) => {
        const here = it.id === o.selected && (focused || o.cursor)
        const hover = at(frame.pointer.y) === i && frame.pointer.x >= rect.x && frame.pointer.x < rect.x + width && clip.has(frame.pointer.x, frame.pointer.y)
        const bg = here && !o.flat ? (focused ? DASH.cursor : DASH.cursorIdle) : hover && !o.flat ? mix(clip.ground, "#ffffff", 0.04) : null
        it.lines.forEach((line, k) => {
          const y = rect.y + tops[i]! + k - offset
          if (y < rect.y || y >= rect.y + rect.rows) return
          const draw = () => {
            put(frame, rect.x, y, here ? "▌" : " ", { fg: (focused ? DASH.focus : DASH.faint) as Hex })
            segs(frame, rect.x + 2, y, line, { width: width - 2 - (o.aside ? 3 : 0), base: it.disabled ? DASH.faint : undefined })
            // (first: beside the option's first line, a notification's title; red under the pointer, as what it does)
            if (o.aside && k === (o.aside.first ? 0 : Math.floor((it.lines.length - 1) / 2))) {
              const over = hover && frame.pointer.x >= rect.x + width - 3
              put(frame, rect.x + width - 2, y, o.aside.text, { fg: (over ? DASH.bad : DASH.faint) as Hex, bold: over })
            }
          }
          if (bg) {
            fillRect(frame, { x: rect.x, y, columns: width, rows: 1 }, { bg: bg as Hex })
            clip.on(bg, draw)
          } else draw()
        })
      })
      if (over) scrollbar(frame, rect.x + rect.columns - 1, rect.y, rect.rows, total, offset)
    },
  )
}
