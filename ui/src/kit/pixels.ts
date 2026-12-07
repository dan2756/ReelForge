// The window's pictures: everything that isn't text (the panels with their cut corners, the big numbers, the curves
// and their glow, the thin bars) is drawn a pixel at a time, two to a cell (the upper and lower half of ▀), into one
// picture of the screen. A part draws its pixels, writes its rect of them to the cells (flush), then draws its words on
// top: the words take the panel's colour as their ground, so they sit on it seamlessly.

import { setCell, type Frame, type Rect } from "tui"
import { clip } from "./clip.ts"

const UPPER = 0x2580
// A pixel with this bit is part of a gradient: it's dithered between the 32 levels a channel has.
const SMOOTH = 0x1000000
const COLOR = 0xffffff
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

/** The panels' ground, and the raised tone of a read-out on them. */
export const PANEL = 0x080808
export const TRACK = 0x1f1f1f
export const WHITE = 0xffffff

/** A colour as the picture's cells show it: tui packs a pixel's colours at 32 levels a channel, so #0a0a0a is drawn
 * #080808. Words drawn on a panel take this, so there's no faint box round them. */
export function shown(color: string): string {
  const c = parseInt(color.slice(1, 7), 16) || 0
  const level = (v: number) => {
    const l = Math.min(31, Math.floor((v * 31) / 255 + 0.5))
    return (l << 3) | (l >> 2)
  }
  return "#" + ((level((c >> 16) & 255) << 16) | (level((c >> 8) & 255) << 8) | level(c & 255)).toString(16).padStart(6, "0")
}

export function mixRgb(from: number, to: number, share: number): number {
  const s = share <= 0 ? 0 : share >= 1 ? 1 : share
  const r = (from >> 16) & 255
  const g = (from >> 8) & 255
  const b = from & 255
  return (
    (Math.round(r + (((to >> 16) & 255) - r) * s) << 16) |
    (Math.round(g + (((to >> 8) & 255) - g) * s) << 8) |
    Math.round(b + ((to & 255) - b) * s)
  )
}

// Digits three pixels across and five down, a row of each in three bits; then the letters the numbers end in.
const GLYPHS: Record<string, number[]> = {
  "0": [7, 5, 5, 5, 7],
  "1": [2, 6, 2, 2, 7],
  "2": [7, 1, 7, 4, 7],
  "3": [7, 1, 7, 1, 7],
  "4": [5, 5, 7, 1, 1],
  "5": [7, 4, 7, 1, 7],
  "6": [7, 4, 7, 5, 7],
  "7": [7, 1, 1, 2, 2],
  "8": [7, 5, 7, 5, 7],
  "9": [7, 5, 7, 1, 7],
  K: [5, 5, 6, 5, 5],
  M: [5, 7, 7, 5, 5],
  B: [6, 5, 6, 5, 6],
  "%": [5, 1, 2, 4, 5],
  "+": [0, 2, 7, 2, 0],
  "-": [0, 0, 7, 0, 0],
  "−": [0, 0, 7, 0, 0],
  x: [0, 5, 2, 5, 0],
  "×": [0, 5, 2, 5, 0],
}

/** Pixels across a number takes in the big digits (a 3x5 glyph and a pixel's gap; "," and "." two). */
export function digitsWidth(value: string): number {
  let x = 0
  for (const ch of value) x += ch === "," || ch === "." ? 2 : ch === " " ? 2 : GLYPHS[ch] ? 4 : 0
  return Math.max(0, x - 1)
}

/** Cells across a number takes in the big digits. */
export function digitsCells(value: string): number {
  return digitsWidth(value)
}

/** Whether every character of a number has a big glyph. */
export function hasDigits(value: string): boolean {
  for (const ch of value) if (!(ch in GLYPHS) && ch !== "," && ch !== "." && ch !== " ") return false
  return true
}

class Picture {
  pixels = new Uint32Array(0)
  across = 0
  down = 0
  /** A line's height at each pixel across, for the curve being drawn. */
  heights = new Float32Array(1024)
  // Where each curve's edge falls, for the cells that draw it finer than a pixel: an eighth of a cell at a time.
  private edgeX = new Int32Array(8192)
  private edgeY = new Float32Array(8192)
  private edgeColor = new Uint32Array(8192)
  private edgeAbove = new Uint32Array(8192)
  private edgeCount = 0

  /** Start a frame: a picture the size of the screen, all background. */
  begin(columns: number, rows: number, ground = 0) {
    if (this.across !== columns || this.down !== rows * 2) {
      this.across = columns
      this.down = rows * 2
      this.pixels = new Uint32Array(this.across * this.down)
    }
    this.pixels.fill(ground)
    if (this.heights.length < columns) this.heights = new Float32Array(columns * 2)
    this.edgeCount = 0
  }

  /** What a pixel is (its colour, 0xrrggbb). */
  at(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.across || y >= this.down) return 0
    return (this.pixels[y * this.across + x] ?? 0) & COLOR
  }

  /** Blends a colour over a pixel. */
  dot(x: number, y: number, color: number, alpha: number) {
    if (x < 0 || y < 0 || x >= this.across || y >= this.down || alpha <= 0) return
    const at = y * this.across + x
    this.pixels[at] = alpha >= 1 ? color : SMOOTH | mixRgb((this.pixels[at] ?? 0) & COLOR, color, alpha)
  }

  /** A filled block of pixels: left and top in, right and bottom out. */
  block(left: number, top: number, right: number, bottom: number, color: number) {
    for (let y = Math.max(0, top); y < Math.min(this.down, bottom); y++)
      for (let x = Math.max(0, left); x < Math.min(this.across, right); x++) this.pixels[y * this.across + x] = color
  }

  /** A panel's ground (a rect of cells), with its corners cut a pixel. */
  panel(rect: Rect, color = PANEL) {
    const right = rect.x + rect.columns
    const top = rect.y * 2
    const bottom = (rect.y + rect.rows) * 2
    const ground = this.at(rect.x, top)
    this.block(rect.x, top, right, bottom, color)
    this.block(rect.x, top, rect.x + 1, top + 1, ground)
    this.block(right - 1, top, right, top + 1, ground)
    this.block(rect.x, bottom - 1, rect.x + 1, bottom, ground)
    this.block(right - 1, bottom - 1, right, bottom, ground)
  }

  /** A rect of cells in one colour, corners and all. */
  fill(rect: Rect, color: number) {
    this.block(rect.x, rect.y * 2, rect.x + rect.columns, (rect.y + rect.rows) * 2, color)
  }

  /** A soft round light at a point (pixels), kept inside `inside` (pixels: left and top in, right and bottom out). */
  glow(x: number, y: number, radius: number, color: number, strength: number, inside: { left: number; top: number; right: number; bottom: number }) {
    const top = Math.max(inside.top, Math.floor(y - radius))
    const bottom = Math.min(inside.bottom - 1, y + radius)
    const left = Math.max(inside.left, Math.floor(x - radius))
    const right = Math.min(inside.right - 1, x + radius)
    for (let py = top; py <= bottom; py++)
      for (let px = left; px <= right; px++) {
        const share = 1 - Math.hypot(px - x, py + 0.5 - y) / radius
        if (share > 0) this.dot(px, py, color, strength * share * share)
      }
  }

  /** A thin bar a pixel tall: its track, and what's filled of it, brighter toward its end. */
  bar(left: number, y: number, width: number, share: number, color: number, track = TRACK, ground = PANEL) {
    this.block(left, y, left + width, y + 1, track)
    const filled = Math.max(0, Math.min(1, share)) * width
    for (let x = 0; x < filled; x++) {
      const tone = mixRgb(mixRgb(color, ground, 0.6), color, (x + 1) / filled)
      this.dot(left + x, y, tone, Math.min(0.999, filled - x))
    }
  }

  /** A number in the big digits (pixels from its top left); returns the pixels it took across. */
  digits(left: number, top: number, value: string, color: number, fade = 0) {
    let x = left
    for (const ch of value) {
      if (ch === "," || ch === ".") {
        this.block(x, top + 4, x + 1, top + (ch === "," ? 6 : 5), color)
        x += 2
        continue
      }
      if (ch === " ") {
        x += 2
        continue
      }
      const glyph = GLYPHS[ch]
      if (!glyph) continue
      for (let row = 0; row < 5; row++) {
        const bits = glyph[row] ?? 0
        // a little darker toward the foot, as light from above
        const tone = fade ? mixRgb(color, PANEL, (fade * row) / 4) : color
        for (let column = 0; column < 3; column++)
          if (bits & (4 >> column)) this.block(x + column, top + row, x + column + 1, top + row + 1, tone)
      }
      x += 4
    }
    return x - left - 1
  }

  /**
   * The curve in `heights` (pixels down from the top, one per pixel across): what's under it filled, brightest along
   * its edge and fading down to `top + height`. Its first `fade` pixels across come in from nothing.
   */
  curve(left: number, top: number, width: number, height: number, color: number, fill: number, fade = 0) {
    const bottom = top + height
    const bright = mixRgb(color, WHITE, 0.35)
    for (let x = 0; x < width; x++) {
      const line = Math.max(top, Math.min(bottom - 0.25, this.heights[x] ?? bottom))
      const share = x < fade ? x / fade : 1
      // What the edge's cell has above the line: the picture as it was before this curve.
      const above = this.at(left + x, Math.floor(line))
      for (let y = Math.floor(line); y < bottom; y++) {
        const under = y + 0.5 - line
        if (under > 0) {
          const depth = under / Math.max(1, bottom - line)
          const alpha = fill * (1 - depth) ** 1.7 + 0.7 * Math.exp(-under / 1.3)
          this.dot(left + x, y, color, Math.min(0.96, alpha) * share)
        }
      }
      // A line in the lower half of its cell, under a pixel of another colour (a grid line), keeps the plain half
      // pixels: the fine edge would draw the whole cell on one colour, and the grid line would vanish there or swell
      // to the cell's full height.
      const cellTop = Math.floor(line / 2) * 2
      const mixed = Math.floor(line) > cellTop && this.at(left + x, cellTop) !== above
      // (nor where it hasn't faded in yet: its first column's edge would be the colour above, a gap in the grid)
      if (!mixed && share > 0 && this.edgeCount < this.edgeX.length) {
        const i = this.edgeCount++
        this.edgeX[i] = left + x
        this.edgeY[i] = line
        this.edgeColor[i] = mixRgb(above, bright, share)
        this.edgeAbove[i] = above
      }
    }
  }

  /** Writes the picture's pixels in a rect of cells to the frame (inside the clip), then the curves' fine edges there. */
  flush(frame: Frame, rect: Rect) {
    const r = clip.cut(rect)
    if (!r) {
      this.edgeCount = 0
      return
    }
    for (let row = r.y; row < r.y + r.rows; row++) {
      for (let column = r.x; column < r.x + r.columns; column++) {
        const at = row * 2 * this.across + column
        const upper = this.pixels[at] ?? 0
        const lower = this.pixels[at + this.across] ?? 0
        const cell = ((row & 1) << 3) | (column & 3)
        const style = frame.styles.rgb(
          upper & COLOR,
          lower & COLOR,
          upper & SMOOTH ? ((BAYER[cell] ?? 0) + 0.5) / 16 : 0.5,
          lower & SMOOTH ? ((BAYER[cell + 4] ?? 0) + 0.5) / 16 : 0.5,
        )
        setCell(frame.cells, column, row, UPPER, style)
      }
    }
    // the curves' edges inside it: a block an eighth of a cell fine, on what's above it. They're the curves drawn for
    // this rect; any outside it (a line at the plot's very foot, a part scrolled away) are dropped, never left for the
    // next part's flush to draw into its panel.
    for (let i = 0; i < this.edgeCount; i++) {
      const x = this.edgeX[i] ?? 0
      const y = (this.edgeY[i] ?? 0) / 2
      const cellRow = Math.floor(y)
      const filled = Math.round((1 - (y - cellRow)) * 8)
      // a line at the very bottom of a cell fills the one below instead
      const row = filled > 0 ? cellRow : cellRow + 1
      if (x >= r.x && x < r.x + r.columns && row >= r.y && row < r.y + r.rows)
        setCell(frame.cells, x, row, UPPER + (filled > 0 ? filled : 8), frame.styles.rgb(this.edgeColor[i] ?? 0, this.edgeAbove[i] ?? 0))
    }
    this.edgeCount = 0
  }

  /** A glyph on the picture's own colour at a cell: a marker, or a hairline. */
  mark(frame: Frame, x: number, row: number, glyph: string, color: number) {
    if (!clip.has(x, row)) return
    setCell(frame.cells, x, row, glyph.codePointAt(0) ?? 0x20, frame.styles.rgb(color, this.at(x, row * 2)))
  }
}

/** The one picture every part of the window draws into. */
export const picture = new Picture()
export type { Picture }
