// The Stats tab: your views, followers and likes added up across the platforms you count, over time. The platforms
// at the top left are ticked while they count in the totals (click one to leave it out, or back in), the range is at
// the top right, and each chart is the total as a glowing area, hatched where it's an estimate (the computer was off),
// with a ▼ where each video went up; point at it for the totals then, with each platform's part. Beside each chart
// (under it in a narrow window): every platform's number now, what it gained over the range, its share of the total
// and what it gained bucket by bucket. A window too short for the three charts scrolls.

import type { Frame, Rect } from "tui"
import { pointsChart } from "../kit/area.ts"
import { put } from "../kit/clip.ts"
import { button, segs } from "../kit/control.ts"
import { progress } from "../kit/motion.ts"
import { panel, reading, scroller } from "../kit/panel.ts"
import { PANEL, picture } from "../kit/pixels.ts"
import { clockLabels, MARK, type Slot } from "../lib/chart.ts"
import { fit } from "../lib/fit.ts"
import { cellLen, segsLen, type Parts, type Segs } from "../lib/styled.ts"
import { DASH, rgbOf } from "../theme.ts"
import type { DashState } from "./state.ts"
import type { TotalsMetric, TotalsRow, TotalsToggle, TotalsView } from "./types.ts"
import { emptyChart, heading } from "./videos.ts"

type Hex = `#${string}`

const METRICS = ["views", "followers", "likes"] as const // the Overview's order
type Metric = (typeof METRICS)[number]
/** Narrower than this, each chart's breakdown goes under it instead of beside it. */
export const SIDE_BY_SIDE = 120
/** The breakdown's width beside its chart: about a quarter of the window, within these. */
export const BREAKDOWN_WIDTH: [number, number] = [46, 60]
/** The charts share the window's height while each gets this many rows; in a shorter one each gets ROW and the tab
 * scrolls. */
export const MIN_ROW = 10
const ROW = 14
/** Rows a chart takes over its breakdown in a narrow window. */
const NARROW_CHART = 16

/** Whether every chart (with its breakdown beside it) fits in `height` rows, at least MIN_ROW each: under the controls
 * and the space below them, with a row between charts. */
export function shareHeight(height: number): boolean {
  return height - 2 - (METRICS.length - 1) >= METRICS.length * MIN_ROW
}

/** A count in full: 21,034. */
export function exact(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? "—" : Math.round(n).toLocaleString("en-US")
}

/** +1,203 or −40. */
export function signed(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return ""
  const r = Math.round(n)
  return (r >= 0 ? "+" : "−") + Math.abs(r).toLocaleString("en-US")
}

const since = new Map<string, number>()

export function stats(frame: Frame, rect: Rect, s: DashState) {
  const view = s.bridge.view<TotalsView>("totals")
  if (!view) {
    if (!since.has("totals")) since.set("totals", frame.time)
    return reading(frame, { ...rect, x: rect.x + 1, y: rect.y + 1 }, "your stats", since.get("totals")!)
  }
  const side = rect.columns >= SIDE_BY_SIDE
  const beside = Math.min(Math.max(Math.round(rect.columns * 0.28), BREAKDOWN_WIDTH[0]), BREAKDOWN_WIDTH[1])
  // The charts grow in again on a new range, or when a platform goes in or out of the totals.
  const animate = `${view.range}|${view.toggles.map((t) => (t.counted ? t.key : "")).join(",")}`
  const top = rect.y + controls(frame, rect, s, view) + 1
  const body = { ...rect, y: top, rows: rect.y + rect.rows - top }
  const row = (r: Rect, m: Metric) => {
    totalChart(frame, { ...r, columns: r.columns - beside - 1 }, m, view.metrics[m], animate)
    breakdown(frame, { ...r, x: r.x + r.columns - beside, columns: beside }, view.metrics[m], animate)
  }
  if (side && shareHeight(rect.rows)) {
    const each = Math.floor((body.rows - (METRICS.length - 1)) / METRICS.length)
    METRICS.forEach((m, i) => {
      const y = body.y + i * (each + 1)
      row({ ...body, y, rows: i === METRICS.length - 1 ? body.y + body.rows - y : each }, m)
    })
  } else if (side) {
    // A short window: each chart and its breakdown beside it ROW rows high, scrolling.
    scroller(frame, "tab:totals", body, METRICS.length * (ROW + 1) - 1, (c) => {
      METRICS.forEach((m, i) => row({ ...c, y: c.y + i * (ROW + 1), rows: ROW }, m))
    })
  } else {
    // A narrow window: each chart with its breakdown under it, scrolling.
    const height = (m: Metric) => NARROW_CHART + 1 + breakdownRows(view.metrics[m]) + 1
    scroller(frame, "tab:totals", body, METRICS.reduce((n, m) => n + height(m), 0) - 1, (c) => {
      let y = c.y
      for (const m of METRICS) {
        totalChart(frame, { ...c, y, rows: NARROW_CHART }, m, view.metrics[m], animate)
        breakdown(frame, { ...c, y: y + NARROW_CHART + 1, rows: breakdownRows(view.metrics[m]) }, view.metrics[m], animate)
        y += height(m)
      }
    })
  }
}

// ---------------------------------------------------------------- the platforms and the range

/** The ranges, the chosen one filled, the others plain words (the Overview's look). */
function rangeSegs(list: Segs | undefined): Segs {
  return (list ?? [])
    .filter((seg) => seg[0].trim())
    .flatMap((seg, i): Segs => {
      const gap: Segs = i ? [["  ", ""]] : []
      return seg[2] ? [...gap, [seg[0], DASH.muted, seg[2]]] : [...gap, [seg[0], "bold #000000 on #ffffff"]]
    })
}

const ADD_UP = "Add up"

/** A pill's label: ticked or not, and the platform's name (or TT / YT / IG / X when there's no room). */
function pillLabel(t: TotalsToggle, short: boolean): string {
  return `${t.counted && t.has ? "✓" : "○"} ${short ? t.short : t.name}`
}

/** The columns a row of pills takes: "Add up", then each pill (a button: its label and two spaces either side) and the
 * space after it. */
function pillsWidth(toggles: TotalsToggle[], short: boolean): number {
  return cellLen(ADD_UP) + 2 + toggles.reduce((n, t) => n + cellLen(pillLabel(t, short)) + 4 + 1, 0)
}

/** "Add up" and a pill for each platform you've connected, then the ranges: on one row while they fit, else two.
 * Returns the rows they took. */
function controls(frame: Frame, rect: Rect, s: DashState, view: TotalsView): number {
  const toggles = view.toggles ?? []
  const ranges = rangeSegs(view.ranges)
  const room = rect.columns - 1 // its padding
  const short = pillsWidth(toggles, false) > room
  const oneRow = pillsWidth(toggles, short) + 4 + segsLen(ranges) <= room
  let x = put(frame, rect.x + 1, rect.y, ADD_UP, { fg: DASH.faint as Hex }) + 2
  for (const t of toggles) {
    const on = t.counted && t.has
    x =
      button(frame, `count-${t.key}`, x, rect.y, pillLabel(t, short), () => s.bridge.send("count_platform", t.key), {
        variant: on ? "default" : "ghost",
        accent: on ? t.color : undefined,
        disabled: !t.has,
      }) + 1
  }
  if (oneRow) {
    segs(frame, rect.x + rect.columns - segsLen(ranges), rect.y, ranges, { focus: "stats-ranges" })
    return 1
  }
  segs(frame, rect.x + 1, rect.y + 2, ranges, { focus: "stats-ranges", width: room })
  return 3
}

// ---------------------------------------------------------------- the charts

/** A chart's time axis: clockLabels' round hours (the weekday at midnight) while it spans a week or less, the dates
 * at midnight on a longer one (weekdays would repeat). */
export function timeLabels(slots: Slot[], pw: number, stepH: number): [number, string][] {
  if (stepH >= 24 || slots.length * stepH <= 24 * 7) return clockLabels(slots, pw, stepH)
  const day = (24 / stepH) * (pw / Math.max(slots.length, 1)) // columns a day
  const every = [1, 2, 3, 5, 7, 14, 30].find((k) => k * day >= 9) ?? 60
  const midnights = slots.flatMap((t, i): [number, string][] => (t.hour === 0 ? [[i, t.date]] : []))
  // counted back from the newest, so today always has its date
  return midnights.filter((_, k) => (midnights.length - 1 - k) % every === 0)
}

/** A chart's title while the pointer is over bucket `slot`: when it was, the total then and what the bucket added, and
 * each counted platform's part. A bucket drawn as an estimate, all of it or part, says so with its numbers marked ≈
 * (the total only when it's an estimate itself); so does a platform estimated then (in a gap in its readings) while
 * the total isn't. */
export function hoverTitle(view: TotalsMetric, slot: number): Parts {
  const head: Parts = [
    [[[`${view.name}  `, "bold"]], 2],
    [[[`${view.slots?.[slot]?.label ?? ""}  `, `bold ${MARK}`]], 0],
  ]
  const h = view.hover?.[slot]
  if (!h) return [...head, [[["not read then", DASH.muted]], 0]]
  const share = h.share ?? 0
  const out: Parts = [...head, [[[(h.estimated ? "≈" : "") + exact(h.total), "bold"], ["  ", ""]], 0]]
  if (h.gain !== null && Math.round(h.gain) !== 0)
    out.push([[[`${share > 0 ? "≈" : ""}${signed(h.gain)}  `, h.gain > 0 ? DASH.good : DASH.bad]], 1])
  if (share > 0) out.push([[[`${share >= 0.999 ? "estimated" : "partly estimated"}  `, DASH.muted]], 0])
  for (const r of view.rows ?? []) {
    const v = h.each[r.key]
    const guess = !h.estimated && h.est?.includes(r.key) ? "≈" : ""
    if (v !== undefined && v !== null) out.push([[[`${r.short} ${guess}${exact(v)}  `, r.color]], 3])
  }
  if (slot === (view.n ?? 0) - 1) out.push([[["now", DASH.muted]], 4])
  return out
}

/** The read-out beside the hairline: when, the total then and what the bucket added, and each counted platform's. */
function tipLines(view: TotalsMetric, slot: number): Segs[] | null {
  const h = view.hover?.[slot]
  if (!h) return null
  const share = h.share ?? 0
  const rows: Segs[] = [[[view.slots?.[slot]?.label ?? "", DASH.muted]]]
  const gain: Segs = h.gain !== null && Math.round(h.gain) !== 0 ? [[`  ${share > 0 ? "≈" : ""}${signed(h.gain)}`, h.gain > 0 ? DASH.good : DASH.bad]] : []
  rows.push([[(h.estimated ? "≈" : "") + exact(h.total), "bold #ffffff"], ...gain])
  const names = Math.max(0, ...(view.rows ?? []).map((r) => cellLen(r.name)))
  for (const r of view.rows ?? []) {
    const v = h.each[r.key]
    if (v === undefined || v === null) continue
    const guess = !h.estimated && h.est?.includes(r.key) ? "≈" : ""
    rows.push([["● ", r.color], [r.name.padEnd(names + 2), DASH.muted], [`${guess}${exact(v)}`, DASH.text]])
  }
  return rows
}

const hover = new Map<string, number | null>()

/** The counted platforms added up: a glowing area that hugs the numbers (so growth shows), with the time along the
 * bottom and a ▼ where each video went up. */
function totalChart(frame: Frame, rect: Rect, metric: string, view: TotalsMetric | undefined, animate: string) {
  const slot = hover.get(metric) ?? null
  panel(frame, rect, {}, (inner) => {
    const title: Parts = !view?.title ? [[[[view?.name ?? metric.toUpperCase(), "bold"]], 0]] : slot === null ? view.title : hoverTitle(view, slot)
    segs(frame, inner.x, inner.y, heading(fit(title, inner.columns)), { base: DASH.muted, width: inner.columns })
    let y = inner.y + 2
    if (view?.note?.length) {
      segs(frame, inner.x, inner.y + 1, view.note, { width: inner.columns })
      y = inner.y + 3
    }
    const chart = { x: inner.x, y, columns: inner.columns, rows: inner.y + inner.rows - y }
    if (!view?.series?.length || view.empty) {
      hover.set(metric, null)
      return emptyChart(frame, chart, view ? view.empty : " ")
    }
    const got = pointsChart(frame, chart, {
      series: view.series.map((x) => ({ key: x.key, color: x.color, xs: x.xs ?? [], ys: x.ys ?? [], style: x.style === "line" ? "line" : "area", est: x.est })),
      span: view.n ?? 1,
      xLabels: (pw) => timeLabels(view.slots ?? [], pw, view.step_h ?? 1),
      marks: view.marks,
      grow: progress(frame, `chart:totals:${metric}`, animate, 750),
      ground: PANEL,
      tip: (j) => tipLines(view, j),
    })
    if (got !== slot) {
      hover.set(metric, got)
      frame.redraw()
    }
  })
}

// ---------------------------------------------------------------- the breakdown

/** Where a breakdown's columns go in `w` columns: the names, each platform's number now and its gain over the chart's
 * span, then while there's room what it gained in each bucket (a sparkline) and its share of the total. */
export function columns(rows: TotalsRow[], total: TotalsMetric["total"], w: number) {
  const now = Math.max(3, cellLen(exact(total?.value)), ...rows.map((r) => cellLen(exact(r.value))))
  const gain = Math.max(cellLen(GAINED), cellLen(signed(total?.gained)), ...rows.map((r) => cellLen(signed(r.gained))))
  const longest = Math.max(cellLen("BY PLATFORM"), cellLen("Added up"), ...rows.map((r) => cellLen(r.name) + 2)) + 1
  const name = Math.max(Math.min(longest, w - now - 2 - gain), 1)
  const rest = Math.max(w - name - now - 2 - gain, 0) // for the sparkline and the share
  const spark = rest - 2 - SHARE >= 6 ? rest - 2 - SHARE : 0 // two spaces before it, then the percentage
  return { name, now, gain, rest, spark }
}

type Columns = ReturnType<typeof columns>
const GAINED = "gained"
const SHARE = 6 // the share's column: " share" over " 100%"

/** What a sparkline's columns are, for the header over it: per hour, per 6h, per day. */
function per(stepH: number | undefined): string {
  if (!stepH) return ""
  if (stepH === 1) return "per hour"
  if (stepH % 24 === 0) return stepH === 24 ? "per day" : `per ${stepH / 24} days`
  return `per ${stepH}h`
}

/** The buckets a breakdown's sparklines cover: from the first one any platform has a gain for (a range longer than
 * the history starts empty) to now, the same for every platform so they line up. */
export function trimmed(rows: TotalsRow[]): (number | null)[][] {
  const first = Math.min(...rows.map((r) => r.gains.findIndex((g) => g !== null)).filter((i) => i >= 0))
  return rows.map((r) => (Number.isFinite(first) ? r.gains.slice(first) : r.gains))
}

/** One platform's line: its name, its number now and its gain, then when it was last read once that's a while ago, or
 * its share of the total; one left out (or not read yet) says so instead. spark: its sparkline goes after the line,
 * before `share`. */
export function rowLine(r: TotalsRow, c: Columns): { line: Segs; spark: boolean; share: string } {
  const counted = r.counted
  const line: Segs = [
    [((counted ? "● " : "○ ") + r.name).slice(0, c.name).padEnd(c.name), counted ? `bold ${r.color}` : DASH.faint],
    [exact(r.value).padStart(c.now), counted ? `bold ${DASH.text}` : DASH.faint],
    ["  ", ""],
    [signed(r.gained).padStart(c.gain), !counted ? DASH.faint : (r.gained ?? 0) >= 0 ? DASH.good : DASH.bad],
  ]
  const pct = r.share === null ? "" : `${Math.round(r.share * 100)}%`
  if (c.rest < 6) return { line, spark: false, share: "" }
  if (!counted) return { line: [...line, [`  ${r.value === null ? "not read yet" : "left out"}`.slice(0, c.rest), DASH.faint]], spark: false, share: "" }
  if (!c.spark) return { line: [...line, [pct.padStart(c.rest), DASH.muted]], spark: false, share: "" }
  if (r.stale) return { line: [...line, ["  " + r.stale.slice(0, c.spark).padEnd(c.spark), DASH.faint]], spark: false, share: pct }
  return { line, spark: true, share: pct }
}

/** Rows a breakdown takes under its chart in a narrow window. */
function breakdownRows(view: TotalsMetric | undefined): number {
  return (view?.rows?.length ?? 0) * 3 + 7
}

/** How a breakdown lays out in its panel: its columns, whether there's a row of space under each platform, and how
 * many rows high each sparkline is. */
function breakdownFit(view: TotalsMetric | undefined, inner: Rect) {
  const rows = view?.rows ?? []
  const c = columns(rows, view?.total, inner.columns)
  const tall = c.spark && inner.rows >= rows.length * 3 + 4 ? 2 : 1
  const roomy = inner.rows >= rows.length * 2 + 4
  return { rows, c, tall, roomy, step: tall + (roomy ? 1 : 0) }
}

/** Every platform's number now, its gain over the chart's span, what it gained bucket by bucket (a glowing curve) and
 * its share of the total; then the counted ones added up. */
function breakdown(frame: Frame, rect: Rect, view: TotalsMetric | undefined, animate: string) {
  const grow = progress(frame, `breakdown:${view?.name}`, animate, 700)
  const gains = trimmed(view?.rows ?? [])
  panel(
    frame,
    rect,
    {
      pixels: (inner) => {
        const { rows, c, tall, step } = breakdownFit(view, inner)
        const left = inner.x + c.name + c.now + 2 + c.gain + 2
        rows.forEach((r, i) => {
          if (!rowLine(r, c).spark) return
          spark(left, inner.y + 2 + i * step, c.spark, tall, gains[i] ?? [], r.color, grow)
        })
      },
    },
    (inner) => {
      const { rows, c, roomy, step } = breakdownFit(view, inner)
      const head: Segs = [
        ["BY PLATFORM".slice(0, c.name).padEnd(c.name), "bold #ffffff"],
        ["now".padStart(c.now), DASH.faint],
        ["  ", ""],
        [GAINED.padStart(c.gain), DASH.faint],
        ...(c.spark ? ([["  " + per(view?.step_h).slice(0, c.spark).padEnd(c.spark), DASH.faint], ["share".padStart(SHARE), DASH.faint]] as Segs) : []),
        ...(!c.spark && c.rest >= 6 ? ([["share".padStart(c.rest), DASH.faint]] as Segs) : []),
      ]
      segs(frame, inner.x, inner.y, head, { width: inner.columns })
      let y = inner.y + 2
      for (const r of rows) {
        const { line, share } = rowLine(r, c)
        segs(frame, inner.x, y, line, { width: inner.columns })
        if (share) put(frame, inner.x + inner.columns - cellLen(share), y, share, { fg: DASH.muted as Hex })
        y += step
      }
      const total = view?.total
      if (!total) return
      if (!roomy) y += 1
      put(frame, inner.x, y, "─".repeat(inner.columns), { fg: DASH.border as Hex })
      segs(
        frame,
        inner.x,
        y + 1,
        [
          ["Added up".slice(0, c.name).padEnd(c.name), "bold #ffffff"],
          [exact(total.value).padStart(c.now), `bold ${DASH.text}`],
          ["  ", ""],
          [signed(total.gained).padStart(c.gain), (total.gained ?? 0) >= 0 ? DASH.good : DASH.bad],
        ],
        { width: inner.columns },
      )
    },
  )
}

/** What a platform gained in each bucket, as a glowing curve `tall` rows high from row `row`, `width` columns across:
 * each column the most it gained in the buckets under it, the oldest fading in from nothing. */
function spark(left: number, row: number, width: number, tall: number, gains: (number | null)[], color: string, grow: number) {
  const data = gains.map((g) => Math.max(g ?? 0, 0))
  if (!data.length || width <= 0) return
  const cols: number[] = []
  for (let i = 0; i < width; i++) {
    const a = Math.floor((i * data.length) / width)
    const b = Math.max(Math.floor(((i + 1) * data.length) / width), a + 1)
    cols.push(Math.max(...data.slice(a, b)))
  }
  const hi = Math.max(...cols)
  if (!(hi > 0)) return
  const top = row * 2
  const height = tall * 2
  cols.forEach((v, x) => (picture.heights[x] = top + height - (v / hi) * height * grow))
  picture.curve(left, top, width, height, rgbOf(color), 0.5, Math.floor(width / 3))
}
