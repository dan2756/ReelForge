// The Updates tab: your version, what's new in the next one, and Update and restart: one click downloads it, puts it
// in place (your channel, videos and stats stay as they are) and opens ReelForge again. Beside it, when the window has
// room, the mascot: he winks when a new version is out, hammers while it installs and hops once it's in.

import type { Frame, Rect } from "tui"
import { button, segs } from "../kit/control.ts"
import { markdownLines } from "../kit/markdown.ts"
import { MASCOT, mascot, redrawIn, type MascotOptions } from "../kit/mascot.ts"
import { heading, panel, reading, scroller } from "../kit/panel.ts"
import { picture } from "../kit/pixels.ts"
import { wrapped, wrappedRows } from "../kit/prose.ts"
import type { Segs } from "../lib/styled.ts"
import { DASH, along, mix, rgbOf } from "../theme.ts"
import type { DashState } from "./state.ts"
import type { UpdateStep, UpdateView } from "./types.ts"

/** The panels keep this many columns beside the mascot, or he isn't shown. */
const BESIDE = 70
/** The progress bar's width, at most. */
const BAR = 60

const since = new Map<string, number>()

export function updates(frame: Frame, rect: Rect, s: DashState) {
  const u = s.bridge.view<UpdateView>("update")
  if (!u) {
    // (a clock that went back is another window's: it counts from now)
    if (!since.has("update") || frame.time < since.get("update")!) since.set("update", frame.time)
    return reading(frame, { x: rect.x + 1, y: rect.y + 1, columns: rect.columns - 2, rows: rect.rows - 1 }, "which version you have", since.get("update")!, "open another tab and come back")
  }
  const step = s.bridge.view<UpdateStep>("update_step")
  // the mascot beside the panels when they keep 70 columns and he has his rows
  const beside = rect.columns - MASCOT.width - 2 >= BESIDE && rect.rows >= MASCOT.height
  const left = { ...rect, y: rect.y + 1, rows: rect.rows - 1, columns: beside ? rect.columns - MASCOT.width - 2 : rect.columns }
  const top = statusPanel(frame, left, s, u, step)
  notes(frame, { ...left, y: top + 1, rows: left.y + left.rows - top - 1 }, u)
  if (beside) mascot(frame, "updates-mascot", rect.x + rect.columns - MASCOT.width, rect.y + rect.rows - MASCOT.height, pose(u, step))
}

/** Your version and what's out, the buttons, how far an update has got, and what an update changes. Returns the row
 * after it. */
function statusPanel(frame: Frame, rect: Rect, s: DashState, u: UpdateView, step: UpdateStep | undefined): number {
  const progress = u.updating ? step?.progress : null
  const status = step?.status && !u.updating ? step.status : u.status
  // what an update changes, with the buttons that do it
  const how: Segs = (u.how ?? []).map(([t, st, a]) => (a ? [t, st, a] : [t, st || DASH.muted]))
  const room = rect.columns - 4
  const rows =
    wrappedRows(status, room) +
    2 +
    (progress ? 2 : 0) +
    (step?.step ? 1 + wrappedRows(step.step, room) : 0) +
    (how.length ? 1 + wrappedRows(how, room) : 0)
  const box = { ...rect, rows: Math.min(rect.rows, rows + 2) }
  panel(frame, box, {}, (inner) => {
    let y = wrapped(frame, inner.x, inner.y, inner.columns, status) + 1
    let x = inner.x
    if (u.apply.show) x = button(frame, "update-apply", x, y, u.apply.label, () => s.bridge.send("start_update"), { variant: "primary", disabled: u.apply.disabled }) + 1
    x = button(frame, "update-check", x, y, "Check now", () => s.bridge.send("check_updates"), { disabled: u.check_disabled ?? true }) + 1
    button(frame, "update-page", x, y, "Release page →", () => s.bridge.send("release_page"))
    y += 1
    if (progress) {
      bar(frame, inner.x, y + 1, Math.min(BAR, inner.columns), progress.done, progress.total)
      y += 2
    }
    if (step?.step) y = wrapped(frame, inner.x, y + 1, inner.columns, step.step)
    if (how.length) wrapped(frame, inner.x, y + 1, inner.columns, how)
  })
  return box.y + box.rows
}

/** How far the download has got: the forge's gradient along a track, or while its size isn't known, a band of it
 * sliding along. */
function bar(frame: Frame, x: number, y: number, width: number, done: number, total: number | null) {
  const track = rgbOf(DASH.raised)
  const ink = (i: number) => rgbOf(along(DASH.accent, i / Math.max(width - 1, 1)))
  const top = y * 2
  if (total) {
    const filled = Math.min(Math.max(done / total, 0), 1) * width
    for (let i = 0; i < width; i++) {
      const share = Math.min(Math.max(filled - i, 0), 1)
      const c = share >= 1 ? ink(i) : share > 0 ? rgbOf(mix(DASH.raised, along(DASH.accent, i / Math.max(width - 1, 1)), share)) : track
      picture.block(x + i, top + 1, x + i + 1, top + 2, c)
    }
  } else {
    const band = Math.max(Math.floor(width / 4), 3)
    const tick = Math.floor(frame.time / 80)
    const start = (tick % (width + band)) - band
    for (let i = 0; i < width; i++) picture.block(x + i, top + 1, x + i + 1, top + 2, i >= start && i < start + band ? ink(i) : track)
    redrawIn(frame, 80)
  }
  picture.flush(frame, { x, y, columns: width, rows: 1 })
}

/** WHAT'S NEW: the release notes, scrolling when they're longer than their panel. */
function notes(frame: Frame, rect: Rect, u: UpdateView) {
  if (rect.rows < 3) return
  panel(frame, rect, {}, (inner) => {
    heading(frame, inner.x, inner.y, "WHAT'S NEW")
    const view = { ...inner, y: inner.y + 2, rows: inner.rows - 2 }
    const all = markdownLines(notesBody(u.notes ?? ""), view.columns - 1, { spaced: true, heading: "#ffffff" })
    scroller(frame, "tab:updates:notes", view, all.length, (c) => all.forEach((line, i) => segs(frame, c.x, c.y + i, line, { width: c.columns })))
  })
}

/** The release notes under the panel's WHAT'S NEW: their own first heading left out when it says the same. */
export function notesBody(notes: string): string {
  const [first, ...rest] = notes.replace(/^\s+/, "").split("\n")
  const title = /^#+\s*(.*)$/.exec(first ?? "")?.[1]
  return title && title.trim().replace(/[’']/g, "'").toLowerCase() === "what's new" ? rest.join("\n").replace(/^\s+/, "") : notes
}

/** The mascot for where the update is: each change starts him afresh, so what he does once plays again next time. */
function pose(u: UpdateView, step: UpdateStep | undefined): MascotOptions {
  if (u.updating) return step?.done ? { once: "success", animation: "idle" } : { animation: "forge" }
  if (step?.failed) return { once: "error", animation: "idle" }
  return u.newer ? { once: "wink", animation: "idle" } : { animation: "idle" }
}
