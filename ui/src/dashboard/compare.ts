// The Compare tab: the platform scoreboard (which platform is working: views per video, like rate, followers gained,
// as pixel bars, and how a typical video grows on each), or one episode on every platform against each one's typical
// video. The episodes are listed newest first, oldest first or with the most views first (the choice beside their
// title). In a narrow window the episodes go above the rest (as the videos do on Publish), which then has the window's
// width.

import type { Frame, Rect } from "tui"
import { put } from "../kit/clip.ts"
import { segs } from "../kit/control.ts"
import { optionList, table, type Option } from "../kit/lists.ts"
import { progress } from "../kit/motion.ts"
import { heading as title, panel, reading, scroller, wrapText } from "../kit/panel.ts"
import { PANEL, picture, TRACK } from "../kit/pixels.ts"
import { fit, whole } from "../lib/fit.ts"
import { segsLen, type Segs } from "../lib/styled.ts"
import { DASH, rgbOf } from "../theme.ts"
import type { DashState } from "./state.ts"
import { hoursTitle } from "./titles.ts"
import type { CompareChart, CompareView } from "./types.ts"
import { clipped, emptyChart, heading, hoursChart } from "./videos.ts"

type Hex = `#${string}`

/** Columns the window needs for the episodes beside the rest: narrower, the 44 the list takes left the scoreboard's
 * headings cut off ("MEDIAN VIEWS PER VIDEO · AT 2"). */
export const SIDE_BY_SIDE = 96
/** The episodes' width beside the rest. */
const LIST_WIDTH = 44
/** Episodes listed above the rest in a narrow window before their list scrolls by itself. */
const STACKED_EPISODES = 4
/** Rows each row of platform charts takes. */
const CHART_ROWS = 13
/** Columns a scoreboard bar's name takes, and its number. */
const LABEL_W = 12
const VALUE_W = 12

interface EpisodesView {
  items: Option[]
  selected: string
  sort?: Segs
}

const since = new Map<string, number>()

export function compare(frame: Frame, rect: Rect, s: DashState) {
  const episodes = s.bridge.view<EpisodesView>("episodes")
  const view = s.bridge.view<CompareView>("compare")
  if (!episodes || !view) {
    if (!since.has("compare")) since.set("compare", frame.time)
    return reading(frame, { ...rect, x: rect.x + 1, y: rect.y + 1 }, "your episodes", since.get("compare")!)
  }
  const grow = progress(frame, "compare:grow", episodes.selected, 700)
  if (frame.rect.columns < SIDE_BY_SIDE) {
    const listRows = Math.min(STACKED_EPISODES, episodes.items.reduce((n, it) => n + it.lines.length, 0)) + 4
    scroller(frame, "tab:compare", rect, listRows + 1 + restRows(view, rect.columns - 1), (c) => {
      list(frame, { ...c, rows: listRows }, s, episodes)
      rest(frame, { ...c, y: c.y + listRows + 1, rows: c.rows - listRows - 1 }, s, view, episodes.selected, grow)
    })
    return
  }
  list(frame, { ...rect, columns: LIST_WIDTH }, s, episodes)
  const right = { ...rect, x: rect.x + LIST_WIDTH + 1, columns: rect.columns - LIST_WIDTH - 1 }
  const total = restRows(view, right.columns)
  scroller(frame, "tab:compare", right, total, (c) => rest(frame, c, s, view, episodes.selected, grow))
}

/** The episodes, with how they're listed at the right of their title: the chosen order filled, the others words. */
function list(frame: Frame, rect: Rect, s: DashState, episodes: EpisodesView) {
  const sort: Segs = (episodes.sort ?? []).map((seg) =>
    !seg[0].trim() ? seg : seg[2] ? [seg[0], DASH.muted, seg[2]] : [seg[0], "bold #000000 on #ffffff"],
  )
  panel(frame, rect, { pad: [1, 1] }, (inner) => {
    title(frame, inner.x + 2, inner.y, "EPISODES")
    const w = segsLen(sort)
    if (w) segs(frame, inner.x + inner.columns - w, inner.y, sort, { focus: "episode-sort" })
    optionList(frame, "episode-list", { ...inner, y: inner.y + 2, rows: inner.rows - 2 }, episodes.items, {
      selected: episodes.selected,
      cursor: true,
      onSelect: (id) => {
        s.bridge.emit("episodes", { ...episodes, selected: id })
        s.bridge.send("pick_episode", id)
      },
    })
  })
}

/** Rows the scoreboard takes: its padding, its heading and a gap, then each section's title, its bars and a gap (or
 * why there's nothing to show). */
function boardRows(view: CompareView, width: number): number {
  const body = view.empty
    ? wrapText(view.empty, width - 4).length
    : Math.max(1, view.bars.reduce((n, [, items]) => n + items.length + 2, 0) - 1)
  return 2 + 2 + body
}

function chartRows(view: CompareView): number[] {
  const charts = view.charts ?? []
  return [charts.slice(0, 2), charts.slice(2, 4)].filter((r) => r.length).map(() => CHART_ROWS)
}

function tableRows(view: CompareView): number {
  return 2 + 1 + Math.min(Math.max(view.table?.rows.length ?? 1, 1), 6)
}

/** Rows the scoreboard, the platform charts and the table take, a row apart. */
function restRows(view: CompareView, width: number): number {
  return boardRows(view, width) + chartRows(view).reduce((n, r) => n + r + 1, 0) + 1 + tableRows(view)
}

/** The scoreboard (or why it's empty), a chart for each platform two to a row, and the table. */
function rest(frame: Frame, rect: Rect, s: DashState, view: CompareView, selected: string, grow: number) {
  let y = rect.y
  const board = boardRows(view, rect.columns)
  scoreboard(frame, { ...rect, y, rows: board }, view, grow)
  y += board + 1
  const charts = view.charts ?? []
  for (const row of [charts.slice(0, 2), charts.slice(2, 4)].filter((r) => r.length)) {
    const w = Math.floor((rect.columns - (row.length - 1)) / row.length)
    row.forEach((c, i) => {
      const x = rect.x + i * (w + 1)
      platformChart(frame, { x, y, columns: i === row.length - 1 ? rect.x + rect.columns - x : w, rows: CHART_ROWS }, c, selected)
    })
    y += CHART_ROWS + 1
  }
  const keys = (view.table?.rows ?? []).map((r) => r.key).filter((k): k is string => k !== null)
  if (keys.length && !keys.includes(s.compareRow ?? "")) s.compareRow = keys[0] ?? null
  panel(frame, { ...rect, y, rows: tableRows(view) }, {}, (inner) => {
    table(frame, "compare-table", { ...inner, x: inner.x - 1, columns: inner.columns + 1 }, view.table, {
      selected: s.compareRow,
      onSelect: (key) => s.set({ compareRow: key }),
      onActivate: (key) => s.bridge.send("open_row", key),
    })
  })
}

/** Sections of bars, one row a platform, each scaled to its section's largest number: thin pixel bars growing in
 * from the left, the platform's name before and the number after. */
function scoreboard(frame: Frame, rect: Rect, view: CompareView, grow: number) {
  const barW = (inner: Rect) => Math.max(inner.columns - LABEL_W - VALUE_W, 4)
  panel(
    frame,
    rect,
    {
      pixels: (inner) => {
        if (view.empty) return
        let y = inner.y + 2
        for (const [, items] of view.bars) {
          y++
          const most = Math.max(0, ...items.map((r) => r[1])) || 1
          for (const [, value, color] of items) {
            picture.bar(inner.x + LABEL_W, y * 2 + 1, barW(inner), (Math.max(value, 0) / most) * grow, rgbOf(color), TRACK, PANEL)
            y++
          }
          y++
        }
      },
    },
    (inner) => {
      segs(frame, inner.x, inner.y, heading(view.heading ?? []), { base: DASH.faint, width: inner.columns })
      let y = inner.y + 2
      if (view.empty) {
        for (const line of wrapText(view.empty, inner.columns)) put(frame, inner.x, y++, line, { fg: DASH.muted as Hex })
        return
      }
      for (const [name, items] of view.bars) {
        put(frame, inner.x, y++, name, { fg: DASH.faint as Hex }, inner)
        for (const [label, , color, shown] of items) {
          put(frame, inner.x, y, label.slice(0, LABEL_W - 1), { fg: color as Hex })
          put(frame, inner.x + LABEL_W + barW(inner) + 2, y, shown, { fg: "#ffffff", bold: true }, inner)
          y++
        }
        y++
      }
    },
  )
}

const hover = new Map<string, number | null>()

/** A platform's typical video (or the episode there) against the hours since it went up. Its heading loses whole
 * pieces from its end where it doesn't fit; under the pointer it reads that hour's views. */
function platformChart(frame: Frame, rect: Rect, chart: CompareChart, selected: string) {
  const id = `compare:${chart.key}`
  const series = chart.series
  const slot = hover.get(id) ?? null
  panel(frame, rect, {}, (inner) => {
    const line = slot === null || !series ? fit(whole(chart.heading ?? []), inner.columns) : clipped(hoursTitle([], series, slot, false), inner.columns)
    segs(frame, inner.x, inner.y, line, { base: DASH.muted, width: inner.columns })
    const area = { x: inner.x, y: inner.y + 2, columns: inner.columns, rows: inner.rows - 2 }
    if (!series || chart.empty) {
      hover.set(id, null)
      return emptyChart(frame, area, chart.empty)
    }
    const got = hoursChart(frame, area, series, chart.span ?? 1, progress(frame, `chart:${id}`, selected, 750))
    if (got !== slot) {
      hover.set(id, got)
      frame.redraw()
    }
  })
}

