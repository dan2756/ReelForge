// The Overview tab: a tile per platform and one for them all (followers in big pixel digits that count up, the day's
// change, views and likes, and the views per hour as a glowing curve), today's badges, views / followers / likes gained
// per hour (or 6 hours, or day) as areas stacked by platform with a ▼ where each video went up, Top performers, and how
// the latest video is doing.

import type { Frame, Rect } from "tui"
import { areaChart } from "../kit/area.ts"
import { clip, put } from "../kit/clip.ts"
import { hovered, segs, lines as drawLines } from "../kit/control.ts"
import { table } from "../kit/lists.ts"
import { progress } from "../kit/motion.ts"
import { panel, reading, scroller, windowMap } from "../kit/panel.ts"
import { digitsCells, hasDigits, picture, PANEL, WHITE } from "../kit/pixels.ts"
import { clockLabels } from "../lib/chart.ts"
import { fit } from "../lib/fit.ts"
import { fmtDelta, fmtNum, shortNum, sigNum } from "../lib/format.ts"
import { cellLen, lines, segsLen, type Parts, type Segs } from "../lib/styled.ts"
import { BLUE, DASH, rgbOf } from "../theme.ts"
import { cardLines, wrapLines } from "./cards.ts"
import type { DashState } from "./state.ts"
import { metricTitle, pickVariant } from "./titles.ts"
import { badgesHow } from "./videos.ts"
import type { CardView, MetricView, TableView, TrendsView, Variant } from "./types.ts"

type Hex = `#${string}`

/** Rows a tile takes: its padding, the name, three for the big number, a space, views and likes. */
export const TILE_ROWS = 8
/** Narrower than this, Top performers goes under the charts instead of beside them. */
const SIDE_BY_SIDE = 140
/** The right-hand column's width beside the charts. */
const SIDE = 74


export function overview(frame: Frame, rect: Rect, s: DashState) {
  const cards = s.bridge.view<{ cards: CardView[] }>("cards")
  if (!cards) {
    return reading(frame, { ...rect, x: rect.x + 1, y: rect.y + 1 }, "your stats", s.waiting("cards", frame))
  }
  const badges = s.bridge.view<{ line: Parts }>("badges")
  const badgeRows = badges?.line?.length ? 3 : 0
  if (rect.columns >= SIDE_BY_SIDE) {
    let y = rect.y
    tiles(frame, { ...rect, y, rows: TILE_ROWS }, s, cards.cards)
    y += TILE_ROWS + 1
    if (badgeRows) {
      badgeStrip(frame, { ...rect, y, rows: badgeRows }, badges!.line)
      y += badgeRows + 1
    }
    const rest = { x: rect.x, y, columns: rect.columns, rows: rect.y + rect.rows - y }
    const left = { ...rest, columns: rest.columns - SIDE - 1 }
    const right = { ...rest, x: rest.x + rest.columns - SIDE, columns: SIDE }
    trends(frame, left, s)
    const latestRows = Math.min(11, Math.max(6, Math.floor(right.rows / 3)))
    top(frame, { ...right, rows: right.rows - latestRows - 1 }, s)
    latest(frame, { ...right, y: right.y + right.rows - latestRows, rows: latestRows }, s)
    // what badges are, over the charts while the pointer is on the strip
    const strip = { ...rect, y: rect.y + TILE_ROWS + 1, rows: badgeRows }
    if (badgeRows && hovered(frame, strip)) badgesHow(frame, strip, s.init.badges_how)
    return
  }
  // A narrow window: the same pieces one under another, scrolling.
  const heights = [TILE_ROWS, badgeRows, 18, 14, 16, 11]
  const total = heights.reduce((a, b) => a + (b ? b + 1 : 0), 0)
  scroller(frame, "tab:overview", rect, total, (c) => {
    let y = c.y
    tiles(frame, { ...c, y, rows: TILE_ROWS }, s, cards.cards)
    y += TILE_ROWS + 1
    if (badgeRows) {
      badgeStrip(frame, { ...c, y, rows: badgeRows }, badges!.line)
      y += badgeRows + 1
    }
    trends(frame, { ...c, y, rows: 18 }, s, "views")
    y += 19
    trends(frame, { ...c, y, rows: 14 }, s, "small")
    y += 15
    top(frame, { ...c, y, rows: 16 }, s)
    y += 17
    latest(frame, { ...c, y, rows: 11 }, s)
    const strip = { ...c, y: c.y + TILE_ROWS + 1, rows: badgeRows }
    if (badgeRows && hovered(frame, strip)) badgesHow(frame, strip, s.init.badges_how)
  })
}

// ---------------------------------------------------------------- the tiles

/** The tiles side by side, a column apart. Every tile fits its numbers to the narrowest one, so they all show the big
 * numbers or none do. */
function tiles(frame: Frame, rect: Rect, s: DashState, all: CardView[]) {
  if (!all.length) return
  const tileW = Math.floor((rect.columns - (all.length - 1)) / all.length)
  const pad = tileW < 16 ? 1 : 2
  const room = tileW - 2 * pad
  const big = all.every((c) => c.values?.followers == null || bigText(c.values.followers, room) !== null)
  all.forEach((c, i) => {
    const x = rect.x + i * (tileW + 1)
    const w = i === all.length - 1 ? rect.x + rect.columns - x : tileW
    tile(frame, { x, y: rect.y, columns: w, rows: rect.rows }, s, c, pad, big)
  })
}

/** The followers in the big digits, as many as fit `room` columns: 17,512, then 17.5K; null when neither does. */
function bigText(n: number, room: number): string | null {
  return [fmtNum(n), sigNum(n)].find((t) => hasDigits(t) && digitsCells(t) <= room) ?? null
}

/** A tile: the platform's name and its followers' change today; followers in the big digits (counting up to them);
 * views and likes with their changes; the views per hour as a curve at its right. Too narrow for the big digits, it
 * shows the three lines of numbers instead, shortened to fit (cards.ts). Nothing on a tile is ever cut off. */
function tile(frame: Frame, rect: Rect, s: DashState, card: CardView, pad: number, bigOk: boolean) {
  const total = card.id === "total"
  const color = total ? BLUE : card.color
  const values = card.values
  const changes = card.changes ?? {}
  // the numbers count up, each taking a little longer than the one above it, so they settle in turn
  const count = (k: string, longer: number) => {
    const v = values?.[k]
    return v == null ? null : v * progress(frame, `card:${card.id}:${k}`, "in", 900 + longer)
  }
  const shown = { followers: count("followers", 0), views: count("views", 60), likes: count("likes", 120) }
  const inner = rect.columns - 2 * pad
  const big = values && bigOk && shown.followers !== null ? bigText(values.followers ?? 0, inner) : null
  const bigNow = big && shown.followers !== null ? (big.includes("K") || big.includes("M") ? sigNum(shown.followers) : fmtNum(shown.followers)) : null
  const sub = values && big ? subLine(shown, changes, inner) : []
  const leftW = Math.max(big ? digitsCells(big) : 0, segsLen(sub))
  const gains = card.gains.map((g) => g ?? 0)
  const spark = gains.some(Boolean)
  const grow = progress(frame, `card:${card.id}:grow`, "in", 800)
  panel(
    frame,
    rect,
    {
      picked: s.picked === `card-${card.id}`,
      pad: [1, pad],
      pixels: (inner) => {
        if (bigNow) picture.digits(inner.x, (inner.y + 1) * 2 + 1, bigNow, WHITE, 0.3)
        // the views per hour, as a curve at the tile's right
        const left = inner.x + leftW + 3
        const width = rect.x + rect.columns - 1 - left
        if (!spark || width < 8 || !big) return
        const top = (inner.y + 1) * 2
        const height = (rect.y + rect.rows) * 2 - top
        let low = Infinity
        let high = -Infinity
        const sample = (x: number) => {
          const at = (x / Math.max(1, width - 1)) * (gains.length - 1)
          const a = Math.floor(at)
          const b = Math.min(gains.length - 1, a + 1)
          return gains[a]! + (gains[b]! - gains[a]!) * (at - a)
        }
        for (let x = 0; x < width; x++) {
          const v = sample(x)
          low = Math.min(low, v)
          high = Math.max(high, v)
        }
        const range = Math.max(1e-9, high - low)
        for (let x = 0; x < width; x++) picture.heights[x] = top + height - 2 - ((sample(x) - low) / range) * (height - 4) * grow
        picture.curve(left, top, width, height, rgbOf(color), 0.45, Math.min(8, width >> 2))
      },
    },
    (inner) => {
      const change = changes.followers ? `${changes.followers > 0 ? "▲" : "▼"} ${fmtDelta(changes.followers).slice(1)}` : ""
      const name = card.titles.find((t) => cellLen(t) + 2 + (change ? cellLen(change) + 2 : 0) <= inner.columns) ?? card.titles[card.titles.length - 1] ?? ""
      put(frame, inner.x, inner.y, name, { fg: DASH.muted as Hex }, inner)
      if (big && cellLen(name) + 11 + cellLen(change) < inner.columns) put(frame, inner.x + cellLen(name) + 1, inner.y, "followers", { fg: DASH.faint as Hex })
      if (change && cellLen(name) + 2 + cellLen(change) <= inner.columns)
        put(frame, inner.x + inner.columns - cellLen(change), inner.y, change, { fg: ((changes.followers ?? 0) > 0 ? DASH.good : DASH.bad) as Hex })
      if (!values) {
        wrapLines(lines(card.message), inner.columns)
          .slice(0, 5)
          .forEach((l, i) => segs(frame, inner.x, inner.y + 1 + i, l, { width: inner.columns }))
        return
      }
      if (big) segs(frame, inner.x, inner.y + 5, sub, { width: inner.columns })
      else cardLines(shown, changes, inner.columns).forEach((l, i) => segs(frame, inner.x, inner.y + 2 + i, l, { width: inner.columns }))
    },
  )
}

/** Views and likes under the big number, each with its change, shortened to fit `width`. */
function subLine(values: Record<string, number | null>, changes: Record<string, number | null | undefined>, width: number): Segs {
  const part = (k: "views" | "likes", short: boolean, change = true): Segs => {
    const n = changes[k]
    const out: Segs = [[short ? sigNum(values[k]) : fmtNum(values[k]), `bold ${DASH.text}`], [` ${k}`, DASH.faint]]
    if (n && change) out.push([` ${n > 0 ? "+" : "−"}${short ? shortNum(Math.abs(n)) : fmtNum(Math.abs(n))}`, n > 0 ? DASH.good : DASH.bad])
    return out
  }
  const options: Segs[] = [
    [...part("views", false), ["   ", ""], ...part("likes", false)],
    [...part("views", true), ["   ", ""], ...part("likes", true)],
    part("views", false),
    part("views", true),
    part("views", true, false),
  ]
  return options.find((o) => segsLen(o) <= width) ?? [[sigNum(values.views), `bold ${DASH.text}`]]
}

/** Today's badges: the day's best so far, in a strip under the tiles. */
function badgeStrip(frame: Frame, rect: Rect, line: Parts) {
  panel(frame, rect, {}, (inner) => {
    segs(frame, inner.x, inner.y, fit(line, inner.columns - 2), { width: inner.columns, focus: "badges" })
  })
}

// ---------------------------------------------------------------- the charts

/** The views chart, with the range at the right of its title and the platforms' key under it (click one to hide it),
 * and followers and likes side by side under it. */
function trends(frame: Frame, rect: Rect, s: DashState, only?: "views" | "small") {
  const t = s.bridge.view<TrendsView>("trends")
  const small = only === "small" ? rect : { ...rect, y: rect.y + rect.rows - 14, rows: 14 }
  if (only !== "small") {
    const views = only === "views" ? rect : { ...rect, rows: rect.rows - 15 }
    const ranges: Segs = (t?.ranges ?? [])
      .filter((seg) => seg[0].trim())
      .flatMap((seg, i): Segs => {
        const gap: Segs = i ? [["  ", ""]] : []
        return seg[2] ? [...gap, [` ${seg[0].trim()} `, DASH.muted, seg[2]]] : [...gap, [` ${seg[0].trim()} `, `bold #000000 on #ffffff`]]
      })
    const key = t?.legend ?? []
    const legend: Segs = key.length ? [...key, ["  ▼ video posted", DASH.warn]] : []
    metric(frame, views, s, "views", t?.metrics.views, t?.range, ranges, segsLen(legend) + 4 < views.columns ? legend : (t?.legend_short ?? []))
  }
  if (only !== "views") {
    const half = Math.floor((small.columns - 1) / 2)
    metric(frame, { ...small, columns: half }, s, "followers", t?.metrics.followers, t?.range)
    metric(frame, { ...small, x: small.x + half + 1, columns: small.columns - half - 1 }, s, "likes", t?.metrics.likes, t?.range)
  }
}

const pointedAt = windowMap<string, number | null>() // (each window its own)

/** One chart: its title (the numbers that matter, or the bucket under the pointer's), chips at its right, a key under
 * it, and the areas of what each platform gained per bucket, stacked. */
function metric(frame: Frame, rect: Rect, s: DashState, name: string, view: MetricView | undefined, range: string | undefined, right?: Segs, key?: Segs) {
  panel(frame, rect, {}, (inner) => {
    const v: Variant | null = view?.variants?.length ? pickVariant(view.variants, inner.columns - 8) : null
    const rightW = right ? segsLen(right) : 0
    const slot = pointedAt.get(name) ?? null
    const title: Parts = view?.variants ? metricTitle(name, view, v, slot) : [[[[name.toUpperCase(), "bold"]], 0]]
    const titleSegs = fit(title, inner.columns - rightW - 2).map((sg): [string, string?, ...[]] => [sg[0], sg[1] === "bold" ? "bold #ffffff" : sg[1]])
    segs(frame, inner.x, inner.y, titleSegs as Segs, { width: inner.columns - rightW - 2 })
    if (right) segs(frame, inner.x + inner.columns - rightW, inner.y, right, { focus: `${name}-ranges` })
    let y = inner.y + 1
    if (key?.length) {
      segs(frame, inner.x, y, key, { focus: `${name}-key`, width: inner.columns })
      y += 1
    }
    const chart = { x: inner.x, y: y + 1, columns: inner.columns, rows: inner.y + inner.rows - y - 1 }
    if (!v) {
      if (view?.empty) put(frame, chart.x, chart.y + 1, view.empty, { fg: DASH.faint as Hex }, chart)
      pointedAt.set(name, null)
      return
    }
    const grow = progress(frame, `chart:${name}`, range, 700)
    const got = areaChart(frame, chart, {
      series: v.series.map((x) => ({ key: x.key, color: x.color, values: x.values ?? [] })),
      n: v.n,
      xLabels: (pw) => clockLabels(v.slots, pw, v.step_h),
      marks: v.marks,
      grow,
      ground: PANEL,
      tip: (j) => {
        const rows: Segs[] = [[[v.slots[j]?.label ?? "", DASH.muted]]]
        for (const x of v.series) {
          const n = x.values?.[j]
          if (n == null) continue
          rows.push([["● ", x.color], [x.name.padEnd(10), DASH.muted], [fmtNum(n).padStart(8), "bold #ffffff"]])
        }
        return rows.length > 1 ? rows : null
      },
    })
    if (got !== slot) {
      pointedAt.set(name, got)
      frame.redraw()
    }
  })
}

// ---------------------------------------------------------------- the tables

/** Top performers: the videos doing best against your typical video, highlighted one opens its post. */
function top(frame: Frame, rect: Rect, s: DashState) {
  const t = s.bridge.view<TableView>("top")
  const keys = (t?.rows ?? []).map((r) => r.key)
  if (keys.length && !keys.includes(s.top)) s.top = keys[0] ?? null
  panel(frame, rect, {}, (inner) => {
    const title = fit(t?.title ?? [], inner.columns).map((sg) => (sg[1] === "bold" || !sg[1] ? ([sg[0], `bold #ffffff`, sg[2]] as Segs[number]) : sg))
    segs(frame, inner.x, inner.y, title as Segs, { width: inner.columns, base: DASH.faint, focus: "top-tools" })
    table(frame, "top-table", { ...inner, y: inner.y + 2, rows: inner.rows - 2 }, t, {
      selected: s.top,
      onSelect: (key) => s.set({ top: key }),
      onActivate: (key) => s.bridge.send("open_row", key),
      onSort: (col) => s.bridge.send("sort_top", col),
    })
  })
}

/** How the latest video is doing on each platform. */
function latest(frame: Frame, rect: Rect, s: DashState) {
  const l = s.bridge.view<{ heading: Segs; body: Segs }>("latest")
  panel(frame, rect, {}, (inner) => {
    const head = (l?.heading ?? []).map((sg) => (sg[1] === "bold" ? ([sg[0], "bold #ffffff", sg[2]] as Segs[number]) : sg))
    segs(frame, inner.x, inner.y, head, { width: inner.columns, base: DASH.faint, focus: "latest-tools" })
    clip.push(inner)
    drawLines(frame, inner.x, inner.y + 2, l?.body, { width: inner.columns })
    clip.pop()
  })
}
