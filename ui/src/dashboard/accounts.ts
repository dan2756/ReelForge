// The Accounts tab: connect the platforms you post to (ReelForge shows only the connected ones everywhere else), and
// for each connected one where its stats come from, how fresh they are, its log-in / log-out / profile / refresh
// buttons, and its followers over the time ReelForge has been reading them, as a glowing curve. Above them, one line for
// the browser extension: it posts from your everyday browser, which is apart from these accounts.

import type { Frame, Rect } from "tui"
import { pointsChart } from "../kit/area.ts"
import { put } from "../kit/clip.ts"
import { button, buttonWidth, segs } from "../kit/control.ts"
import { textField } from "../kit/fields.ts"
import { progress } from "../kit/motion.ts"
import { panel, reading, scroller } from "../kit/panel.ts"
import { PANEL } from "../kit/pixels.ts"
import { wrapped } from "../kit/prose.ts"
import { clockLabels, MARK } from "../lib/chart.ts"
import { fit, whole } from "../lib/fit.ts"
import { fmtNum } from "../lib/format.ts"
import { lines, segsLen, truncate, type Parts, type Segs } from "../lib/styled.ts"
import { DASH } from "../theme.ts"
import type { DashState } from "./state.ts"
import type { AccountPanelView, AccountsView, ExtensionView } from "./types.ts"

type Hex = `#${string}`
type Chart = NonNullable<AccountPanelView["chart"]>

/** Rows a row of panels needs before it would squeeze what's in it: the name, the status, the buttons, the note and
 * some of the chart. A window too short for the rows to share its height at that scrolls instead. */
const ROW_ROWS = 20
/** Rows each row of panels gets in a window that scrolls. */
const SCROLL_ROWS = ROW_ROWS + 6
/** The box for an @handle: as wide as the panel lets it, between these. */
const HANDLE_MIN = 22
const HANDLE_MAX = 40

const since = new Map<string, number>()

export function accounts(frame: Frame, rect: Rect, s: DashState) {
  const view = s.bridge.view<AccountsView>("accounts")
  if (!view) {
    // (a clock that went back is another window's: it counts from now)
    if (!since.has("accounts") || frame.time < since.get("accounts")!) since.set("accounts", frame.time)
    return reading(frame, { x: rect.x + 1, y: rect.y + 1, columns: rect.columns - 2, rows: rect.rows - 1 }, "your accounts", since.get("accounts")!)
  }
  // The extension's line, in your own ReelForge once it's known how the extension is (the demo doesn't use it).
  const ext = s.init.demo ? undefined : s.bridge.view<ExtensionView>("extension")
  let y = rect.y + 1
  if (view.hint) {
    segs(frame, rect.x + 1, y, fit(view.hint, rect.columns - 2), { width: rect.columns - 2 })
    y += 2
  }
  if (ext) {
    extensionStrip(frame, { x: rect.x, y, columns: rect.columns, rows: 3 }, s, ext)
    y += 4
  }
  const rows = [view.panels.slice(0, 2), view.panels.slice(2, 4)].filter((r) => r.length)
  const grid = { x: rect.x, y, columns: rect.columns, rows: rect.y + rect.rows - y }
  const tight = (grid.rows - (rows.length - 1)) / Math.max(rows.length, 1) < ROW_ROWS
  const draw = (area: Rect, each: number) =>
    rows.forEach((row, i) => {
      const top = area.y + i * (each + 1)
      const height = i === rows.length - 1 && !tight ? area.y + area.rows - top : each
      const half = Math.floor((area.columns - 1) / 2)
      row.forEach((p, k) => {
        const x = area.x + k * (half + 1)
        const w = k === 1 ? area.columns - half - 1 : half
        account(frame, { x, y: top, columns: w, rows: height }, s, p)
      })
    })
  if (!tight) return draw(grid, Math.floor((grid.rows - (rows.length - 1)) / Math.max(rows.length, 1)))
  const total = rows.length * SCROLL_ROWS + rows.length - 1
  scroller(frame, "tab:accounts", grid, total, (c) => draw(c, SCROLL_ROWS))
}

/** The browser extension's one line: what it is doing, and its dialog (Set up…, or Browsers… once one is connected). */
function extensionStrip(frame: Frame, rect: Rect, s: DashState, ext: ExtensionView) {
  panel(frame, rect, {}, (inner) => {
    const label = ext.installs.length ? "Browsers…" : "Set up…"
    const bw = buttonWidth(label)
    const x = put(frame, inner.x, inner.y, "BROWSER EXTENSION", { fg: "#ffffff", bold: true }) + 2
    // each piece of its line opens the dialog too; the words after it go first where there's no room
    const parts: Parts = [...ext.line.map((seg, i): [Segs, number] => [[[seg[0], seg[1], ["extension"]]], i ? 1 : 0]), [[["   for Post… on the Publish tab: optional", DASH.faint]], 2]]
    const room = inner.x + inner.columns - bw - 2 - x
    if (room > 4) segs(frame, x, inner.y, fit(parts, room), { width: room })
    button(frame, "ext-open", inner.x + inner.columns - bw, inner.y, label, () => s.set({ dialog: { kind: "extension" } }))
  })
}

/** One platform's panel: its name, where its stats come from (Disconnect at the right), what it says about it, then
 * the box to connect it, or its buttons and its followers. */
function account(frame: Frame, rect: Rect, s: DashState, p: AccountPanelView) {
  panel(frame, rect, { picked: s.picked === `acct-${p.key}` }, (inner) => {
    put(frame, inner.x, inner.y, p.name, { fg: p.color as Hex, bold: true }, inner)
    status(frame, inner.x, inner.y + 2, inner.columns, p)
    let y = inner.y + 3
    for (const line of lines(p.body)) y = wrapped(frame, inner.x, y, inner.columns, line)
    const rest = { ...inner, y: y + 1, rows: inner.y + inner.rows - y - 1 }
    if (p.state === "off") connect(frame, rest, s, p)
    else connected(frame, rest, s, p)
  })
}

/** The first line: where the stats come from, and Disconnect at its right end, always. The words take their longest
 * form that fits beside it, and where neither does (a long @handle, a window 80 columns wide) the shorter is cut off
 * with "…": Disconnect is nowhere else. */
function status(frame: Frame, x: number, y: number, width: number, p: AccountPanelView) {
  const out = p.disconnect
  const room = width - (out ? segsLen(out) + 2 : 0) // what the words have, two columns clear of Disconnect
  const words = segsLen(p.status) <= room ? p.status : (p.status_short ?? p.status)
  let line = words
  if (segsLen(words) > room) {
    const cut = truncate(words, Math.max(room - 1, 0))
    line = [...cut.slice(0, -1), [(cut.at(-1)?.[0] ?? "").trimEnd() + "…", words.at(-1)?.[1]]]
  }
  segs(frame, x, y, line, { width: room })
  if (out) segs(frame, x + width - segsLen(out), y, out, { focus: `disconnect-${p.key}` })
}

interface Pressable {
  id: string
  label: string
  onPress: () => void
  variant?: "primary" | "default"
  disabled?: boolean
}

/** Buttons a column apart from (x, y), on under themselves where the next doesn't fit: a narrow panel never loses one.
 * Returns the row after them. */
function flow(frame: Frame, x: number, y: number, width: number, list: Pressable[]): number {
  let col = x
  let row = y
  for (const b of list) {
    const w = buttonWidth(b.label)
    if (col > x && col + w > x + width) {
      col = x
      row += 2
    }
    col = button(frame, b.id, col, row, b.label, b.onPress, { variant: b.variant, disabled: b.disabled }) + 1
  }
  return list.length ? row + 1 : y
}

/** Not connected: a box for the @handle (a link to the profile works too), Connect, and Sign up for someone without
 * the account yet. One row where the panel has room for them all; in a narrow panel (two side by side in a window 80
 * columns wide) the buttons go under the box, which keeps its width, so the handle being typed can be read. */
function connect(frame: Frame, rect: Rect, s: DashState, p: AccountPanelView) {
  const typed = s.handles[p.key] ?? ""
  const error = s.handleErrors[p.key]
  const buttons: Pressable[] = [{ id: `connect-${p.key}`, label: "Connect", variant: "primary", onPress: () => void s.connect(p.key, s.handles[p.key] ?? "") }]
  if (p.signup) buttons.push({ id: `signup-${p.key}`, label: "Sign up →", onPress: () => void s.openDialog("signup", s.bridge.call("signup_guide", p.key)) })
  const buttonsW = buttons.reduce((n, b) => n + buttonWidth(b.label) + 1, 0)
  const beside = rect.columns >= HANDLE_MIN + 2 + buttonsW
  const boxW = beside ? Math.min(HANDLE_MAX, rect.columns - 2 - buttonsW) : Math.min(HANDLE_MAX, rect.columns)
  textField(frame, `handle-${p.key}`, { x: rect.x, y: rect.y, columns: boxW, rows: 1 }, typed, (v) => s.set({ handles: { ...s.handles, [p.key]: v } }), {
    placeholder: "@yourname",
    label: `${p.name} @handle`,
    onSubmit: (v) => void s.connect(p.key, v),
  })
  let y = beside ? flow(frame, rect.x + boxW + 2, rect.y, rect.columns - boxW - 2, buttons) : flow(frame, rect.x, rect.y + 2, rect.columns, buttons)
  if (error) y = wrapped(frame, rect.x, y, rect.columns, [[error, DASH.bad]])
  wrapped(frame, rect.x, y + 1, rect.columns, p.note)
}

/** Connected (or waiting for its one log-in): its buttons, then its followers taking whatever room is left. The
 * buttons come right after the status lines, so a short window never pushes them out of sight. */
function connected(frame: Frame, rect: Rect, s: DashState, p: AccountPanelView) {
  const list: Pressable[] = []
  // the main button only while a log-in is what it waits for: on a platform that's reading, Log in again is one
  // choice among the others
  if (p.logs_in) list.push({ id: `login-${p.key}`, label: p.login_label ?? "Log in", variant: p.state === "on" ? "default" : "primary", onPress: () => s.bridge.send("login", p.key) })
  if (p.state === "on") {
    list.push({ id: `profile-${p.key}`, label: "Open profile →", disabled: p.profile_disabled, onPress: () => s.bridge.send("open_profile", p.key) })
    list.push({ id: `refresh-${p.key}`, label: "Refresh now", disabled: p.refresh_disabled, onPress: () => s.bridge.send("refresh_platform", p.key) })
  }
  if (p.show_log) list.push({ id: `log-${p.key}`, label: "Type in stats", onPress: () => void s.openDialog("log", s.bridge.call("log_stats", p.key)) })
  if (p.logs_out) list.push({ id: `logout-${p.key}`, label: "Log out", onPress: () => void s.openDialog("logout", s.bridge.call("logout_info", p.key)) })
  const was = p.old_handles ?? []
  if (was.length) {
    // stats read under another @handle before: keep them or forget them (the panel's amber line says they're there).
    // A long old handle is cut inside the label, with its …
    const first = was[0]!.length > 18 ? `${was[0]!.slice(0, 17)}…` : was[0]!
    list.push({
      id: `was-${p.key}`,
      label: `Stats from ${first}${was.length > 1 ? ` +${was.length - 1}` : ""}…`,
      onPress: () => void s.openDialog("handle_change", s.bridge.call("handle_change_info", p.key)),
    })
  }
  let y = flow(frame, rect.x, rect.y, rect.columns, list)
  y = wrapped(frame, rect.x, list.length ? y + 1 : y, rect.columns, p.note)
  if (p.chart) followers(frame, { ...rect, y: y + 1, rows: rect.y + rect.rows - y - 1 }, p.key, p.chart)
}

const hovered = new Map<string, number | null>()

/** The followers chart: its heading (or what the bucket under the pointer read), and the followers as a glowing curve
 * from the first reading on, on round numbers that hug them (so growth shows), estimates hatched. */
function followers(frame: Frame, rect: Rect, key: string, chart: Chart) {
  if (rect.rows < 2) return
  const slot = hovered.get(key) ?? null
  // (in whole parts: a number cut at the panel's edge reads as another number)
  segs(frame, rect.x, rect.y, bright(fit(title(chart, slot), rect.columns)), { width: rect.columns })
  const got = pointsChart(frame, { ...rect, y: rect.y + 2, rows: rect.rows - 2 }, {
    series: chart.series.map((x) => ({ key: x.key, color: x.color, xs: x.xs ?? [], ys: x.ys ?? [], style: x.style === "line" ? "line" : "area", est: x.est })),
    span: chart.n,
    xLabels: (pw) => clockLabels(chart.slots, pw, chart.step_h),
    grow: progress(frame, `acct:${key}:grow`, "in", 800),
    whole: true,
    ground: PANEL,
  })
  if (got !== slot) {
    hovered.set(key, got)
    frame.redraw()
  }
}

/** The heading's bold words in white, as every heading's. */
function bright(line: Segs): Segs {
  return line.map((sg) => (sg[1] === "bold" ? [sg[0], "bold #ffffff", sg[2]] : sg) as Segs[number])
}

/** The chart's heading, or the bucket under the pointer: when, how many followers then, and whether that's an
 * estimate (each piece with the space before it, so one left out leaves no space behind). */
function title(chart: Chart, slot: number | null): Parts {
  if (slot === null || slot < 0 || slot >= chart.n) return whole(chart.heading)
  const value = chart.values[slot]
  const guess = chart.guessed?.[slot] ?? false
  const known = value !== null && value !== undefined
  return whole([
    ["FOLLOWERS", "bold"],
    ["  " + (chart.slots[slot]?.label ?? ""), `bold ${MARK}`],
    known ? ["  " + (guess ? "≈" : "") + fmtNum(value), "bold"] : ["  no reading yet", DASH.muted],
    ...(guess && known ? ([["  estimated", DASH.muted]] as Segs) : []),
  ])
}
