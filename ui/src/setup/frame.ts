// What every first-run screen shares: the three steps across the top (the ones done ticked, the current one lit), then
// the logo: the full one, "reel" in white and "forge" in red with the forge's glow under it, when the window has room
// for it, the anvil with the name beside it when it's smaller, none when it's short. No box round the window: the
// screens sit on the window's own black, four columns in from each side, and what's inside never pushes off the edge
// at any size. When the window is wide enough, the mascot stands in the bottom right corner, beside what the screen
// shows, under the full logo in a tall window and the small one otherwise (he matters more on these screens than the
// bigger logo does). Then the pieces the screens are made of: styled lines wrapped to a width, a row of buttons that
// moves onto another row when they don't fit side by side.

import type { Frame, Rect } from "tui"
import { fillRect, put } from "../kit/clip.ts"
import { button, buttonWidth, segs, type Variant } from "../kit/control.ts"
import { MASCOT, mascot, type MascotOptions } from "../kit/mascot.ts"
import { progress } from "../kit/motion.ts"
import { picture } from "../kit/pixels.ts"
import { cellLen, lines as splitLines, segsLen, type Segs } from "../lib/styled.ts"
import { along, DASH, EMBER, hex, mix, rgbOf } from "../theme.ts"
import type { SetupInit } from "./app.ts"

type Hex = `#${string}`
type LogoRows = [string, string | null, string | null][][]

const WHITE = "#ffffff"
export const RED = "#e8213a"
/** The logo's white shaded to a pale grey at its foot, and its red from bright to deep. */
const WHITE_SHADE = ["#ffffff", "#ffffff", "#d9dde3"]
const RED_SHADE = ["#ff3b52", "#e8213a", "#b8102a"]

/** Columns kept clear down each side of the window. */
export const SIDE = 4

/** A colour as the picture's cells show it, at 32 levels a channel (tui's packed styles). */
function shown(color: string): string {
  const level = (v: number) => {
    const l = Math.min(31, Math.floor((v * 31) / 255 + 0.5))
    return (l << 3) | (l >> 2)
  }
  const c = rgbOf(color)
  return hex((level((c >> 16) & 255) << 16) | (level((c >> 8) & 255) << 8) | level(c & 255))
}

/** The panels' colour as their pixels show it: the words on a panel sit on exactly that, with no seam round them. */
export const SURFACE = shown(DASH.surface)

/** The steps across the top: the ones done ticked in green, the current one white and bold with a red dot, the rest
 * faint, joined by short rules. */
export function stepTitle(init: SetupInit, current: string): Segs {
  const keys = init.steps.map(([k]) => k)
  const here = keys.indexOf(current)
  const out: Segs = []
  init.steps.forEach(([, label], n) => {
    if (n) out.push(["   ───   ", mix(DASH.faint, "#000000", 0.35)])
    if (n < here) out.push([`${init.check} ${label}`, DASH.good])
    else if (n === here) out.push(["● ", RED], [label, `bold ${WHITE}`])
    else out.push([`○ ${label}`, DASH.faint])
  })
  return out
}

/** The steps for the top, in `room` cells: all three, else just the current one, else none. */
function fitSteps(full: Segs, init: SetupInit, step: string, room: number): Segs {
  if (segsLen(full) <= room) return full
  const n = init.steps.findIndex(([k]) => k === step)
  const one: Segs = [
    ["● ", RED],
    [`${n + 1}/${init.steps.length}  ${init.steps[n]?.[1] ?? ""}`, `bold ${WHITE}`],
  ]
  return segsLen(one) <= room ? one : []
}

/** Shorter than this, the screens drop the small logo too, to keep their room for what they ask. */
const LOGO_MIN_HEIGHT = 26
/** The mascot's column: a gap, then him. */
const MASCOT_COLUMN = MASCOT.width + 2
/** The least a screen keeps for itself beside him (a 120-column terminal leaves it 67). */
const CONTENT_MIN = 66
/** Beside him a screen's content is narrower, so it wraps onto more rows: the full logo over both takes this many
 * more rows than the screen needs for it on its own. */
const MASCOT_MORE_ROWS = 8

export interface FrameLayout {
  logo: "big" | "anvil" | null
  mascot: boolean
  /** The columns and rows the screen's own content gets. */
  content: number
  rows: number
}

const logoWidth = (rows: LogoRows) => Math.max(0, ...rows.map((r) => r.length))

/** Which logo the frame shows in a window this size, whether the mascot stands beside the content, and the room that
 * leaves the content (the downloads size their progress bars by it, the channel's questions put him under their steps
 * when they leave him his). */
export function frameLayout(init: Pick<SetupInit, "big" | "anvil">, width: number, height: number, bigMinHeight: number, withMascot: boolean): FrameLayout {
  const big = { w: logoWidth(init.big), h: init.big.length }
  const anvil = { w: logoWidth(init.anvil), h: init.anvil.length }
  const pick = (bigMin: number) =>
    width >= big.w + 8 && height >= bigMin ? "big" : height >= LOGO_MIN_HEIGHT && width >= anvil.w + 20 ? "anvil" : null
  // the rows left under each logo: under the steps (and the row over them), the logo with its padding (and the glow
  // under the full one), and the row over the content
  const rows = (logo: FrameLayout["logo"]) => height - 3 - (logo === "big" ? big.h + 4 : logo === "anvil" ? anvil.h + 1 : 0)
  const inside = width - 2 * SIDE
  if (withMascot && inside - MASCOT_COLUMN >= CONTENT_MIN) {
    const logo = pick(bigMinHeight + MASCOT_MORE_ROWS)
    if (logo && rows(logo) >= MASCOT.height) return { logo, mascot: true, content: inside - MASCOT_COLUMN, rows: rows(logo) }
  }
  const logo = pick(bigMinHeight)
  return { logo, mascot: false, content: inside, rows: rows(logo) }
}

export interface SetupFrameOptions {
  /** The window's height from which the full logo shows. */
  bigMinHeight: number
  /** The mascot beside the content, when there's room for him (at his full size, MASCOT). */
  mascot?: MascotOptions
}

/** Draws the whole window's frame (its black, the steps, the logo, the mascot); returns its layout and the rect the
 * screen's own content goes in. */
export function setupFrame(frame: Frame, init: SetupInit, step: string, o: SetupFrameOptions): FrameLayout & { rect: Rect } {
  const { columns: width, rows: height } = frame.rect
  fillRect(frame, frame.rect, { bg: DASH.bg as Hex })
  const layout = frameLayout(init, width, height, o.bigMinHeight, Boolean(o.mascot))
  const title = fitSteps(stepTitle(init, step), init, step, width - 2 * SIDE)
  segs(frame, Math.floor((width - segsLen(title)) / 2), 1, title)
  if (layout.logo === "big") bigLogo(frame, init.big, width)
  else if (layout.logo === "anvil") smallLogo(frame, init.anvil, width)
  const top = height - layout.rows
  const rect = { x: SIDE, y: top, columns: Math.max(1, layout.content), rows: Math.max(1, layout.rows) }
  if (layout.mascot && o.mascot) mascot(frame, "setup", SIDE + layout.content + MASCOT_COLUMN - MASCOT.width, height - MASCOT.height, o.mascot)
  return { ...layout, rect }
}

/** The full logo two rows under the steps, each colour shaded down its height, with the forge's glow under it: red
 * into ember and back, fading out at both ends, warming up as the screen opens. */
function bigLogo(frame: Frame, rows: LogoRows, width: number) {
  const w = logoWidth(rows)
  const x0 = Math.floor((width - w) / 2)
  const y0 = 4
  const h = rows.length
  rows.forEach((row, y) => {
    const t = h > 1 ? y / (h - 1) : 0
    row.forEach(([ch, fg], x) => {
      if (!fg || ch === " ") return
      put(frame, x0 + x, y0 + y, ch, { fg: along(fg.toLowerCase() === RED ? RED_SHADE : WHITE_SHADE, t) as Hex })
    })
  })
  const glow = progress(frame, "setup:logo", "in", 900)
  const glowW = Math.min(w + 10, width - 2 * SIDE)
  const gx = Math.floor((width - glowW) / 2)
  const gy = y0 + h + 1
  for (let x = 0; x < glowW; x++) {
    const t = x / Math.max(glowW - 1, 1)
    const edge = Math.min(t, 1 - t) * 2
    const color = rgbOf(along([EMBER[0], EMBER[1], EMBER[0]], t))
    const strength = Math.min(1, edge * 1.6) * glow
    picture.dot(gx + x, gy * 2, color, strength * 0.95)
    picture.dot(gx + x, gy * 2 + 1, color, strength * 0.3)
  }
  picture.flush(frame, { x: gx, y: gy, columns: glowW, rows: 1 })
}

/** The anvil, with the name beside it in the middle of its rows. */
function smallLogo(frame: Frame, rows: LogoRows, width: number) {
  const w = logoWidth(rows)
  const total = w + 2 + cellLen("reelforge")
  const x0 = Math.floor((width - total) / 2)
  const y0 = 3
  const h = rows.length
  rows.forEach((row, y) => {
    row.forEach(([ch, fg], x) => {
      if (!fg || ch === " ") return
      put(frame, x0 + x, y0 + y, ch, { fg: along(WHITE_SHADE, h > 1 ? y / (h - 1) : 0) as Hex })
    })
  })
  const mid = y0 + Math.floor(h / 2)
  const c = put(frame, x0 + w + 2, mid, "reel", { fg: WHITE, bold: true })
  put(frame, c, mid, "forge", { fg: RED as Hex, bold: true })
}

// ---------------------------------------------------------------- styled text, wrapped

/** Styled text (its newlines start new lines) wrapped at its spaces to `width` columns; a word longer than a line
 * breaks inside. A line's own leading spaces stay; a wrapped line starts at its next word. */
export function wrapSegs(text: Segs, width: number): Segs[] {
  const room = Math.max(1, width)
  const out: Segs[] = []
  for (const line of splitLines(text)) {
    const plain = line.map((s) => s[0]).join("")
    if (cellLen(plain) <= room) {
      out.push(line)
      continue
    }
    let from = 0
    while (from < plain.length) {
      const [end, next] = breakAt(plain, from, room)
      out.push(slice(line, from, end))
      from = next
    }
  }
  return out
}

/** Where a line starting at `from` ends in `room` columns, and where the next one starts. */
function breakAt(s: string, from: number, room: number): [number, number] {
  let w = 0
  let i = from
  let space = -1
  while (i < s.length) {
    const n = s.codePointAt(i)! > 0xffff ? 2 : 1
    const cw = cellLen(s.slice(i, i + n))
    if (w + cw > room) break
    if (s[i] === " ") space = i
    w += cw
    i += n
  }
  const skip = (j: number) => {
    while (s[j] === " ") j++
    return j
  }
  if (i >= s.length) return [s.length, s.length]
  if (s[i] === " ") return [i, skip(i)]
  if (space > from && s.slice(from, space).trim()) return [space, skip(space)]
  return [Math.max(i, from + 1), Math.max(i, from + 1)]
}

/** Characters a..b of styled text. */
function slice(line: Segs, a: number, b: number): Segs {
  const out: Segs = []
  let at = 0
  for (const s of line) {
    const end = at + s[0].length
    const from = Math.max(a, at)
    const to = Math.min(b, end)
    if (to > from) out.push([s[0].slice(from - at, to - at), s[1], s[2]])
    at = end
  }
  return out
}

/** A line that starts with its indent and mark ("  1. ", "  ✓ "): what follows wraps under its own first word, not
 * under the mark. Any other line wraps as it is. */
export function hanging(line: Segs, width: number): Segs[] {
  const [head, first, ...rest] = line
  if (!head || !first || head[0].trim().length > 2) return wrapSegs(line, width)
  const lead = first[0].match(/^ */)![0] // the text's own leading spaces join the margin
  const margin = cellLen(head[0]) + lead.length
  const body = wrapSegs([[first[0].slice(lead.length), first[1], first[2]], ...rest], width - margin)
  return body.map((l, i) => (i ? [[" ".repeat(margin), ""], ...l] : [head, [lead, ""], ...l]))
}

/** Draws lines of styled text one under another from a row; returns the row after them. */
export function drawLines(frame: Frame, x: number, y: number, list: Segs[], base?: string): number {
  list.forEach((l, i) => segs(frame, x, y + i, l, { base }))
  return y + list.length
}

/** Plain text in a colour, as styled text. */
export const plain = (text: string, style = ""): Segs => [[text, style]]

// ---------------------------------------------------------------- a row of buttons

export interface Btn {
  id: string
  label: string
  onPress: () => void
  variant?: Variant
  disabled?: boolean
  /** The least columns it takes. */
  min?: number
}

const widthOf = (b: Btn) => Math.max(buttonWidth(b.label), b.min ?? 0)

/** Where each button goes in a row `width` wide, two columns apart, onto another row when the next doesn't fit: their
 * places from the row's top left, and the rows they take. */
export function buttonPlaces(list: Btn[], width: number): { at: [number, number][]; rows: number } {
  const at: [number, number][] = []
  let x = 0
  let row = 0
  for (const b of list) {
    const w = Math.min(widthOf(b), width)
    if (x > 0 && x + w > width) {
      x = 0
      row++
    }
    at.push([x, row])
    x += w + 2
  }
  return { at, rows: list.length ? row + 1 : 0 }
}

/** Draws a row of buttons (see buttonPlaces); returns the rows it took. */
export function buttonRow(frame: Frame, x: number, y: number, width: number, list: Btn[]): number {
  const { at, rows } = buttonPlaces(list, width)
  list.forEach((b, i) => {
    const [dx, dy] = at[i]!
    button(frame, b.id, x + dx, y + dy, b.label, b.onPress, { variant: b.variant, disabled: b.disabled, width: Math.min(widthOf(b), width) })
  })
  return rows
}

/** A dialog's buttons at the right of its foot: the way out first, what the dialog is for last. */
export function dialogFoot(frame: Frame, inner: Rect, y: number, list: Btn[]) {
  const total = list.reduce((n, b) => n + widthOf(b), 0) + 2 * Math.max(0, list.length - 1)
  let x = inner.x + Math.max(0, inner.columns - total)
  for (const b of list) x = button(frame, b.id, x, y, b.label, b.onPress, { variant: b.variant, disabled: b.disabled, width: widthOf(b) }) + 2
}
