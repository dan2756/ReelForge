// A chart of areas drawn in pixels: each series stacked on the ones before it, each layer brightest along its edge and
// fading toward the foot, with round numbers up the left, times along the foot, a ▼ where each video went up, and while
// the pointer is over it a hairline, a light on each layer's edge and a read-out of that bucket.

import type { Frame, Rect } from "tui"
import { fmtTick, niceRange } from "../lib/chart"
import { cellLen, type Segs } from "../lib/styled"
import { DASH, rgbOf } from "../theme"
import { clip, fillRect, put } from "./clip"
import { segs } from "./control"
import { mixRgb, picture, PANEL, WHITE } from "./pixels"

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
