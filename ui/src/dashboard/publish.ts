// The Publish tab: every finished video with its post already written. For the picked video, under its caption and
// hashtags: POST, where its post stands on each platform and Post…, which has the browser extension fill in each upload
// page for you to check and press Post on (posting.ts), and for YouTube a second way, through its own API
// (youtube_api.ts); then BY HAND, each platform's own button, which opens its upload page, copies exactly the text it
// needs and shows the file, so you drag it in and press Post. ReelForge spots the post by itself either way. Then the
// exact text each platform gets, and the uploads so far. Under the list, the best time to post on each platform.

import type { Frame, Rect } from "tui"
import { clip, fillRect, put } from "../kit/clip.ts"
import { button, buttonWidth, segs } from "../kit/control.ts"
import { textField } from "../kit/fields.ts"
import { optionList, table } from "../kit/lists.ts"
import { mascot, mascotSize } from "../kit/mascot.ts"
import { panel, reading, scroller, wrapText } from "../kit/panel.ts"
import { fit } from "../lib/fit.ts"
import { cellLen, type Parts, type Segs } from "../lib/styled.ts"
import { DASH, mix } from "../theme.ts"
import { bright, flow, gap, postBlock, stack, wrapSegs, type Block } from "./posting.ts"
import type { DashState } from "./state.ts"
import type { FilesView, PlatformInfo, PreviewView, TableView } from "./types.ts"

type Hex = `#${string}`

/** Columns the tab needs for the videos beside the form (a window 96 wide). Narrower, the videos go above it and the
 * whole tab scrolls as one page, so the form keeps the window's width. */
const SIDE_BY_SIDE = 94
/** Videos listed above the form in a narrow window before their list scrolls by itself. */
const STACKED_VIDEOS = 2
const NAME = 12 // the columns a platform's name takes in the preview
const CAPTION_MAX = 200 // characters the caption's box takes

export function publish(frame: Frame, rect: Rect, s: DashState) {
  // The preview of the form as it is, whenever the tab opens (another tab and back, or nothing picked yet). Not before
  // the Python side has said anything: its first words bring the picked video's caption and its preview, which an
  // empty form sent first would have replaced.
  const said = s.bridge.view("form") !== undefined || s.bridge.view("preview") !== undefined
  const tab = s.keep("publish", () => ({ drawnAt: -2 })) // the frame the tab was last drawn in, in this window
  if (frame.generation !== tab.drawnAt + 1 && said) s.bridge.send("form_changed", s.caption, s.tags)
  tab.drawnAt = frame.generation
  const best = bestPanel(frame, s)
  if (rect.columns < SIDE_BY_SIDE) {
    // A narrow window: the videos, the form and the best times one under another, scrolling as one page.
    const view = s.bridge.view<FilesView>("files")
    const count = view?.items.length ?? 0
    // no videos yet: as tall as what it says to do, the whole of the folder's path included
    const emptyRows = count ? 0 : (view?.empty ?? []).flatMap((l) => wrapSegs(l, rect.columns - 1 - 4)).length
    const filesRows = 4 + Math.max(Math.min(count, STACKED_VIDEOS) * 3, emptyRows, 3)
    const form = formBody(frame, s, rect.columns - 1 - 4)
    const formRows = form.rows + 2
    const total = 1 + filesRows + 1 + formRows + 1 + best.rows
    scroller(frame, "tab:publish", rect, total, (c) => {
      let y = c.y + 1
      files(frame, { x: c.x, y, columns: c.columns, rows: filesRows }, s)
      y += filesRows + 1
      panel(frame, { x: c.x, y, columns: c.columns, rows: formRows }, {}, (inner) => form.draw(inner.x, inner.y))
      y += formRows + 1
      best.draw(c.x, y, c.columns)
    })
    return
  }
  // A third of the width for the videos, with the best times under them; the form beside them scrolls by itself. The
  // list comes first for the keyboard, then the form in one piece (by rows, Tab went Caption, the list, Hashtags).
  const y = rect.y + 1
  const rows = rect.y + rect.rows - y
  const leftW = Math.max(44, Math.floor(rect.columns * 0.33))
  files(frame, { x: rect.x, y, columns: leftW, rows: rows - best.rows - 1 }, s)
  best.draw(rect.x, y + rows - best.rows, leftW)
  panel(frame, { x: rect.x + leftW + 1, y, columns: rect.columns - leftW - 1, rows }, { pad: [0, 2] }, (inner) => {
    // (a column kept free beside the scrollbar)
    const body = formBody(frame, s, inner.columns - 2)
    scroller(frame, "publish-form", inner, body.rows, (c) => body.draw(c.x, c.y))
  })
}

/** The videos: the list's heading with its chips, then each video, the picked one marked; Delete asks about removing
 * the highlighted one. */
function files(frame: Frame, rect: Rect, s: DashState) {
  const view = s.bridge.view<FilesView>("files")
  panel(frame, rect, {}, (inner) => {
    if (!view) {
      // (before the list has come: an empty list here would say "no videos yet")
      return reading(frame, inner, "your videos", s.waiting("files", frame))
    }
    segs(frame, inner.x, inner.y, bright(view.heading), { width: inner.columns, base: DASH.faint, focus: "files-tools" })
    const list = { x: inner.x - 1, y: inner.y + 2, columns: inner.columns + 1, rows: inner.rows - 2 }
    if (!view.items.length) {
      // (wrapped: the folder they go in is a long path)
      const said = (view.empty ?? []).flatMap((l) => wrapSegs(l, inner.columns))
      said.forEach((l, i) => segs(frame, inner.x, list.y + i, l, { width: inner.columns }))
      // the mascot asleep under the words, where there's room for him: nothing to post yet
      const size = mascotSize("sleep", "animation")
      const top = list.y + said.length + 1
      if (inner.y + inner.rows - top >= size.height && inner.columns >= size.width)
        mascot(frame, "files-asleep", inner.x + Math.floor((inner.columns - size.width) / 2), top, { animation: "sleep", fit: "animation" })
      return
    }
    optionList(frame, "file-list", list, view.items, {
      selected: view.selected,
      spaced: true,
      cursor: true,
      onSelect: (id) => {
        s.bridge.emit("files", { ...view, selected: id })
        s.bridge.send("pick_file", id)
      },
      onDelete: (id) => void s.openDialog("remove", s.bridge.call("remove_menu", id)),
    })
  })
}

/** The best time to post on each platform: its title, then a line for each. */
function bestPanel(frame: Frame, s: DashState): { rows: number; draw: (x: number, y: number, columns: number) => void } {
  const best = s.bridge.view<{ title: Parts; lines: Parts[] }>("best")
  const rows = 4 + (best?.lines.length ?? 0)
  return {
    rows,
    draw: (x, y, columns) =>
      panel(frame, { x, y, columns, rows }, {}, (inner) => {
        const title: Parts = (best?.title ?? []).map(([t, rank]) => [bright(t), rank])
        segs(frame, inner.x, inner.y, fit(title, inner.columns), { width: inner.columns, base: DASH.faint })
        best?.lines.forEach((l, i) => segs(frame, inner.x, inner.y + 2 + i, fit(l, inner.columns), { width: inner.columns }))
      }),
  }
}

/** The picked video's post: its caption and hashtags, POST, BY HAND, the preview and the uploads so far. Everything
 * that starts a post sits above the preview, so it shows in a window 30 rows tall. */
function formBody(frame: Frame, s: DashState, width: number): Block {
  const preview = s.bridge.view<PreviewView>("preview")
  const uploads = s.bridge.view<TableView>("uploads")
  const { init } = s
  const field = (id: string, value: string, placeholder: string, change: (v: string) => void): Block => ({
    rows: 1,
    draw: (x, y) => textField(frame, id, { x, y, columns: width, rows: 1 }, value, change, { placeholder }),
  })
  // (with nothing uploaded yet, the rows its words wrap to under the headings)
  const empty = uploads && !uploads.rows.length && uploads.empty ? wrapText(uploads.empty, width - 1) : []
  const shown = Math.min(uploads?.rows.length || Math.max(empty.length, 2), 11)
  return stack([
    gap(),
    label(frame, preview?.caption, "Caption", width),
    field("f-caption", s.caption, init.caption_placeholder, (v) => s.formTyped(v.slice(0, CAPTION_MAX), s.tags)),
    gap(),
    label(frame, preview?.tags, "Hashtags", width),
    field("f-tags", s.tags, init.tags_placeholder, (v) => s.formTyped(s.caption, v)),
    gap(),
    postBlock(frame, s, width),
    gap(),
    byHand(frame, s, width),
    gap(2),
    previewBlock(frame, preview?.rows ?? [], width),
    gap(),
    { rows: 1, draw: (x, y) => segs(frame, x, y, bright(uploads?.heading), { width }) },
    gap(),
    {
      rows: 1 + shown,
      draw: (x, y) => {
        table(frame, "uploads-table", { x, y, columns: width, rows: 1 + shown }, uploads && { ...uploads, empty: undefined }, { stretch: "note" })
        empty.forEach((l, i) => put(frame, x + 1, y + 1 + i, l, { fg: DASH.faint as Hex }))
      },
    },
    gap(),
  ])
}

/** A field's name and its count, then the hint after them where the form has room for all of it (it was cut off
 * mid-word where it hadn't). */
function label(frame: Frame, list: Segs | undefined, fallback: string, width: number): Block {
  const all = list ?? [[fallback, ""]]
  return { rows: 1, draw: (x, y) => segs(frame, x, y, fit([[all.slice(0, 2), 0], [all.slice(2), 1]], width), { width, base: DASH.muted }) }
}

/** BY HAND: posting without the extension, as it always worked. A row for each connected platform: its button opens
 * its upload page, copies its text and shows the file (a ✓ on it once the post is up there), and beside it the buttons
 * that copy each piece of its text again, going on under themselves where the row is too narrow for them. Open all
 * opens every page at once. */
function byHand(frame: Frame, s: DashState, width: number): Block {
  const posted = s.bridge.view<{ done: Record<string, boolean> }>("posted")
  const ps = s.bridge.view<{ platforms: PlatformInfo[] }>("platforms")?.platforms ?? s.init.platforms // only the connected platforms have buttons
  const bw = Math.max(0, ...ps.map((p) => cellLen(`${p.name} →`))) + 4 // the platforms' buttons, one under the other
  // the caption on its own, for when neither X (whose post it is) nor YouTube (its title) has a button
  const captionAlone = ps.length > 0 && !ps.some((p) => p.key === "x" || p.key === "youtube")
  const heading: Parts = [
    [[["BY HAND  ", "bold #ffffff"]], 0],
    [[["each button opens the upload page", DASH.faint]], 1],
    [[[", copies that platform's text and shows the file", DASH.faint]], 2],
  ]
  const openAll = ps.length > 1 ? `Open all ${ps.length} →` : ""
  const rightW = (openAll ? buttonWidth(openAll) + 1 : 0) + buttonWidth("Show file")
  const rows = ps.map((p) => {
    const copies = s.init.copies[p.key] ?? []
    return { p, copies, at: flow(copies.map(([, l]) => buttonWidth(l)), width - bw - 1) }
  })
  const copy = (id: string) => () => s.bridge.send("copy_field", id, s.caption, s.tags)
  return {
    rows: 1 + rows.reduce((n, r) => n + Math.max(1, r.at.rows), 0) + (captionAlone ? 1 : 0),
    draw: (x, y) => {
      segs(frame, x, y, fit(heading, width - rightW - 1), { width: width - rightW - 1 })
      let bx = x + width - rightW
      if (openAll) bx = button(frame, "open-all", bx, y, openAll, () => s.bridge.send("open_all", s.caption, s.tags)) + 1
      button(frame, "reveal", bx, y, "Show file", () => s.bridge.send("reveal_file"), { variant: "ghost" })
      let row = y + 1
      for (const { p, copies, at } of rows) {
        const label = `${p.name} ${posted?.done?.[p.key] ? "✓" : "→"}`
        button(frame, `open-${p.key}`, x, row, label, () => s.bridge.send("open_upload", p.key, s.caption, s.tags), { width: bw, accent: p.color })
        copies.forEach(([id, l], i) => {
          const [r, c] = at.at[i]!
          button(frame, id, x + bw + 1 + c, row + r, l, copy(id), { variant: "ghost" })
        })
        row += Math.max(1, at.rows)
      }
      if (captionAlone) button(frame, "copy-caption-alone", x, row, "Copy caption", copy("copy-caption-alone"), { variant: "ghost" })
    },
  }
}

/** Each platform's text as it will be posted, on a darker inset: its name, then its text wrapped beside it. */
function previewBlock(frame: Frame, rows: PreviewView["rows"], width: number): Block {
  const inset = mix(DASH.surface, DASH.bg, 0.5)
  const texts = rows.map((r) => wrapText(r.text, Math.max(1, width - 4 - NAME)))
  const height = 4 + texts.reduce((n, t) => n + t.length, 0)
  return {
    rows: height,
    draw: (x, y) => {
      const box = { x, y, columns: width, rows: height }
      fillRect(frame, box, { bg: inset as Hex })
      clip.push(box, inset)
      try {
        put(frame, x + 2, y + 1, "PREVIEW", { fg: "#ffffff", bold: true })
        let row = y + 3
        rows.forEach((r, i) => {
          put(frame, x + 2, row, r.name, { fg: r.color as Hex, bold: true })
          for (const line of texts[i]!) put(frame, x + 2 + NAME, row++, line, { fg: DASH.text as Hex })
        })
      } finally {
        clip.pop()
      }
    },
  }
}
