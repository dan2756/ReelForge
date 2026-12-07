// What can be typed or chosen: a one-line field, a box of several lines, a set of choices (one, or any number), and a
// switch. The fields are tui's Input and Textarea (they edit the way a shell does, take a paste whole, and keep the
// cursor in view), drawn on the window's own field colour.

import { Input, Textarea, type Frame, type Key, type Rect } from "tui"
import { cellLen } from "../lib/styled.ts"
import { DASH, mix } from "../theme.ts"
import { clip, fillRect, grounded, put } from "./clip.ts"
import { control, isPress, placed } from "./control.ts"

type Hex = `#${string}`

/** The cells of a rect outside the clip, as they are now; the function returned puts them back. */
function outside(frame: Frame, rect: Rect): () => void {
  const { cells } = frame
  const saved: [number, number, number, number][] = []
  for (let y = rect.y; y < rect.y + rect.rows; y++)
    for (let x = rect.x; x < rect.x + rect.columns; x++) {
      if (clip.has(x, y) || x < 0 || y < 0 || x >= cells.columns || y >= cells.rows) continue
      const at = y * cells.columns + x
      saved.push([at, cells.chars[at] ?? 32, cells.styles[at] ?? 0, cells.widths[at] ?? 1])
    }
  return () => {
    for (const [at, ch, style, width] of saved) {
      cells.chars[at] = ch
      cells.styles[at] = style
      cells.widths[at] = width
    }
  }
}

/** Give every cell of a rect (inside the clip) this style, keeping its character: tui's fields draw in the terminal's
 * own colours, and this puts them on the field's. */
function restyle(frame: Frame, rect: Rect, style: number) {
  const r = clip.cut(rect)
  if (!r) return
  const { cells } = frame
  for (let y = r.y; y < r.y + r.rows; y++) for (let x = r.x; x < r.x + r.columns; x++) cells.styles[y * cells.columns + x] = style
}

export interface FieldOptions {
  placeholder?: string
  /** Enter on its own, in the field. */
  onSubmit?: (value: string) => void
  /** What a key it didn't take does (Escape, Up, Down). */
  error?: string
  label?: string
  disabled?: boolean
  secret?: boolean
}

const hadKeyboard = new Set<string>() // the fields that had the keyboard when they were last drawn

/** One line to type into, `rect.columns` wide; returns the row after it. */
export function textField(frame: Frame, id: string, rect: Rect, value: string, onChange: (value: string) => void, o: FieldOptions = {}): number {
  const r = { ...rect, rows: 1 }
  const shown = clip.cut(r)
  const focusedId = `${id}/field`
  const focused = frame.focused === focusedId
  const bg = (focused ? DASH.inputFocus : DASH.input) as Hex
  fillRect(frame, r, { bg })
  if (o.disabled) {
    put(frame, r.x + 1, r.y, value || o.placeholder || "", { fg: DASH.faint as Hex, bg })
    return r.y + 1
  }
  Input.Root(
    frame,
    {
      id,
      label: o.label,
      agent: o.secret ? "secret" : undefined,
      value,
      placeholder: o.placeholder,
      onValueChange: (v) => onChange(v),
      onSubmit: o.onSubmit ? (v) => o.onSubmit!(v) : undefined,
    },
    (root) => {
      // A field that gets the keyboard (Tab, or a click) types on at the end of what's in it; one without it shows its
      // start, not wherever its text was last scrolled to.
      if (focused && !hadKeyboard.has(focusedId)) root.state.cursor = value.length
      if (!focused) {
        root.state.cursor = 0
        root.state.offset = 0
      }
      if (focused) hadKeyboard.add(focusedId)
      else hadKeyboard.delete(focusedId)
      // (only the part inside the clip: tui's field writes every cell it's given, and takes clicks there)
      Input.Field(root, (shown && clip.cut({ x: r.x + 1, y: r.y, columns: Math.max(1, r.columns - 2), rows: 1 })) || { x: 0, y: 0, columns: 0, rows: 0 })
      // (scrolled out of view with the keyboard, its cursor would be drawn at the screen's corner)
      if (!shown && focused && frame.cursor) frame.cursor = null
    },
  )
  placed.set(focusedId, r)
  restyle(frame, { x: r.x + 1, y: r.y, columns: r.columns - 2, rows: 1 }, frame.styles.style({ fg: (value ? DASH.text : DASH.faint) as Hex, bg }))
  // the edge that says it has the keyboard
  put(frame, r.x, r.y, focused ? "▎" : " ", { fg: DASH.focus as Hex, bg })
  if (o.error) put(frame, r.x, r.y + 1, o.error, { fg: DASH.bad as Hex })
  return r.y + (o.error ? 2 : 1)
}

/** Several lines to type into (Shift+Enter or Alt+Enter starts a new line, or Enter when there's no onSubmit). */
export function textBox(frame: Frame, id: string, rect: Rect, value: string, onChange: (value: string) => void, o: FieldOptions = {}) {
  const shown = clip.cut(rect)
  const focusedId = `${id}/field`
  const focused = frame.focused === focusedId
  const bg = (focused ? DASH.inputFocus : DASH.input) as Hex
  fillRect(frame, rect, { bg })
  const inner = { x: rect.x + 1, y: rect.y, columns: Math.max(1, rect.columns - 2), rows: rect.rows }
  Textarea.Root(
    frame,
    { id, label: o.label, value, placeholder: o.placeholder, onValueChange: (v) => onChange(v), onSubmit: o.onSubmit ? (v) => o.onSubmit!(v) : undefined },
    // Half scrolled away, it keeps its own place (so the rows in view show the lines that belong there), and what tui
    // writes outside the clip is put back as it was: never words over the step's title or the buttons under it.
    (root) => {
      if (!shown) return Textarea.Field(root, { x: 0, y: 0, columns: 0, rows: 0 })
      const keep = outside(frame, inner)
      const regions = frame.regions.length
      Textarea.Field(root, inner)
      keep()
      // ... and takes clicks and the wheel only on the rows in view (tui would take them on the hidden rows too, over
      // the step's title or the buttons under it): a click maps through the field's own rect, so it lands on its line
      for (const region of frame.regions.slice(regions)) region.rect = clip.cut(region.rect) ?? { x: 0, y: 0, columns: 0, rows: 0 }
      if (frame.cursor && !clip.has(frame.cursor.x, frame.cursor.y)) frame.cursor = null // (its row is scrolled away)
    },
  )
  placed.set(focusedId, rect)
  restyle(frame, inner, frame.styles.style({ fg: (value ? DASH.text : DASH.faint) as Hex, bg }))
  for (let y = rect.y; y < rect.y + rect.rows; y++) put(frame, rect.x, y, focused ? "▎" : " ", { fg: DASH.focus as Hex, bg })
}

/** Rows a text takes in a box this wide (for a box that grows with what's typed). */
export function boxRows(value: string, columns: number): number {
  let rows = 0
  for (const line of value.split("\n")) rows += Math.max(1, Math.ceil(cellLen(line) / Math.max(1, columns - 2)))
  return rows
}

export interface Choice {
  key: string
  label: string
  hint?: string
  disabled?: boolean
}

/** Choices one under another, one picked (○ / ●): Up and Down move, Enter or Space picks, a click picks. Returns the
 * row after them. */
export function radio(frame: Frame, id: string, x: number, y: number, width: number, choices: Choice[], value: string | null, onChange: (key: string) => void): number {
  return choiceList(frame, id, x, y, width, choices, (key) => key === value, onChange, "radio")
}

/** Choices one under another, any number ticked (□ / ■). */
export function checkList(frame: Frame, id: string, x: number, y: number, width: number, choices: Choice[], value: readonly string[], onChange: (value: string[]) => void): number {
  return choiceList(
    frame,
    id,
    x,
    y,
    width,
    choices,
    (key) => value.includes(key),
    (key) => onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]),
    "check",
  )
}

const cursorAt = new Map<string, number>()

function choiceList(frame: Frame, id: string, x: number, y: number, width: number, choices: Choice[], on: (key: string) => boolean, press: (key: string) => void, kind: "radio" | "check"): number {
  const rows = choices.reduce((n, c) => n + 1 + (c.hint ? 1 : 0), 0)
  const rect = { x, y, columns: width, rows }
  let at = Math.min(cursorAt.get(id) ?? Math.max(0, choices.findIndex((c) => on(c.key))), choices.length - 1)
  const tops: number[] = []
  let row = y
  for (const c of choices) {
    tops.push(row)
    row += 1 + (c.hint ? 1 : 0)
  }
  control(
    frame,
    id,
    rect,
    {
      keys: (key: Key) => {
        if (key.name === "up" || key.name === "down") {
          const step = key.name === "up" ? -1 : 1
          let next = at + step
          while (next >= 0 && next < choices.length && choices[next]!.disabled) next += step
          if (next >= 0 && next < choices.length) cursorAt.set(id, (at = next))
          return true
        }
        if (isPress(key) && choices[at] && !choices[at]!.disabled) {
          press(choices[at]!.key)
          return true
        }
        return false
      },
      mouse: (key: Key) => {
        if (!isPress(key) || !key.mouse) return false
        const i = tops.findIndex((top, j) => key.mouse!.y >= top && key.mouse!.y < (tops[j + 1] ?? row))
        if (i < 0 || choices[i]!.disabled) return false
        cursorAt.set(id, (at = i))
        press(choices[i]!.key)
        return true
      },
    },
    (focused) => {
      choices.forEach((c, i) => {
        const top = tops[i]!
        const here = focused && i === at
        const lit = on(c.key)
        const mark = kind === "radio" ? (lit ? "●" : "○") : lit ? "■" : "□"
        const fg = (c.disabled ? DASH.faint : here ? DASH.focus : DASH.text) as Hex
        const bg = here ? (DASH.raised as Hex) : undefined
        if (here) fillRect(frame, { x, y: top, columns: width, rows: 1 }, { bg: DASH.raised as Hex })
        put(frame, x, top, here ? "▌" : " ", { fg: DASH.focus as Hex, bg })
        put(frame, x + 1, top, mark, { fg: (lit ? DASH.good : DASH.muted) as Hex, bg })
        put(frame, x + 3, top, c.label, { fg, bg, bold: lit, underline: here }, { x, y: top, columns: width, rows: 1 })
        if (c.hint) put(frame, x + 3, top + 1, c.hint, { fg: DASH.faint as Hex }, { x, y: top + 1, columns: width, rows: 1 })
      })
    },
  )
  return row
}

/** A switch: on / off, with its words beside it. Returns the column after it. */
export function toggle(frame: Frame, id: string, x: number, y: number, value: boolean, onChange: (value: boolean) => void, labels: [string, string] = ["On", "Off"], disabled = false): number {
  const word = value ? labels[0] : labels[1]
  const width = 6 + cellLen(word)
  const press = (key: Key) => {
    if (disabled || !isPress(key)) return false
    onChange(!value)
    return true
  }
  control(frame, id, { x, y, columns: width, rows: 1 }, { focusable: !disabled, keys: press, mouse: press, label: word }, (focused, hover) => {
    const track = (disabled ? DASH.raised : value ? mix(DASH.good, "#000000", 0.35) : DASH.raised) as Hex
    const knob = (disabled ? DASH.faint : "#ffffff") as Hex
    const lit = focused || hover
    put(frame, x, y, "    ", { bg: track })
    put(frame, value ? x + 3 : x, y, "█", { fg: knob, bg: track })
    put(frame, x + 5, y, word, grounded({ fg: (disabled ? DASH.faint : lit ? DASH.focus : DASH.text) as Hex, bold: value, underline: focused }))
  })
  return x + width
}

/** A new window starts with nothing remembered here. */
export function resetFields() {
  cursorAt.clear()
  hadKeyboard.clear()
}
