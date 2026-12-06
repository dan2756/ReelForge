// What part of the screen is being drawn on: a tab that scrolls is drawn whole at its scrolled position, and only the
// rows inside its view reach the screen. Every drawing helper in kit/ keeps inside the clip; tui's own text() keeps only
// to a right edge, so the window's parts write through put() instead.

import { truncate, widthOf, write, type Frame, type Rect, type StyleInput } from "tui"

class Clip {
  private stack: [Rect, string][] = []

  /** The rect drawing keeps inside now (the whole screen when nothing is pushed). */
  rect: Rect = { x: 0, y: 0, columns: 0, rows: 0 }
  /** The colour under what's drawn now (a panel's): text with no background of its own takes it. */
  ground = "#000000"

  reset(screen: Rect, ground: string) {
    this.stack.length = 0
    this.rect = screen
    this.ground = ground
  }

  /** Draw only inside `rect` (and the clip already in place), on `ground`, until pop(). */
  push(rect: Rect, ground = this.ground) {
    this.stack.push([this.rect, this.ground])
    this.rect = intersect(this.rect, rect) ?? { x: rect.x, y: rect.y, columns: 0, rows: 0 }
    this.ground = ground
  }

  pop() {
    const last = this.stack.pop()
    if (last) [this.rect, this.ground] = last
  }

  /** Draw on `ground` (inside the same clip) while `draw` runs. */
  on<T>(ground: string, draw: () => T): T {
    this.push(this.rect, ground)
    try {
      return draw()
    } finally {
      this.pop()
    }
  }

  /** The part of `rect` inside the clip, or null. */
  cut(rect: Rect): Rect | null {
    return intersect(this.rect, rect)
  }

  has(x: number, y: number): boolean {
    const r = this.rect
    return x >= r.x && x < r.x + r.columns && y >= r.y && y < r.y + r.rows
  }
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.columns, b.x + b.columns)
  const bottom = Math.min(a.y + a.rows, b.y + b.rows)
  return right > x && bottom > y ? { x, y, columns: right - x, rows: bottom - y } : null
}

export const clip = new Clip()

/** Writes one line of text, kept inside the clip (and `within`, when given); returns the column after it. */
export function put(frame: Frame, x: number, y: number, value: string, style?: StyleInput | number, within?: Rect): number {
  const w = widthOf(value)
  const r = within ? clip.cut(within) : clip.rect
  if (!r || y < r.y || y >= r.y + r.rows || !value) return x + w
  let from = x
  let shown = value
  if (from < r.x) {
    // cut its start: drop what's left of the clip, a whole character at a time
    const chars = [...value]
    let at = 0
    while (at < chars.length && from < r.x) from += widthOf(chars[at++]!)
    shown = chars.slice(at).join("")
  }
  const right = r.x + r.columns
  if (from >= right || !shown) return x + w
  if (widthOf(shown) > right - from) shown = truncate(shown, right - from, "")
  const id = typeof style === "number" ? style : frame.styles.style(grounded(style))
  write(frame.cells, from, y, shown, id, right)
  return x + w
}

const grounds = new WeakMap<StyleInput, Map<string, StyleInput>>()

/** A style with the ground under it as its background, when it has none of its own. */
export function grounded(style: StyleInput | undefined): StyleInput {
  if (style?.bg !== undefined) return style
  const key = style ?? NONE
  let byGround = grounds.get(key)
  if (!byGround) grounds.set(key, (byGround = new Map()))
  let out = byGround.get(clip.ground)
  if (!out) byGround.set(clip.ground, (out = { ...key, bg: clip.ground as `#${string}` }))
  return out
}
const NONE: StyleInput = {}

/** Fills a rect with spaces in a style, inside the clip. */
export function fillRect(frame: Frame, rect: Rect, style: StyleInput | number) {
  const r = clip.cut(rect)
  if (!r) return
  const id = typeof style === "number" ? style : frame.styles.style(grounded(style))
  const blank = " ".repeat(r.columns)
  for (let y = r.y; y < r.y + r.rows; y++) write(frame.cells, r.x, y, blank, id)
}
