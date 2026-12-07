// The Videos tab: every video on every platform, scored against your typical video (Show, then Open post, Fix episode
// and Export CSV over the table: on a second row where one can't hold them); the highlighted one's badges, and its
// views since it went up against your typical video's, its own as a glowing area and the typical one's as a line.

import type { Frame, Rect } from "tui"
import { pointsChart } from "../kit/area.ts"
import { clip, fillRect, put } from "../kit/clip.ts"
import { focus, hovered, segs } from "../kit/control.ts"
import { table } from "../kit/lists.ts"
import { progress } from "../kit/motion.ts"
import { panel, reading, wrapText } from "../kit/panel.ts"
import { PANEL } from "../kit/pixels.ts"
import { ageLabels, type Series } from "../lib/chart.ts"
import { fit, fitRows } from "../lib/fit.ts"
import { fmtAge, fmtNum, interp } from "../lib/format.ts"
import { cellLen, segsLen, truncate, type Parts, type Segs } from "../lib/styled.ts"
import { DASH } from "../theme.ts"
import type { DashState } from "./state.ts"
import { hoursTitle } from "./titles.ts"
import type { DetailView, TableView } from "./types.ts"

type Hex = `#${string}`

/** What a chart says while there's nothing to draw yet. */
export const EMPTY = "Not enough history yet. ReelForge saves a snapshot on every refresh, so this fills in as it runs."
/** Rows the views-since-posting chart takes at least: its padding, its title, a gap, and the chart with its times. */
const DETAIL_ROWS = 9
/** Rows the table's panel takes at least besides its rows of chips: its padding, a gap, the headings and four rows. */
const TABLE_ROWS = 8

const since = new Map<string, number>()

export function videos(frame: Frame, rect: Rect, s: DashState) {
  const view = s.bridge.view<TableView>("videos")
  const badges = s.bridge.view<{ line: Parts }>("video_badges")
  // Only a view that has just arrived says which row to highlight. Coming back to the tab shows the one sent last
  // time again, and the highlight has moved since: taking its row a second time put the highlight back on the old
  // row, over the chart of the new one (and took the keyboard again).
  if (view && view !== s.videosApplied) {
    s.videosApplied = view
    if (view.select !== undefined && view.select !== s.video) s.video = view.select ?? null
    if (view.focus) focus(frame, "videos-table")
  }
  if (!view) {
    if (!since.has("videos")) since.set("videos", frame.time)
    return reading(frame, { ...rect, x: rect.x + 1, y: rect.y + 1 }, "your videos", since.get("videos")!)
  }
  // Show, then Open post, Fix episode and Export CSV: on a second row where one can't hold them
  const hint = fitRows(view.hint ?? [], rect.columns - 4)
  const least = TABLE_ROWS + hint.length
  const detailRows = Math.max(DETAIL_ROWS, Math.round(rect.rows * 0.4))
  // A window too short for the table, the line of badges and the chart (80 by 24) leaves the badges out: they'd take
  // the table's last rows. The line goes between the two, a row from each.
  const badgeRows = badges?.line?.length && rect.rows - detailRows - 3 >= least ? 2 : 0
  const tableRect = { ...rect, rows: Math.max(least, rect.rows - detailRows - 1 - badgeRows) }
  const below = tableRect.y + tableRect.rows + 1 + badgeRows
  const detailRect = { ...rect, y: below, rows: rect.y + rect.rows - below }
  panel(frame, tableRect, {}, (inner) => {
    hint.forEach((row, i) => segs(frame, inner.x, inner.y + i, row, { base: DASH.faint, width: inner.columns, focus: `videos-show-${i}` }))
    const top = inner.y + hint.length + 1
    table(frame, "videos-table", { ...inner, x: inner.x - 1, columns: inner.columns + 1, y: top, rows: inner.y + inner.rows - top }, view, {
      selected: s.video,
      cursor: true,
      zebra: true,
      onSelect: (key) => {
        s.set({ video: key })
        s.bridge.send("video_highlighted", key)
      },
      onActivate: (key) => s.bridge.send("open_row", key),
      onSort: (col) => s.bridge.send("sort_videos", col),
    })
  })
  const badgeAt = { x: rect.x + 1, y: tableRect.y + tableRect.rows + 1, columns: rect.columns - 2, rows: 1 }
  if (badgeRows) segs(frame, badgeAt.x, badgeAt.y, fit(badges!.line, badgeAt.columns), { width: badgeAt.columns })
  detail(frame, detailRect, s)
  if (badgeRows && hovered(frame, badgeAt)) badgesHow(frame, badgeAt, s.init.badges_how)
}

/** What badges are, under the line of them while the pointer is on it (over the chart under it). */
function badgesHow(frame: Frame, line: Rect, how: string) {
  const width = Math.min(70, line.columns - 2)
  const text = wrapText(how, width - 4)
  const box = { x: line.x + 1, y: line.y + 1, columns: width, rows: text.length + 2 }
  fillRect(frame, box, { bg: DASH.overlay as Hex })
  clip.on(DASH.overlay, () => {
    for (let r = 0; r < box.rows; r++) put(frame, box.x, box.y + r, "▌", { fg: DASH.warn as Hex })
    text.forEach((l, i) => put(frame, box.x + 2, box.y + 1 + i, l, { fg: DASH.muted as Hex }, box))
  })
}

const HEAD: Segs = [["VIEWS SINCE POSTING  ", "bold"]]

const hover = new Map<string, number | null>()

/** The highlighted video's views hour by hour since it went up, against your typical video's, the line drawing in
 * from the left whenever another video is picked. */
function detail(frame: Frame, rect: Rect, s: DashState) {
  const d = s.bridge.view<DetailView>("detail")
  const series = d?.series
  const slot = hover.get("detail") ?? null
  panel(frame, rect, {}, (inner) => {
    const title = slot === null || !series ? (d?.title ?? HEAD) : hoursTitle(HEAD, series, slot, true)
    segs(frame, inner.x, inner.y, heading(clipped(title, inner.columns)), { base: DASH.muted, width: inner.columns, focus: "detail-curves" })
    const chart = { x: inner.x, y: inner.y + 2, columns: inner.columns, rows: inner.rows - 2 }
    if (!series || d?.empty) {
      hover.set("detail", null)
      return emptyChart(frame, chart, d?.empty)
    }
    const span = d?.span ?? 1
    const got = hoursChart(frame, chart, series, span, progress(frame, "chart:detail", d?.key, 750))
    if (got !== slot) {
      hover.set("detail", got)
      frame.redraw()
    }
  })
}

/** A chart of views since posting: each series' running total, hour by hour, an area or a line as the Python side
 * says; the read-out lists each one's views at the end of the hour under the pointer. Returns that hour, or null. */
export function hoursChart(frame: Frame, rect: Rect, series: Series[], span: number, grow: number): number | null {
  return pointsChart(frame, rect, {
    series: series.map((x) => ({ key: x.key, color: x.color, xs: x.xs ?? [], ys: x.ys ?? [], style: x.style === "area" ? "area" : "line", est: x.est })),
    span,
    xLabels: (pw) => ageLabels(span, pw),
    zero: true,
    grow,
    ground: PANEL,
    tip: (slot) => {
      const at = slot + 1
      const names = Math.min(22, Math.max(...series.map((x) => cellLen(x.name))))
      const rows: Segs[] = [[[`at ${fmtAge(at)}`, DASH.muted]]]
      for (const x of series) {
        const xs = x.xs ?? []
        if (!xs.length || xs[0]! > at || at > xs[xs.length - 1]!) continue
        const name = cellLen(x.name) <= names ? x.name : x.name.slice(0, names - 1) + "…"
        rows.push([["● ", x.color], [name.padEnd(names), DASH.muted], [fmtNum(interp(xs, x.ys ?? [], at)).padStart(9), "bold #ffffff"]])
      }
      return rows.length > 1 ? rows : null
    },
  })
}

/** A chart's heading: what the Python side sends as "bold" in the window's bold white. */
export function heading(line: Segs): Segs {
  return line.map((sg) => (sg[1] === "bold" ? ([sg[0], "bold #ffffff", sg[2]] as Segs[number]) : sg))
}

/** What a chart says while there's nothing to draw yet, in the middle of where it would be. */
export function emptyChart(frame: Frame, rect: Rect, empty: string | null | undefined) {
  const text = wrapText(empty || EMPTY, Math.max(10, rect.columns - 4))
  const top = rect.y + Math.max(0, Math.floor((rect.rows - text.length) / 2))
  text.forEach((l, i) => put(frame, rect.x + Math.max(0, Math.floor((rect.columns - cellLen(l)) / 2)), top + i, l, { fg: DASH.muted as Hex }, rect))
}

/** A line cut to `width` columns the way a reader expects: an aside at its end (" · 122.2K views") goes whole first,
 * then the rest is cut after its last whole word, ending in "…". */
export function clipped(line: Segs, width: number): Segs {
  if (segsLen(line) <= width) return line
  const last = line.at(-1)
  if (last && last[0].startsWith(" · ") && line.length > 1) return clipped(line.slice(0, -1), width)
  const cutTo = truncate(line, Math.max(width - 1, 0))
  const end = cutTo.at(-1)
  if (!end) return []
  const space = end[0].lastIndexOf(" ")
  const text = (space > 0 && cellLen(end[0]) < cellLen(line[cutTo.length - 1]![0]) ? end[0].slice(0, space) : end[0]).trimEnd()
  return [...cutTo.slice(0, -1), ...(text ? [[text, end[1], end[2]] as Segs[number]] : []), ["…", end[1]]]
}
