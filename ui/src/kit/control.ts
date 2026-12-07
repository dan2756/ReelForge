// What can be pressed: a control is a rect that takes the keyboard (Tab and Shift+Tab move between them in the order
// they're drawn) and the mouse. Buttons, the chips in a line of styled text, switches and the like are all controls,
// drawn the same way: by a function told whether the control has the keyboard and whether the pointer is over it.

import { definePrimitive, truncate, type Color, type Frame, type PrimitiveContext, type Key, type Rect, type RootProps } from "tui"
import { cellLen, parseStyle, type Action, type Seg, type Segs } from "../lib/styled.ts"
import { DASH, along, mix } from "../theme.ts"
import { clip, put } from "./clip.ts"

interface ControlProps extends RootProps {
  keys?: (key: Key) => boolean
  mouse?: (key: Key) => boolean
}

const Control = definePrimitive({
  name: "control",
  state: (_context: PrimitiveContext<ControlProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => ({
    Root,
    Face: slot("face", {
      focusable: true,
      keys: (key, part) => part.props.keys?.(key) ?? false,
      mouse: (key, part) => part.props.mouse?.(key) ?? false,
    }),
    Still: slot("still", {
      mouse: (key, part) => part.props.mouse?.(key) ?? false,
    }),
  }),
})

/** Where every control was drawn this frame (unclipped, at its scrolled position), by the id that has the keyboard
 * when it does: what a scrolling tab brings into view when Tab moves to something outside it. */
export const placed = new Map<string, Rect>()

const NOWHERE: Rect = { x: 0, y: 0, columns: 0, rows: 0 }

/** The keyboard's id for a control drawn with this id. */
export function focusId(id: string): string {
  return `${id}/face`
}

/** Whether the pointer is over a rect (inside what's drawn now). */
export function hovered(frame: Frame, rect: Rect): boolean {
  const { x, y } = frame.pointer
  return x >= rect.x && x < rect.x + rect.columns && y >= rect.y && y < rect.y + rect.rows && clip.has(x, y)
}

/** A click (the left button going down) or Enter or Space on its own. */
export function isPress(key: Key): boolean {
  if (key.name === "mouse") return key.mouse?.action === "press" && key.mouse.button === "left"
  return (key.name === "enter" || (key.name === "char" && key.text === " ")) && !key.ctrl && !key.alt
}

export interface ControlOptions {
  /** Takes the keyboard (false: the mouse only, as a disabled button or a chip in a line does). */
  focusable?: boolean
  keys?: (key: Key) => boolean
  /** A mouse key over it (a click, the wheel, a move). */
  mouse?: (key: Key) => boolean
  label?: string
}

/** Draws a control: registers its rect for the keyboard and the mouse, then `draw` paints it. */
export function control(frame: Frame, id: string, rect: Rect, options: ControlOptions, draw: (focused: boolean, hover: boolean) => void) {
  const shown = (rect.columns > 0 && clip.cut(rect)) || NOWHERE
  const focusable = options.focusable !== false
  // The wheel over a control that doesn't scroll itself scrolls the view it's in: left to tui, it would be an arrow
  // key for the control (the FAQ's cursor, a list of choices), and the page wouldn't move.
  const wheel = wheelHere
  const mouse = (key: Key) => (options.mouse?.(key) ?? false) || (isWheel(key) && (wheel ? wheel(key) : true))
  Control.Root(frame, { id, label: options.label, keys: options.keys, mouse }, (root) => {
    const part = focusable ? Control.Face : Control.Still
    part(root, shown, (face) => {
      if (focusable) placed.set(`${root.core.id}/face`, rect)
      draw(face.focused, hovered(frame, rect))
    })
  })
}

/** The wheel of the view that scrolls round what's being drawn now (scroller in panel.ts), or null. */
let wheelHere: ((key: Key) => boolean) | null = null

/** The wheel of the view round what's being drawn now, or null. */
export function currentWheel(): ((key: Key) => boolean) | null {
  return wheelHere
}

/** Draw with `wheel` as the wheel of the view round it. */
export function withWheel<T>(wheel: (key: Key) => boolean, draw: () => T): T {
  const outer = wheelHere
  wheelHere = wheel
  try {
    return draw()
  } finally {
    wheelHere = outer
  }
}

function isWheel(key: Key): boolean {
  const a = key.mouse?.action
  return a === "scroll-up" || a === "scroll-down"
}

/** Give the keyboard to a control (it takes it when the window is next drawn). */
export function focus(frame: Frame, id: string | null) {
  if (id) frame.focused = focusId(id)
  frame.redraw()
}

// ---------------------------------------------------------------- buttons

export type Variant = "primary" | "default" | "error" | "danger" | "ghost" | "good"

export interface ButtonOptions {
  /** error: the red that does it (a dialog's Delete); danger: a quiet button in red words that asks first. */
  variant?: Variant
  disabled?: boolean
  /** Columns wide; by default the label and two spaces either side. */
  width?: number
  /** A colour for the pill's left end: the platform a button is for. */
  accent?: string
}

/** Columns a button with this label takes. */
export function buttonWidth(label: string, width?: number): number {
  return width ?? cellLen(label) + 4
}

/** A button: a one-row pill, a raised block with half-block ends, the main one in the forge's red-to-ember gradient.
 * Click it, or give it the keyboard (Tab) and press Enter or Space. onPress gets the key that pressed it (a click
 * says where it was). Returns the column after it. */
export function button(frame: Frame, id: string, x: number, y: number, label: string, onPress: (key: Key) => void, o: ButtonOptions = {}): number {
  const width = buttonWidth(label, o.width)
  const rect = { x, y, columns: width, rows: 1 }
  const variant = o.variant ?? "default"
  const press = (key: Key) => {
    if (o.disabled || !isPress(key)) return false
    onPress(key)
    return true
  }
  // (one that has the keyboard keeps it while it's disabled, pressing nothing: a button that greys out as it's pressed,
  // Post… while the question is put together, would drop the keyboard to the top of the window)
  control(frame, id, rect, { focusable: !o.disabled || frame.focused === focusId(id), keys: press, mouse: press, label }, (focused, hover) => {
    const lit = (focused || hover) && !o.disabled
    const ground = clip.ground
    const stops =
      variant === "primary"
        ? [DASH.accent[0], mix(DASH.accent[1], "#000000", 0.3)]
        : variant === "error"
          ? [mix(DASH.bad, "#000000", 0.3), mix(DASH.bad, "#000000", 0.3)]
          : variant === "good"
            ? [mix(DASH.good, "#000000", 0.45), mix(DASH.good, "#000000", 0.45)]
            : variant === "ghost"
              ? [ground, ground]
              : [DASH.button, DASH.button]
    const quiet = variant === "default" || variant === "ghost" || variant === "danger"
    const fill = stops.map((c) => (o.disabled ? mix(c, ground, 0.55) : lit ? (quiet ? mix(c, "#ffffff", 0.1) : mix(c, "#000000", 0.1)) : c))
    const fg = o.disabled
      ? DASH.faint
      : variant === "danger"
        ? DASH.bad
        : variant === "ghost"
          ? lit
            ? DASH.text
            : DASH.muted
          : variant === "default"
            ? DASH.buttonText
            : "#ffffff"
    const inner = width - 2
    const n = cellLen(label)
    const before = Math.max(0, Math.floor((inner - n) / 2))
    const chars = [...(" ".repeat(before) + label).padEnd(inner + (label.length - n))]
    const ghost = variant === "ghost" && !lit
    const edge = o.accent && variant !== "ghost" ? (o.disabled ? mix(o.accent, ground, 0.55) : o.accent) : null
    put(frame, x, y, edge ? "▎" : ghost ? " " : "▐", edge ? { fg: edge as `#${string}`, bg: fill[0] as `#${string}` } : { fg: fill[0] as `#${string}` })
    let col = x + 1
    chars.forEach((ch, i) => {
      const bg = ghost ? ground : along(fill, chars.length > 1 ? i / (chars.length - 1) : 0)
      col = put(frame, col, y, ch, { fg: fg as `#${string}`, bg: bg as `#${string}`, bold: true, underline: focused && !o.disabled && ch !== " " })
    })
    put(frame, x + width - 1, y, ghost ? " " : "▌", { fg: fill[fill.length - 1] as `#${string}` })
  })
  return x + width
}

// ---------------------------------------------------------------- styled text, with chips

/** What clicking a chip or a key does: the window sets it (DashState.run, in dashboard/state.ts). */
let runner: (action: Action) => void = () => {}
export function setRunner(run: (action: Action) => void) {
  runner = run
}
export function run(action: Action) {
  runner(action)
}

/** A chip: a segment with an action, or the chosen one of a row of them (filled, with nothing to do: 7D of a chart's
 * ranges). */
function isChip(s: Seg): boolean {
  return Boolean(s[2]) || (/(^| )on #/.test(s[1] ?? "") && Boolean(s[0].trim()))
}

const chipAt = new Map<string, number>()

export interface SegsOptions {
  /** The style for segments that have none (the window's text colour when not given). */
  base?: string
  /** Columns it may take (it's cut there). */
  width?: number
  /** A stop for Tab, under this id, when the line has chips: Left and Right pick one, Enter or Space presses it. */
  focus?: string
}

/** One line of styled text from the Python side; a segment with an action is a chip that does it when clicked.
 * Returns the column after it. */
export function segs(frame: Frame, x: number, y: number, list: Segs | undefined, o: SegsOptions = {}): number {
  const line = list ?? []
  const right = o.width === undefined ? Infinity : x + o.width
  const chips = line.flatMap((s, i) => (isChip(s) ? [i] : []))
  const keyed = o.focus && line.some((s) => s[2])
  let pick: number | null = null
  const drawLine = (focused: boolean) => {
    if (focused) {
      const chosen = chips.find((i) => !line[i]![2]) ?? chips[0]
      const at = chipAt.get(o.focus!)
      pick = at !== undefined && chips.includes(at) ? at : (chosen ?? null)
    }
    let col = x
    line.forEach((s, i) => {
      if (col >= right) return
      const text = s[0]
      const w = cellLen(text)
      const shown = col + w > right ? truncate(text, Math.max(0, right - col), "") : text // (by columns, never half a letter)
      const style = parseStyle(o.base && !s[1] ? o.base : s[1])
      const rect = { x: col, y, columns: Math.min(w, right - col), rows: 1 }
      const draw = (hot: boolean, keyboard: boolean) => {
        let fg: Color = style.fg ?? (DASH.text as `#${string}`)
        let bg = style.bg
        let underline = style.underline
        let bold = style.bold
        if (hot) {
          if (typeof bg === "string") bg = mix(bg, "#ffffff", 0.12) as `#${string}`
          else underline = true
          if (typeof fg === "string") fg = mix(fg, "#ffffff", 0.15) as `#${string}`
        }
        if (keyboard) {
          underline = true
          bold = true
          fg = DASH.focus as `#${string}`
          if (bg === undefined) bg = DASH.raised as `#${string}`
        }
        put(frame, col, y, shown, { ...style, fg, bg, underline, bold })
      }
      const action = s[2]
      if (action) {
        const press = (key: Key) => {
          if (!isPress(key)) return false
          if (o.focus) chipAt.set(o.focus, i)
          run(action)
          return true
        }
        control(frame, `${o.focus ?? "chip"}:${y}:${col}:${i}`, rect, { focusable: false, mouse: press }, (_f, hover) => draw(hover, pick === i))
      } else draw(false, pick === i)
      col += w
    })
    return col
  }
  if (!keyed) return drawLine(false)
  let end = x
  const width = Math.min(cellLen(line.map((s) => s[0]).join("")), right - x)
  control(
    frame,
    o.focus!,
    { x, y, columns: Math.max(1, width), rows: 1 },
    {
      // the line takes the keyboard; the chips inside it take the mouse themselves
      mouse: () => false,
      keys: (key) => {
        const here = pick ?? chips[0]
        const k = here === undefined ? -1 : chips.indexOf(here)
        if (key.name === "left" || key.name === "right") {
          const next = chips[Math.min(Math.max(k + (key.name === "left" ? -1 : 1), 0), chips.length - 1)]
          if (next !== undefined) chipAt.set(o.focus!, next)
          return true
        }
        if (isPress(key)) {
          const action = here === undefined ? undefined : line[here]![2]
          if (action) run(action)
          return true
        }
        return false
      },
    },
    (focused) => {
      if (!focused) chipAt.delete(o.focus!)
      end = drawLine(focused)
    },
  )
  return end
}

/** Several lines of styled text (its newlines start new ones), from a row down; returns the row after them. */
export function lines(frame: Frame, x: number, y: number, list: Segs | undefined, o: SegsOptions = {}): number {
  let row = y
  let current: Segs = []
  const flush = () => {
    segs(frame, x, row++, current, { ...o, focus: undefined })
    current = []
  }
  for (const s of list ?? []) {
    const pieces = s[0].split("\n")
    pieces.forEach((piece, i) => {
      if (i) flush()
      if (piece) current.push([piece, s[1], s[2]])
    })
  }
  if (current.length || row === y) flush()
  return row
}

/** A new window starts with nothing remembered here. */
export function resetControls() {
  chipAt.clear()
}
