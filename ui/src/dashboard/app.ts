// ReelForge's window: the header (ReelForge / the profile, the tabs in the order picked on the Settings tab with the
// open one lit, then at the right Publish, when the stats were read, Help, Quit and the inbox), the open tab, the
// status bar at the foot (the DEMO or TEST badge, a platform whose last read failed, the keys), the notifications
// drawer at the right, dialogs, and pop-ups. Keys: 1-7 open the tabs in the order they're shown, u Publish, r / R
// refresh, n the notifications, p the profiles, ? the help, Esc closes the drawer, Tab moves between buttons and
// fields, Ctrl+Q quits.

import { matchesShortcut, truncate, type Frame, type Key, type Rect } from "tui"
import type { Bridge } from "../bridge.ts"
import { clip, fillRect, put } from "../kit/clip.ts"
import { button, buttonWidth, control, focusId, isPress, placed, segs, setRunner } from "../kit/control.ts"
import { cancelRedraw, motionFrame, progress } from "../kit/motion.ts"
import { drawToasts, pages, resetScrolls, setQuitKey, toasts } from "../kit/panel.ts"
import { picture } from "../kit/pixels.ts"
import { fit } from "../lib/fit.ts"
import { cellLen, segsLen, type Parts, type Segs } from "../lib/styled.ts"
import { DASH } from "../theme.ts"
import { accounts } from "./accounts.ts"
import { compare } from "./compare.ts"
import { dialogs } from "./dialogs.ts"
import { drawer, drawerBeside, DRAWER_WIDTH } from "./drawer.ts"
import { overview } from "./overview.ts"
import { publish } from "./publish.ts"
import { settings } from "./settings.ts"
import { DashState, PUBLISH_KEY, TAB_NAMES, tabOrder, type Nav, type Tab } from "./state.ts"
import { stats } from "./stats.ts"
import type { Init, NotesView, ProfileView, UpdateView } from "./types.ts"
import { updates } from "./updates.ts"
import { videos } from "./videos.ts"

type Hex = `#${string}`

/** What draws each tab: in the rect it gets, from the window's state. */
const DRAW: Record<Tab, (frame: Frame, rect: Rect, s: DashState) => void> = {
  overview,
  videos,
  compare,
  publish,
  accounts,
  updates,
  settings,
  totals: stats,
}

/** One profile's window: its state, what it draws, and the keys it takes. */
export class DashboardWindow {
  readonly state: DashState
  private offs: (() => void)[] = []
  /** The open tab's place along the top, and the way the last switch went (for the tab's slide). */
  private lastTab = -1
  private slide = 1

  constructor(
    readonly bridge: Bridge,
    init: Init,
    quit: (code?: number, result?: object) => void,
    nav: Nav | undefined,
    redraw: () => void,
  ) {
    const state = (this.state = new DashState(bridge, init, quit, nav))
    toasts.bind(redraw)
    resetScrolls()
    this.offs = [
      state.subscribe(redraw),
      bridge.subscribe(redraw),
      bridge.on("toast", (t) => toasts.add(t)),
      bridge.on("tab", (d) => state.set({ tab: d.tab })),
      bridge.on("pick", (d) => state.pick(d.id)),
      bridge.on("focus", (d) => {
        if (state.frame) state.frame.focused = focusId(d.id)
        redraw()
      }),
      bridge.on("exit", (d) => quit(d.code ?? 0, d.result ?? undefined)), // result: {restart: true} from Restart
      // A picked video's caption and hashtags, for the Publish form (whichever tab is open when it's picked).
      bridge.on("form", (d) => state.formArrived(d.file ?? "", d.caption ?? "", d.tags ?? "")),
      // Another ReelForge window moved a tab (the Settings tab's Tab order): this one follows.
      bridge.on("order", (d) => state.set({ order: tabOrder(d.order) })),
      // The copy buttons' fallback when the system clipboard can't be reached: the terminal's own (OSC 52).
      bridge.on("clipboard", (d) => state.frame?.copy(String(d.text ?? ""))),
    ]
    // Every handler is there: the Python side starts sending. Its first words include the picked video's caption and
    // the pop-ups it has waiting, which nothing keeps for later.
    bridge.send("ready")
    if (state.drawer) bridge.send("drawer_opened")
  }

  close() {
    for (const off of this.offs) off()
    this.offs = []
    this.state.close()
    if (this.state.frame) cancelRedraw(this.state.frame)
  }

  view = (frame: Frame) => {
    const s = this.state
    s.frame = frame
    setRunner(s.run)
    setQuitKey(() => s.quit(0))
    const { columns, rows } = frame.rect
    fillRect(frame, frame.rect, { bg: DASH.bg as Hex })
    header(frame, s)
    const aside = s.drawer && drawerBeside(columns) ? DRAWER_WIDTH + 1 : 0
    const body = { x: 1, y: 2, columns: Math.max(1, columns - 2 - aside), rows: Math.max(1, rows - 3) }
    // the tab you open slides in a few columns from the side you moved towards (Publish, from the right, where its
    // button is)
    const at = s.order.indexOf(s.tab)
    const here = at < 0 ? s.order.length : at
    if (here !== this.lastTab) {
      this.slide = here >= this.lastTab ? 1 : -1
      this.lastTab = here
    }
    const shift = Math.round((1 - progress(frame, "tab-slide", s.tab, 220)) * 3) * this.slide
    clip.push(body)
    try {
      DRAW[s.tab](frame, { ...body, x: body.x + shift }, s)
    } finally {
      clip.pop()
    }
    statusBar(frame, s, { x: 0, y: rows - 1, columns, rows: 1 })
    drawer(frame, s)
    dialogs(frame, s)
    drawToasts(frame, 2)
  }

  keys = (key: Key, frame: Frame): boolean => {
    const s = this.state
    if (key.name === "mouse") return key.mouse?.action === "move" // the pointer moved: what's under it lights
    if (matchesShortcut(key, "ctrl+q") || matchesShortcut(key, "ctrl+c")) {
      s.quit(0)
      return true
    }
    if (key.name === "escape") {
      // Esc leaves a text field first (its letters are the window's keys again), then closes the drawer
      if (frame.focused.endsWith("/field")) {
        frame.focused = "nowhere/face"
        return true
      }
      if (s.drawer) {
        s.toggleDrawer(false)
        return true
      }
      return false
    }
    if (key.name === "pageup" || key.name === "pagedown") {
      for (const page of [...pages.values()].reverse()) if (page(key)) return true
      return false
    }
    if (s.dialog || key.ctrl || key.alt || key.name !== "char" || !key.alone) return false
    const c = key.text
    const tab = /^[1-9]$/.test(c) ? s.order[Number(c) - 1] : c === PUBLISH_KEY ? "publish" : null
    if (tab) {
      s.setTab(tab)
      return true
    }
    if (c === "r" || c === "R") {
      s.bridge.send("refresh", c === "R")
      return true
    }
    if (c === "n") {
      s.toggleDrawer() // the inbox, for the keyboard
      return true
    }
    if (c === "p") {
      s.openProfiles()
      return true
    }
    if (c === "?") {
      s.set({ dialog: { kind: "help" } })
      return true
    }
    return false
  }
}

/** Starts every frame: an empty picture and clip the size of the screen, the motion's clock, the controls' places. */
export function beginFrame(frame: Frame) {
  clip.reset(frame.rect, DASH.bg)
  picture.begin(frame.rect.columns, frame.rect.rows, 0)
  motionFrame()
  placed.clear()
}

// ---------------------------------------------------------------- the header

/** How the header fits the window: the wordmark, the actions as words or signs, the tabs' gap. */
interface HeaderFit {
  mark: boolean
  words: boolean
  /** When the stats were read, beside Refresh (it goes only in the narrowest windows). */
  when: boolean
  gap: number
  nameRoom: number
}

/** Refresh, Help and Quit, as words or signs. */
function actionLabels(words: boolean): [string, string, string] {
  return words ? ["↻ Refresh", "? Help", "Quit"] : ["↻", "?", "×"]
}

/** The header's layout for a window `width` wide: the wordmark goes, then the words become signs, then the tabs come
 * closer together, then when the stats were read goes. Narrower still, the profile's name keeps up to 12 columns and
 * the tabs slide so the open one shows (tabWindow). */
export function headerFit(width: number, name: string, tabsW: (gap: number) => number, right: (words: boolean, when: boolean) => number): HeaderFit {
  const markW = cellLen("ReelForge / ")
  const want = Math.min(cellLen(name), 16)
  for (const [mark, words, gap, when] of [
    [true, true, 3, true],
    [true, false, 2, true],
    [false, false, 2, true],
    [false, false, 1, true],
    [false, false, 0, true],
    [false, false, 0, false],
  ] as const) {
    const room = width - 2 - (mark ? markW : 0) - 5 - tabsW(gap) - 2 - right(words, when) - 1
    if (room >= want) return { mark, words, when, gap, nameRoom: room }
  }
  return { mark: false, words: false, when: true, gap: 1, nameRoom: Math.min(want, 12) } // (the tabs slide: it keeps its few columns)
}

function header(frame: Frame, s: DashState) {
  const width = frame.rect.columns
  const update = s.bridge.view<UpdateView>("update")
  const profile = s.bridge.view<ProfileView>("profile") ?? s.init.profile
  const notes = s.bridge.view<NotesView>("notes")
  const refreshed = s.bridge.view<{ ago: string; reading: string }>("refreshed")
  const unread = notes?.unread ?? 0
  const labels = s.order.map((t) => TAB_NAMES[t])
  const dot = (t: Tab) => (t === "updates" && update?.newer ? 2 : 0)
  const tabsW = (gap: number) => s.order.reduce((n, t, i) => n + cellLen(labels[i]!) + 2 + dot(t), 0) + gap * (labels.length - 1)
  // when the stats were read (amber while a read is under way: which platforms, in a wide header)
  const whenFor = (words: boolean) =>
    !refreshed ? "" : refreshed.reading ? (words && cellLen(refreshed.reading) <= 28 ? refreshed.reading : "reading…") : /^0m ago$/.test(refreshed.ago) ? (words ? "just now" : "now") : refreshed.ago
  const inboxW = unread ? 7 + cellLen(String(Math.min(unread, 99))) : 6
  const right = (words: boolean, withWhen: boolean) => {
    const when = withWhen ? whenFor(words) : ""
    const [r, h, q] = actionLabels(words)
    return buttonWidth(words ? "↑ Publish" : "Publish") + 2 + cellLen(r) + (when ? cellLen(when) + 1 : 0) + 2 + cellLen(h) + 2 + cellLen(q) + 2 + inboxW
  }
  const f = headerFit(width, profile.name, tabsW, right)
  const y = 0
  let x = 2
  if (f.mark) {
    x = put(frame, x, y, "ReelForge", { fg: "#ffffff" as Hex, bold: true })
    x = put(frame, x, y, " / ", { fg: DASH.faint as Hex })
  }
  // the profile: its menu (p)
  const name = truncate(profile.name, Math.max(2, f.nameRoom), "…") // (by the columns it takes: a CJK letter is two)
  const pw = cellLen(name) + 2 + (profile.elsewhere > 0 ? 2 : 0)
  const openMenu = (key: Key) => (isPress(key) ? (s.openProfiles(), true) : false)
  control(frame, "profile-button", { x, y, columns: pw, rows: 1 }, { keys: openMenu, mouse: openMenu, label: "Profiles" }, (focused, hover) => {
    let c = put(frame, x, y, name, { fg: (focused || hover ? "#ffffff" : DASH.muted) as Hex, underline: focused })
    c = put(frame, c + 1, y, "▾", { fg: DASH.faint as Hex })
    if (profile.elsewhere > 0) put(frame, c + 1, y, "●", { fg: DASH.bad as Hex })
  })
  x += pw + 2
  // the tabs, the open one lit; narrow, they slide so the open one shows
  const rightW = right(f.words, f.when)
  const when = f.when ? whenFor(f.words) : ""
  const tabsRoom = width - x - rightW - 2
  const widths = s.order.map((t, i) => cellLen(labels[i]!) + 2 + dot(t))
  const open = s.order.indexOf(s.tab)
  const [first, last] = tabsW(f.gap) <= tabsRoom ? [0, s.order.length - 1] : tabWindow(widths, f.gap, open, tabsRoom)
  if (first > 0) {
    const back = (key: Key) => (isPress(key) ? (s.setTab(s.order[first - 1]!), true) : false)
    control(frame, "tabs-before", { x, y, columns: 2, rows: 1 }, { focusable: false, mouse: back }, () => put(frame, x, y, "‹", { fg: DASH.muted as Hex }))
    x += MORE
  }
  for (let i = first; i <= last; i++) {
    const t = s.order[i]!
    const w = widths[i]!
    const go = (key: Key) => (isPress(key) ? (s.setTab(t), true) : false)
    const at = x
    control(frame, `tab-${t}`, { x: at, y, columns: w, rows: 1 }, { focusable: false, mouse: go, label: TAB_NAMES[t] }, (_f, hover) => {
      const on = t === s.tab
      const bg = (on ? "#ffffff" : hover ? DASH.raised : DASH.bg) as Hex
      const c = put(frame, at, y, ` ${labels[i]} `, { fg: (on ? "#000000" : hover ? DASH.text : DASH.muted) as Hex, bg, bold: on })
      if (dot(t)) put(frame, c, y, " ●", { fg: DASH.bad as Hex })
    })
    x += w + f.gap
  }
  if (last < s.order.length - 1) {
    const fwd = (key: Key) => (isPress(key) ? (s.setTab(s.order[last + 1]!), true) : false)
    control(frame, "tabs-after", { x, y, columns: 2, rows: 1 }, { focusable: false, mouse: fwd }, () => put(frame, x, y, "›", { fg: DASH.muted as Hex }))
  }
  // at the right: Publish, Refresh with when the stats were read, Help, Quit, the inbox
  let rx = width - 1 - rightW
  const [r, h, q] = actionLabels(f.words)
  const publishOpen = s.tab === "publish"
  rx = button(frame, "publish-button", rx, y, f.words ? "↑ Publish" : "Publish", () => s.setTab("publish"), { variant: publishOpen ? "good" : "default", accent: DASH.good }) + 2
  rx = action(frame, "refresh-button", rx, y, r, () => s.bridge.send("refresh", false))
  if (when) rx = put(frame, rx + 1, y, when, { fg: (refreshed?.reading ? DASH.warn : DASH.faint) as Hex })
  rx = action(frame, "help-button", rx + 2, y, h, () => s.set({ dialog: { kind: "help" } }))
  rx = action(frame, "quit-button", rx + 2, y, q, () => s.quit(0))
  rx += 2
  // the inbox: how many notifications are unread; it opens and closes the drawer
  const toggle = (key: Key) => (isPress(key) ? (s.toggleDrawer(), true) : false)
  const ix = rx
  control(frame, "inbox", { x: ix, y, columns: inboxW, rows: 1 }, { keys: toggle, mouse: toggle, label: "Notifications" }, (focused, hover) => {
    const c = put(frame, ix, y, "Inbox", { fg: (s.drawer || focused || hover ? "#ffffff" : DASH.muted) as Hex, bold: s.drawer, underline: focused })
    if (unread) {
      put(frame, c + 1, y, "▐", { fg: DASH.bad as Hex })
      const n = put(frame, c + 2, y, String(Math.min(unread, 99)), { fg: "#ffffff" as Hex, bg: DASH.bad as Hex, bold: true })
      put(frame, n, y, "▌", { fg: DASH.bad as Hex })
    }
  })
}

/** A word in the header that does something (Refresh, Help, Quit); returns the column after it. */
function action(frame: Frame, id: string, x: number, y: number, label: string, onPress: () => void): number {
  const press = (key: Key) => (isPress(key) ? (onPress(), true) : false)
  control(frame, id, { x, y, columns: cellLen(label), rows: 1 }, { keys: press, mouse: press, label }, (focused, hover) => {
    put(frame, x, y, label, { fg: (focused || hover ? "#ffffff" : DASH.muted) as Hex, underline: focused })
  })
  return x + cellLen(label)
}

const MORE = 2 // columns ‹ or › takes at an end of the tabs, with its space

/** Which tabs show in `room` columns when they don't all fit (a narrow window): whole names only, the open one always
 * among them, as many as fit from the first one on, with ‹ or › at an end more are past. Returns the first and the
 * last one shown. */
export function tabWindow(widths: number[], gap: number, open: number, room: number): [number, number] {
  const n = widths.length
  const span = (a: number, b: number) => widths.slice(a, b + 1).reduce((sum, w) => sum + w, 0) + gap * (b - a)
  const fits = (a: number, b: number) => span(a, b) + (a > 0 ? MORE : 0) + (b < n - 1 ? MORE : 0) <= room
  let first = 0
  while (first < open && !fits(first, open)) first++
  let last = Math.max(open, first)
  while (last < n - 1 && fits(first, last + 1)) last++
  return [first, last]
}

// ---------------------------------------------------------------- the status bar

/** The keys at the foot of the window, each with how soon it goes when the window is too narrow for them all. */
const keysFor = (tabs: number): [string, string, number][] => [
  ["Tab", "move", 5],
  [`1-${tabs}`, "tabs", 1],
  [PUBLISH_KEY, "publish", 2],
  ["r", "refresh", 3],
  ["n", "inbox", 6],
  ["p", "profiles", 4],
  ["?", "help", 0],
]

/** The foot of the window: the Python side's header line (the DEMO or TEST badge, a nudge to connect an account
 * while none is, a platform whose last read failed: click it for Accounts), and at the right as many keys as fit. */
function statusBar(frame: Frame, s: DashState, rect: Rect) {
  const head = s.bridge.view<{ line: Segs; short?: Segs }>("header")
  const keys: Parts = keysFor(s.order.length).map(([k, what, rank]) => [[["  ", ""], [k, DASH.muted], [` ${what}`, DASH.faint]], rank])
  const full = head?.line ?? []
  const short = head?.short ?? full
  const room = rect.columns - 4
  const line = segsLen(full) <= room ? full : short
  const left = room - segsLen(line) - 1
  const hints = left >= Math.min(...keys.map(([k]) => segsLen(k))) ? fit(keys, left) : []
  segs(frame, rect.x + 2, rect.y, line, { width: room })
  segs(frame, rect.x + rect.columns - 2 - segsLen(hints), rect.y, hints)
}
