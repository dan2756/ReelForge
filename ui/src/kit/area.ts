// A chart of areas drawn in pixels: each series stacked on the ones before it, each layer brightest along its edge and
// fading toward the foot, with round numbers up the left, times along the foot, a ▼ where each video went up, and while
// the pointer is over it a hairline, a light on each layer's edge and a read-out of that bucket. A chart of points
// (pointsChart) is the same for series given as points along an x axis: views since a video went up, a running total.

import type { Frame, Rect } from "tui"
import { fmtTick, internals as chartInternals, niceRange } from "../lib/chart.ts"
import { interp } from "../lib/format.ts"
import { cellLen, type Segs } from "../lib/styled.ts"
import { DASH, rgbOf } from "../theme.ts"
import { clip, fillRect, put } from "./clip.ts"
import { segs } from "./control.ts"
import { mixRgb, picture, PANEL, WHITE } from "./pixels.ts"

type Hex = `#${string}`

export interface AreaSeries {
  key: string
  color: string
  values: (number | null | undefined)[]
}

export interface AreaOptions {
  series: AreaSeries[]
  /** Buckets along the x axis (each series has a value for each). */
  n: number
  /** Labels along the foot: [bucket (fractional: 0.5 is the middle of the first), label], for a plot `pw` cells wide. */
  xLabels?: (pw: number) => [number, string][]
  /** Where a video went up: the bucket it's in (fractional), and its name. */
  marks?: { x: number; label: string }[]
  /** How far the areas have grown in, 0 to 1. */
  grow?: number
  /** What the read-out says for a bucket under the pointer (null: no read-out). */
  tip?: (slot: number) => Segs[] | null
  /** Lines (not areas): each series drawn on its own from the foot, not stacked. */
  overlay?: boolean
  /** The ground under the chart (the panel's colour). */
  ground?: number
  /** Whole numbers on the y axis (counts). */
  whole?: boolean
}

/** Draws the chart in `rect`; returns the bucket under the pointer, or null. */
export function areaChart(frame: Frame, rect: Rect, o: AreaOptions): number | null {
  const n = Math.max(1, o.n)
  const ground = o.ground ?? PANEL
  const marks = o.marks?.length ? 1 : 0
  // the highest stack (or line), for the axis
  let most = 0
  for (let j = 0; j < n; j++) {
    let sum = 0
    for (const s of o.series) {
      const v = Math.max(0, s.values[j] ?? 0)
      sum = o.overlay ? Math.max(sum, v) : sum + v
    }
    most = Math.max(most, sum)
  }
  const [lo, hi, step] = niceRange(0, most || 1, 4, o.whole !== false)
  const labels: [number, string][] = []
  for (let v = hi; v >= lo - step / 2; v -= step) labels.push([v, fmtTick(v, step)])
  const lw = Math.max(...labels.map(([, t]) => cellLen(t)))
  const left = rect.x + lw + 2
  const pw = rect.columns - lw - 2
  const rows = rect.rows - 1 - marks
  if (pw < 6 || rows < 3) return null
  const plotTop = rect.y + marks
  const top = plotTop * 2
  const height = rows * 2
  const level = (v: number) => top + height - 1 - ((v - lo) / Math.max(hi - lo, 1e-9)) * (height - 1) * (o.grow ?? 1)
  // the grid: a faint line at each round number
  const grid = mixRgb(ground, WHITE, 0.06)
  for (const [v] of labels) {
    const y = Math.round(level(v))
    if (y >= top && y < top + height) picture.block(left, y, left + pw, y + 1, grid)
  }
  // the areas, the top of the stack first: each one under it covers it from its own edge down
  const order = o.overlay ? o.series.map((_, i) => i) : o.series.map((_, i) => o.series.length - 1 - i)
  for (const k of order) {
    for (let x = 0; x < pw; x++) {
      const at = Math.max(0, Math.min(n - 1, (x + 0.5) * (n / pw) - 0.5))
      const a = Math.floor(at)
      const b = Math.min(n - 1, a + 1)
      const value = (j: number) => {
        if (o.overlay) return Math.max(0, o.series[k]!.values[j] ?? 0)
        let sum = 0
        for (let i = 0; i <= k; i++) sum += Math.max(0, o.series[i]!.values[j] ?? 0)
        return sum
      }
      const v = value(a) + (value(b) - value(a)) * (at - a)
      picture.heights[x] = level(v)
    }
    picture.curve(left, top, pw, height, rgbOf(o.series[k]!.color), 0.42, Math.min(6, pw >> 3))
  }
  // where each video went up: a dotted amber line, and its ▼ over the plot
  const markCol = (x: number) => left + Math.min(pw - 1, Math.max(0, Math.floor((x / n) * pw)))
  for (const m of o.marks ?? []) {
    const c = markCol(m.x)
    for (let y = top; y < top + height; y += 2) picture.dot(c, y, rgbOf(DASH.warn), 0.55)
  }
  // the pointer: a hairline down its bucket, and a light on each layer's edge there
  const { x: px, y: py } = frame.pointer
  let slot: number | null = null
  if (px >= left && px < left + pw && py >= plotTop - marks && py < plotTop + rows && clip.has(px, py)) slot = Math.min(n - 1, Math.floor(((px - left) / pw) * n))
  const inside = { left, top, right: left + pw, bottom: top + height }
  const slotX = slot === null ? 0 : left + Math.min(pw - 1, Math.floor(((slot + 0.5) / n) * pw))
  const edges: number[] = []
  if (slot !== null) {
    let sum = 0
    for (const s of o.series) {
      const v = Math.max(0, s.values[slot] ?? 0)
      sum = o.overlay ? v : sum + v
      edges.push(level(sum))
      picture.glow(slotX, level(sum), 3.5, WHITE, 0.4, inside)
    }
  }
  picture.flush(frame, { x: left, y: plotTop, columns: pw, rows })
  // the numbers up the left, and the times along the foot
  for (const [v, t] of labels) {
    const y = Math.floor(level(v) / 2)
    if (y >= plotTop && y < plotTop + rows) put(frame, left - 2 - cellLen(t), y, t, { fg: DASH.faint as Hex })
  }
  const foot = plotTop + rows
  let free = left
  for (const [x, t] of o.xLabels?.(pw) ?? []) {
    const c = left + Math.round((x / n) * pw) - Math.floor(cellLen(t) / 2)
    const at = Math.max(left, Math.min(left + pw - cellLen(t), c))
    if (at < free) continue
    put(frame, at, foot, t, { fg: DASH.faint as Hex })
    free = at + cellLen(t) + 2
  }
  // the videos' marks, with as much of each name as fits before the next
  if (marks) {
    const placed = (o.marks ?? []).map((m) => ({ c: markCol(m.x), label: m.label })).sort((a, b) => a.c - b.c)
    placed.forEach((m, i) => {
      const room = (placed[i + 1]?.c ?? left + pw + 1) - m.c - 3
      put(frame, m.c, rect.y, "▼", { fg: DASH.warn as Hex })
      if (room >= 4) put(frame, m.c + 2, rect.y, m.label, { fg: DASH.warn as Hex }, { x: m.c + 2, y: rect.y, columns: room, rows: 1 })
    })
  }
  if (slot !== null) {
    for (let r = plotTop; r < plotTop + rows; r++) picture.mark(frame, slotX, r, "│", 0x6f6f8c)
    for (const e of edges) picture.mark(frame, slotX, Math.floor(e / 2), "●", WHITE)
    const tip = o.tip?.(slot)
    if (tip?.length) {
      const w = Math.max(...tip.map((l) => l.reduce((a, s) => a + cellLen(s[0]), 0))) + 4
      const h = tip.length
      const tx = slotX + 3 + w < left + pw ? slotX + 3 : Math.max(left, slotX - 3 - w)
      const ty = Math.max(plotTop, Math.min(plotTop + rows - h, Math.floor((edges[edges.length - 1] ?? top) / 2) - h))
      const box = { x: tx, y: ty, columns: w, rows: h }
      fillRect(frame, box, { bg: DASH.raised as Hex })
      clip.on(DASH.raised, () => tip.forEach((line, i) => segs(frame, tx + 2, ty + i, line, { width: w - 3 })))
    }
  }
  return slot
}

// ---------------------------------------------------------------- points

/** A series as points (x, y): the area under them, filled and glowing along its edge (the default), or their line
 * alone, a pixel thick. */
export interface PointSeries {
  key: string
  color: string
  xs: number[]
  ys: number[]
  style?: "area" | "line"
  /** Stretches that are estimates, not readings (x from, x to): hatched. */
  est?: [number, number][]
}

export interface PointsOptions {
  series: PointSeries[]
  /** The x axis runs from 0 to this: hours since a video went up, or buckets of time. */
  span: number
  /** Labels along the foot: [x, label], for a plot `pw` cells wide. */
  xLabels?: (pw: number) => [number, string][]
  /** Where a video went up: its x, and its name. */
  marks?: { x: number; label: string }[]
  /** How far the lines have drawn in from the left, 0 to 1. */
  grow?: number
  /** What the read-out says for the bucket under the pointer (x from slot to slot + 1, read at its end). */
  tip?: (slot: number) => Segs[] | null
  /** The y axis from 0; otherwise it hugs the numbers, so growth shows. */
  zero?: boolean
  /** Whole numbers on the y axis (counts). */
  whole?: boolean
  ground?: number
}

const MARK_MIN = 4 // the shortest a mark's name gets: "Moon…"

/** Draws a chart of points in `rect`: round numbers up the left, labels along the foot, a ▼ where each video went up,
 * and while the pointer is over it a hairline at the end of its bucket, a light on each series there and a read-out.
 * Returns the bucket under the pointer (x from it to it + 1), or null. */
export function pointsChart(frame: Frame, rect: Rect, o: PointsOptions): number | null {
  const span = Math.max(o.span, 1e-9)
  const ground = o.ground ?? PANEL
  const marks = o.marks?.length ? 1 : 0
  const series = o.series.map(sortedPoints).filter((s) => s.xs.length)
  const ys = series.flatMap((s) => s.ys)
  const [lo0, hi0] = !ys.length ? [0, 1] : o.zero ? [0, Math.max(...ys)] : chartInternals.hug(ys)
  const rows = rect.rows - 1 - marks
  // about a round number every three rows, up to four
  const [lo, hi, step] = niceRange(lo0, hi0, Math.max(2, Math.min(4, Math.floor(rows / 3))), o.whole !== false)
  const ticks: [number, string][] = []
  for (let v = hi; v >= lo - step / 2; v -= step) ticks.push([v, fmtTick(v, step)])
  const lw = Math.max(...ticks.map(([, t]) => cellLen(t)))
  const left = rect.x + lw + 2
  const pw = rect.columns - lw - 2
  if (pw < 6 || rows < 3) return null
  const plotTop = rect.y + marks
  const top = plotTop * 2
  const height = rows * 2
  const level = (v: number) => top + height - 1 - ((v - lo) / Math.max(hi - lo, 1e-9)) * (height - 1)
  const colOf = (x: number) => Math.min(pw - 1, Math.max(0, Math.floor((x / span) * pw)))
  const grid = mixRgb(ground, WHITE, 0.06)
  for (const [v] of ticks) {
    const y = Math.round(level(v))
    if (y >= top && y < top + height) picture.block(left, y, left + pw, y + 1, grid)
  }
  // the numbers up the left: the top and the bottom ones, then those that don't touch one already there
  const labels: [number, string][] = []
  for (const k of [0, ticks.length - 1, ...ticks.keys()]) {
    const [v, t] = ticks[k]!
    const y = Math.floor(level(v) / 2)
    if (labels.every(([q]) => Math.abs(q - y) > 1)) labels.push([y, t])
  }
  const named = markPlaces(
    (o.marks ?? []).map((m) => ({ c: left + colOf(m.x), label: m.label })),
    left,
    left + pw,
  )
  // the areas first, the lines over them, each drawn in from the left
  const grow = Math.max(0, Math.min(1, o.grow ?? 1))
  for (const s of [...series].sort((a, b) => Number(a.style === "line") - Number(b.style === "line"))) {
    const first = colOf(s.xs[0]!)
    const last = Math.min(pw - 1, Math.ceil((s.xs[s.xs.length - 1]! / span) * pw) - 1)
    const to = first + Math.floor((last - first + 1) * grow) - 1
    if (to < first) continue
    const width = to - first + 1
    const color = rgbOf(s.color)
    for (let c = first; c <= to; c++) {
      const x = Math.min(Math.max(((c + 0.5) / pw) * span, s.xs[0]!), s.xs[s.xs.length - 1]!)
      picture.heights[c - first] = level(interp(s.xs, s.ys, x))
    }
    if (s.style === "line") {
      // a pixel thick, joined up and down where it steps
      let prev: number | null = null
      for (let k = 0; k < width; k++) {
        const y = Math.round(picture.heights[k]!)
        const [a, b] = prev === null ? [y, y] : [Math.min(prev, y), Math.max(prev, y)]
        for (let py = a; py <= b; py++) picture.dot(left + first + k, py, color, 1)
        prev = y
      }
      continue
    }
    picture.curve(left + first, top, width, height, color, 0.42, Math.min(6, width >> 3))
    // what's an estimate: the area dimmed, with lighter diagonals across it
    const stripe = mixRgb(color, WHITE, 0.3)
    for (let k = 0; k < width; k++) {
      const x = ((first + k + 0.5) / pw) * span
      if (!(s.est ?? []).some(([a, b]) => a < x && x < b)) continue
      const px = left + first + k
      for (let py = Math.ceil(picture.heights[k]!); py < top + height; py++) {
        if ((px + py) % 4 === 0) picture.dot(px, py, stripe, 0.6)
        else picture.dot(px, py, ground, 0.35)
      }
    }
  }
  for (const m of named) for (let y = top; y < top + height; y += 2) picture.dot(m.c, y, rgbOf(DASH.warn), 0.55)
  // the pointer: the bucket under it, read at its end
  const { x: px, y: py } = frame.pointer
  let slot: number | null = null
  if (px >= left && px < left + pw && py >= plotTop - marks && py < plotTop + rows && clip.has(px, py))
    slot = Math.max(0, Math.min(Math.ceil(span) - 1, Math.floor(((px - left + 0.5) / pw) * span)))
  const inside = { left, top, right: left + pw, bottom: top + height }
  const lights: [number, number][] = []
  if (slot !== null) {
    for (const s of series) {
      const end = s.xs[s.xs.length - 1]!
      if (slot + 1 < s.xs[0]! || slot >= end) continue
      const x = Math.min(slot + 1, end)
      lights.push([left + colOf(x - 1e-9), level(interp(s.xs, s.ys, x))])
    }
    for (const [x, y] of lights) picture.glow(x, y, 3.5, WHITE, 0.4, inside)
  }
  picture.flush(frame, { x: left, y: plotTop, columns: pw, rows })
  for (const [y, t] of labels) if (y >= plotTop && y < plotTop + rows) put(frame, left - 2 - cellLen(t), y, t, { fg: DASH.faint as Hex })
  const foot = plotTop + rows
  let free = left
  for (const [x, t] of o.xLabels?.(pw) ?? []) {
    const c = left + Math.round((x / span) * pw) - Math.floor(cellLen(t) / 2)
    const at = Math.max(left, Math.min(left + pw - cellLen(t), c))
    if (at < free) continue
    put(frame, at, foot, t, { fg: DASH.faint as Hex })
    free = at + cellLen(t) + 2
  }
  for (const m of named) put(frame, m.at, rect.y, m.text, { fg: DASH.warn as Hex })
  if (slot !== null) {
    const hair = lights[0]?.[0] ?? left + colOf(Math.min(slot + 1, span) - 1e-9)
    for (let r = plotTop; r < plotTop + rows; r++) picture.mark(frame, hair, r, "│", 0x6f6f8c)
    for (const [x, y] of lights) picture.mark(frame, x, Math.floor(y / 2), "●", WHITE)
    const tip = o.tip?.(slot)
    const highest = Math.min(top + height, ...lights.map(([, y]) => y))
    if (tip?.length) readout(frame, tip, hair, highest / 2, { x: left, y: plotTop, columns: pw, rows })
  }
  return slot
}

/** A series' points with a number for both x and y, in order of x. */
function sortedPoints(s: PointSeries): PointSeries {
  const pts = s.xs
    .map((x, i) => [x, s.ys[i] ?? NaN] as [number, number])
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  return { ...s, xs: pts.map((p) => p[0]), ys: pts.map((p) => p[1]) }
}

/** Where each mark's ▼ and name go on the chart's top row (marks a column or two apart share one): the name after the
 * ▼, or before it ("colour… ▼") where there's more room there, in as many whole words as fit. A mark with no room even
 * for its first word is left out, so there's never an arrow that doesn't say what it points at. */
export function markPlaces(list: { c: number; label: string }[], left: number, right: number): { c: number; text: string; at: number }[] {
  const groups: { c: number; label: string }[] = []
  for (const m of [...list].sort((a, b) => a.c - b.c)) {
    const last = groups[groups.length - 1]
    if (last && m.c - last.c <= 2) last.label += ` + ${m.label}`
    else groups.push({ ...m })
  }
  const out: { c: number; text: string; at: number }[] = []
  let end = left - 2 // the column after the last name placed
  groups.forEach((g, i) => {
    const next = groups[i + 1]?.c ?? right + 1
    const after = Math.min(next - g.c - 3, right - g.c - 2) // "▼ name", a column before the next ▼
    const before = g.c - end - 4 // "name ▼", two columns after the last name
    const room = Math.max(after, before)
    const name = cellLen(g.label) <= room ? g.label : room >= MARK_MIN ? chartInternals.shorten(g.label, room) : ""
    if (!name) return
    const text = cellLen(name) <= after ? `▼ ${name}` : `${name} ▼`
    const at = text.startsWith("▼") ? g.c : g.c - cellLen(name) - 1
    out.push({ c: g.c, text, at })
    end = at + cellLen(text)
  })
  return out
}

/** The read-out beside the hairline at column `x`, its foot at row `y` or above, kept inside the plot. */
function readout(frame: Frame, tip: Segs[], x: number, y: number, plot: Rect) {
  const w = Math.max(...tip.map((l) => l.reduce((a, s) => a + cellLen(s[0]), 0))) + 4
  const h = tip.length
  const tx = x + 3 + w < plot.x + plot.columns ? x + 3 : Math.max(plot.x, x - 3 - w)
  const ty = Math.max(plot.y, Math.min(plot.y + plot.rows - h, Math.floor(y) - h))
  const box = { x: tx, y: ty, columns: w, rows: h }
  fillRect(frame, box, { bg: DASH.raised as Hex })
  clip.on(DASH.raised, () => tip.forEach((line, i) => segs(frame, tx + 2, ty + i, line, { width: w - 3 })))
}
