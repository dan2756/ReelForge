// ReelForge's first run, under the logo, on the window's own black: the tools it needs (one list, one yes), the
// downloads with their progress, a health check, the channel's questions (onboard.ts), then what to do next (the
// prompt for your AI, with a button that copies it), with the mascot beside each screen when the window has room for
// him. The Python side is studio/setup_service.py.

import { matchesShortcut, type Frame, type Key, type Rect } from "tui"
import type { Bridge } from "../bridge.ts"
import { put } from "../kit/clip.ts"
import { control, focus, focusId, isPress } from "../kit/control.ts"
import type { MascotOptions } from "../kit/mascot.ts"
import { cancelRedraw, redrawIn } from "../kit/motion.ts"
import { drawToasts, modal, modalRoom, pages, panel, resetScrolls, scroller, setQuitKey, toasts, wrapText } from "../kit/panel.ts"
import { picture } from "../kit/pixels.ts"
import { cellLen, type Segs } from "../lib/styled.ts"
import type { Exit, Screen } from "../screen.ts"
import { DASH, EMBER, rgbOf } from "../theme.ts"
import { buttonPlaces, buttonRow, dialogFoot, drawLines, hanging, plain, setupFrame, SURFACE, wrapSegs, type Btn } from "./frame.ts"
import { Onboard } from "./onboard.ts"

type Hex = `#${string}`

export interface SetupInit {
  start: string
  kit: string
  test: boolean
  root: string
  big: [string, string | null, string | null][][]
  anvil: [string, string | null, string | null][][]
  quadrants: boolean
  steps: [string, string][]
  check: string
  cross: string
  fancy: boolean
  onboarded: boolean
  new?: boolean // making a new profile (one for each channel)
  embedded?: boolean // inside the ReelForge window: the last screen goes back to it
  profile?: string // the profile it's for (or, for a new one, opened from)
  several?: boolean
}

type Step = "tools" | "work" | "onboard" | "done"

/** The tools' screens show the full logo from this many rows (they size what they show by the same layout). */
const TOOLS_BIG_MIN = 30

/** What every screen of the first run draws itself with: the Python side, what it started with, how it ends. */
export interface SetupContext {
  bridge: Bridge
  init: SetupInit
  quit: Exit
  redraw: () => void
  go: (next: Step) => void
  /** What was ticked on the tools' screen, for the downloads. */
  chosen: string[]
}

/** One of the first run's screens. */
interface Part {
  enter: () => void
  view: (frame: Frame) => void
  /** Esc, Ctrl+Q or Ctrl+C. */
  escape: () => void
  /** Ctrl+Q or Ctrl+C inside one of its dialogs (escape() unless it says otherwise): with the question about leaving
   * already up, they leave. */
  quitKey?: () => void
  leave?: () => void
}

/** The first-run screens, one at a time: the tools, the downloads, the channel's questions, the last screen. */
export class SetupApp implements Screen {
  private step: Step
  private parts: Record<Step, Part>
  private offs: (() => void)[]
  private frame: Frame | null = null

  constructor(
    readonly bridge: Bridge,
    readonly init: SetupInit,
    readonly quit: Exit,
    readonly options: Record<string, unknown>,
    readonly redraw: () => void,
  ) {
    const s: SetupContext = { bridge, init, quit, redraw, go: (next) => this.go(next), chosen: [] }
    this.parts = { tools: new Tools(s), work: new Work(s), onboard: new Onboard(s), done: new Done(s) }
    toasts.bind(redraw)
    resetScrolls()
    this.offs = [
      bridge.subscribe(redraw),
      bridge.on("toast", (t) => toasts.add(t)),
      // The Copy button's fallback when the system clipboard can't be reached: the terminal's own (OSC 52).
      bridge.on("clipboard", (d) => this.frame?.copy(String(d.text ?? ""))),
    ]
    this.step = init.start === "onboard" ? "onboard" : init.start === "done" ? "done" : "tools"
    this.parts[this.step].enter()
  }

  private go(next: Step) {
    this.parts[this.step].leave?.()
    this.step = next
    // nothing has the keyboard on a new screen until it gives it to its main button
    if (this.frame) this.frame.focused = focusId("nowhere")
    this.parts[next].enter()
    this.redraw()
  }

  /** The screen showing now (for the tests). */
  get current(): Step {
    return this.step
  }

  view = (frame: Frame) => {
    this.frame = frame
    setQuitKey(() => {
      // Ctrl+Q in a dialog: asks to leave, as it does outside one, and leaves when that's the question showing
      const part = this.parts[this.step]
      if (part.quitKey) part.quitKey()
      else part.escape()
    })
    this.parts[this.step].view(frame)
    drawToasts(frame, 2)
  }

  keys = (key: Key, _frame: Frame): boolean => {
    if (key.name === "mouse") return key.mouse?.action === "move" // the pointer moved: what's under it lights
    if (key.name === "pageup" || key.name === "pagedown") {
      for (const page of [...pages.values()].reverse()) if (page(key)) return true
      return false
    }
    if (key.name === "escape" || matchesShortcut(key, "ctrl+q") || matchesShortcut(key, "ctrl+c")) {
      this.parts[this.step].escape()
      return true
    }
    return false
  }

  close() {
    this.parts[this.step].leave?.()
    for (const off of this.offs) off()
    this.offs = []
    if (this.frame) cancelRedraw(this.frame) // (the downloads' and the mascot's next frame are this screen's)
  }
}

// ---------------------------------------------------------------- what the screens share

/** A screen's content: what scrolls (`body` draws it, `measure` says how tall it is at a width), and its buttons at
 * the foot with a row of space above and below them (on two rows when they don't fit side by side). */
function screenBody(frame: Frame, id: string, rect: Rect, buttons: Btn[], measure: (width: number) => number, body: (content: Rect) => void) {
  const places = buttonPlaces(buttons, rect.columns)
  const bottom = rect.y + rect.rows
  const view = { x: rect.x, y: rect.y, columns: rect.columns, rows: Math.max(1, rect.rows - places.rows - 2) }
  let total = measure(view.columns)
  if (total > view.rows) total = measure(view.columns - 1) // the scrollbar takes the last column
  scroller(frame, id, view, total, body)
  buttonRow(frame, rect.x, bottom - 1 - places.rows, rect.columns, buttons)
}

/** Gives a control the keyboard once (when what it's for has arrived): `state` remembers it did. */
function autoFocus(frame: Frame, id: string, state: { focused: boolean }) {
  if (state.focused) return
  state.focused = true
  focus(frame, id)
}

// ---------------------------------------------------------------- step 1: the tools

interface Item {
  key: string
  name: string
  why: string
  ready: boolean
  detail: string
  size_mb: number
  can_install: boolean
  default: boolean
}

interface ItemsView {
  intro: Segs
  items: Item[]
  todo: string[]
  note: string
}

/** Step 1: what ReelForge needs, ticked, and one button to set it all up. */
class Tools implements Part {
  private ticked: Record<string, boolean> = {}
  private from: ItemsView | null = null
  private auto = { focused: false }

  constructor(private s: SetupContext) {}

  enter() {
    this.auto.focused = false
    this.s.bridge.send("plan")
  }

  escape() {
    this.s.quit(0)
  }

  view(frame: Frame) {
    const { bridge, init } = this.s
    const view = bridge.view<ItemsView>("items")
    if (view && view !== this.from) {
      this.from = view
      this.ticked = Object.fromEntries(view.items.map((i) => [i.key, i.default]))
    }
    const f = setupFrame(frame, init, "tools", { bigMinHeight: TOOLS_BIG_MIN, mascot: { once: "wink", animation: "idle" } })
    const picked = (view?.items ?? []).filter((i) => view?.todo.includes(i.key) && this.ticked[i.key])
    let label = "Checking…"
    if (view) {
      if (!view.todo.length) label = "Continue"
      else if (picked.length) {
        const mb = picked.reduce((n, i) => n + i.size_mb, 0)
        label = mb ? `Set up (about ${mb} MB)` : "Set up"
      } else label = "Continue without these"
    }
    const go = (keys: string[]) => {
      this.s.chosen = keys
      this.s.go("work")
    }
    const buttons: Btn[] = [
      { id: "go", label, variant: "primary", min: 28, disabled: !view, onPress: () => go(picked.map((i) => i.key)) },
      ...(view?.todo.length ? [{ id: "skip", label: "Skip for now", min: 20, onPress: () => go([]) }] : []),
    ]
    // Each item on one line when they all fit beside the ticks and the names (34 cells), else on two: the name with
    // where it comes from, then what it's for (rather than lines broken anywhere, beside the mascot or in a narrow
    // window).
    const stacked = (view?.items ?? []).some((i) => cellLen(`${i.why}  ·  ${i.detail}`) > f.content - 34)
    screenBody(frame, "setup:tools", f.rect, buttons, (w) => this.list(frame, { x: 0, y: 0, columns: w, rows: 0 }, view, stacked, false), (c) =>
      this.list(frame, c, view, stacked, true),
    )
    if (view) autoFocus(frame, "go", this.auto)
  }

  /** The panel of what's needed: the intro, the items with their ticks, where the downloads come from. Returns its
   * rows. */
  private list(frame: Frame, c: Rect, view: ItemsView | undefined, stacked: boolean, draw: boolean): number {
    const { init } = this.s
    const iw = c.columns - 6
    const intro = view ? wrapSegs(view.intro, iw) : wrapSegs([["Let's get ReelForge ready. ", "bold"], ["Checking what's already on this computer…", ""]], iw)
    const items = (view?.items ?? []).map((i) => ({ i, lines: itemLines(i, iw - 6, stacked) }))
    const note = view ? wrapSegs(plain(view.note, DASH.muted), iw) : []
    const rows = 2 + intro.length + (items.length ? 1 + items.reduce((n, it) => n + it.lines.length, 0) : 0) + (note.length ? 1 + note.length : 0)
    if (!draw) return rows
    panel(frame, { x: c.x, y: c.y, columns: c.columns, rows }, { pad: [1, 3], color: SURFACE }, (inner) => {
      let y = drawLines(frame, inner.x, inner.y, intro)
      if (items.length) y++
      for (const { i, lines } of items) {
        const tickable = !i.ready && i.can_install
        const row = { x: inner.x, y, columns: inner.columns, rows: lines.length }
        const flip = () => {
          this.ticked = { ...this.ticked, [i.key]: !this.ticked[i.key] }
          this.s.redraw()
        }
        const press = (key: Key) => (isPress(key) ? (flip(), focus(frame, `cb-${i.key}`), true) : false)
        const drawItem = (focused: boolean) => {
          if (tickable) {
            const on = Boolean(this.ticked[i.key])
            const bg = focused ? (DASH.cursor as Hex) : undefined
            put(frame, inner.x, y, "[", { fg: DASH.muted as Hex, bg, bold: true })
            put(frame, inner.x + 1, y, on ? init.check : " ", { fg: (on ? DASH.good : DASH.muted) as Hex, bg, bold: true })
            put(frame, inner.x + 2, y, "]", { fg: DASH.muted as Hex, bg, bold: true })
          } else put(frame, inner.x, y, i.ready ? ` ${init.check}` : " !", { fg: (i.ready ? DASH.good : DASH.warn) as Hex, bold: true })
          drawLines(frame, inner.x + 6, y, lines)
        }
        if (tickable) control(frame, `cb-${i.key}`, row, { keys: press, mouse: press, label: i.name }, (focused) => drawItem(focused))
        else drawItem(false)
        y += lines.length
      }
      if (note.length) drawLines(frame, inner.x, y + 1, note)
    })
    return rows
  }
}

/** An item's lines, `width` wide: its name, then what it's for and where it comes from beside it, or under it. */
function itemLines(i: Item, width: number, stacked: boolean): Segs[] {
  const color = i.ready ? DASH.good : !i.can_install ? DASH.warn : DASH.muted
  if (stacked) return [...wrapSegs([[i.name, "bold"], ["  ·  ", DASH.muted], [i.detail, color]], width), ...wrapSegs(plain(i.why, DASH.muted), width)]
  const rest = wrapSegs([[i.why + "  ·  ", DASH.muted], [i.detail, color]], width - 26)
  return rest.map((l, n): Segs => [n ? [" ".repeat(26), ""] : [i.name.slice(0, 25).padEnd(26), "bold"], ...l])
}

// ---------------------------------------------------------------- step 1, continued: the downloads

interface Job {
  key: string
  name: string
  percent?: boolean
}

interface JobState {
  text: string
  done: number
  total: number
  state: string
}

interface ChecksView {
  rows?: Segs[]
  bad?: boolean
  warning?: string
  next?: string
  checking?: boolean
}

/** Step 1, continued: each download with its progress, then the health check. Esc (or Ctrl+Q, Ctrl+C) leaves, as on
 * the other screens; while something is still under way it asks first, since its one button can't be pressed then and
 * a download that stalls would leave no way out but closing the terminal. */
class Work implements Part {
  private jobs: Record<string, JobState> = {}
  private leaving = false
  private off: (() => void) | null = null
  private auto = { focused: false }

  constructor(private s: SetupContext) {}

  enter() {
    const { bridge } = this.s
    this.jobs = {}
    this.leaving = false
    this.auto.focused = false
    bridge.emit("checks", undefined)
    this.off = bridge.on("job", (j: JobState & { key: string }) => {
      this.jobs = { ...this.jobs, [j.key]: j }
    })
    bridge.send("run_setup", this.s.chosen)
  }

  leave() {
    this.off?.()
    this.off = null
  }

  private get finished(): boolean {
    return Boolean(this.s.bridge.view<ChecksView>("checks")?.rows)
  }

  escape() {
    if (this.finished) this.s.quit(0)
    else this.leaving = !this.leaving // (Esc again: keep going)
  }

  /** Ctrl+Q or Ctrl+C with Stop setting up? showing: stop, as its Stop does (Esc there keeps going). */
  quitKey() {
    if (this.leaving || this.finished) this.s.quit(0)
    else this.leaving = true
  }

  view(frame: Frame) {
    const { bridge, init } = this.s
    const jobs = bridge.view<{ jobs: Job[] }>("jobs")?.jobs ?? []
    const checks = bridge.view<ChecksView>("checks")
    const finished = Boolean(checks?.rows)
    const working = Object.values(this.jobs).some((j) => j.state === "busy")
    // the spinners and the bars that don't know how far they are move a step every 120 ms
    if (working || !finished) redrawIn(frame, 120)
    const tick = Math.floor(frame.time / 120)
    // He hammers while it all downloads, thinks while the health check runs, then hops (or frowns at what failed).
    const mascot: MascotOptions = finished ? { once: checks!.bad ? "error" : "success", animation: "idle" } : { animation: checks?.checking ? "think" : "forge" }
    const f = setupFrame(frame, init, "tools", { bigMinHeight: TOOLS_BIG_MIN, mascot })
    const next = async () => {
      // (a call that failed has said so in a pop-up: this screen stays, with its button to press again)
      const to = await bridge.ask<string>("after_tools")
      if (to !== null) this.s.go(to === "done" ? "done" : "onboard")
    }
    const buttons: Btn[] = [
      { id: "next", label: finished ? (checks!.next ?? "Continue") : "Working…", variant: "primary", min: 20, disabled: !finished, onPress: () => void next() },
      ...(checks?.bad ? [{ id: "again", label: "Check again", min: 20, onPress: () => this.s.go("tools") }] : []),
    ]
    const draw = (c: Rect, on: boolean) => this.list(frame, c, jobs, checks, tick, on)
    screenBody(frame, "setup:work", f.rect, buttons, (w) => draw({ x: 0, y: 0, columns: w, rows: 0 }, false), (c) => draw(c, true))
    if (finished) autoFocus(frame, "next", this.auto)
    if (this.leaving && !finished) this.stopDialog(frame)
  }

  /** The downloads, then the health check, in a panel; returns its rows. */
  private list(frame: Frame, c: Rect, jobs: Job[], checks: ChecksView | undefined, tick: number, draw: boolean): number {
    const { init } = this.s
    const iw = c.columns - 4
    // The bars get what the panel has left after the marks, the names, the percentages and 28 cells for each one's
    // status, from 10 up to 44 cells.
    const bar = Math.min(Math.max(iw - 62, 10), 44)
    const statusW = Math.max(8, iw - 4 - 24 - bar - 6)
    const rows = jobs.map((j) => {
      const st = this.jobs[j.key]
      const color = st?.state === "ok" ? DASH.good : st?.state === "failed" ? DASH.bad : DASH.muted
      return { j, st, status: wrapSegs(plain(st?.text ?? "waiting", color), statusW) }
    })
    const health = checks?.rows ? checks.rows.flatMap((r) => hanging(r, iw)) : []
    const warning = checks?.warning ? wrapSegs(plain(checks.warning, DASH.warn), iw) : []
    let total = rows.reduce((n, r) => n + Math.max(2, r.status.length), 0)
    if (checks?.checking) total += 2
    if (checks?.rows) total += 2 + health.length + (warning.length ? 1 + warning.length : 0)
    total = Math.max(total, 1) + 2
    if (!draw) return total
    const spin = init.fancy ? "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏" : "-\\|/"
    const tops: number[] = []
    let acc = c.y + 1
    for (const r of rows) {
      tops.push(acc)
      acc += Math.max(2, r.status.length)
    }
    const barX = c.x + 2 + 4 + 24
    panel(
      frame,
      { x: c.x, y: c.y, columns: c.columns, rows: total },
      {
        pad: [1, 2],
        color: SURFACE,
        pixels: () =>
          rows.forEach(({ st }, n) => {
            // a bar a pixel tall, in the lower half of the row: under the words' middle, beside the name
            const y = tops[n]! * 2 + 1
            const failed = st?.state === "failed"
            const ok = st?.state === "ok"
            if (ok || failed) return picture.bar(barX, y, bar, 1, rgbOf(ok ? DASH.good : DASH.bad))
            if (st?.total) return picture.bar(barX, y, bar, st.done / st.total, rgbOf(EMBER[1]))
            picture.bar(barX, y, bar, 0, 0)
            if (st) {
              // nothing says how far it is: a glow that runs along the bar
              const at = (tick * 2) % (bar + 8)
              for (let x = 0; x < 8; x++) {
                const px = at - 8 + x
                if (px >= 0 && px < bar) picture.dot(barX + px, y, rgbOf(EMBER[1]), Math.sin(((x + 0.5) / 8) * Math.PI) * 0.9)
              }
            }
          }),
      },
      (inner) => {
        rows.forEach(({ j, st, status }, n) => {
          const y = tops[n]!
          const mark = !st ? "·" : st.state === "ok" ? init.check : st.state === "failed" ? init.cross : spin[tick % spin.length]!
          const color = !st ? DASH.muted : st.state === "ok" ? DASH.good : st.state === "failed" ? DASH.bad : DASH.text
          put(frame, inner.x + 1, y, mark, { fg: color as Hex, bold: true })
          put(frame, inner.x + 4, y, j.name.length > 23 ? j.name.slice(0, 22) + "…" : j.name, { fg: DASH.text as Hex, bold: true })
          if (j.percent !== false && st?.total && st.state === "busy")
            put(frame, barX + bar + 1, y, `${Math.floor((100 * st.done) / st.total)}%`, { fg: DASH.muted as Hex })
          drawLines(frame, barX + bar + 6, y, status)
        })
        let y = acc
        if (checks?.checking) {
          put(frame, inner.x, y + 1, "Checking everything…", { fg: DASH.muted as Hex })
          y += 2
        }
        if (checks?.rows) {
          put(frame, inner.x, y + 1, "Health check", { fg: "#ffffff", bold: true })
          y = drawLines(frame, inner.x, y + 2, health)
          if (warning.length) drawLines(frame, inner.x, y + 1, warning)
        }
      },
    )
    return total
  }

  /** Stop setting up?, while something is still under way. */
  private stopDialog(frame: Frame) {
    const stay = () => {
      this.leaving = false
      this.s.redraw()
    }
    const words = wrapText("What has finished stays. A download that is under way stops, and setup carries on from there the next time you run it.", modalRoom(64, frame.rect.columns))
    modal(frame, "stop", { title: "Stop setting up?", width: 64, rows: words.length + 2, onClose: stay }, (inner) => {
      words.forEach((line, i) => put(frame, inner.x, inner.y + i, line, { fg: DASH.text as Hex }))
      dialogFoot(frame, inner, inner.y + words.length + 1, [
        { id: "work-stay", label: "Keep going", onPress: stay },
        { id: "work-stop", label: "Stop", variant: "error", onPress: () => this.s.quit(0) },
      ])
    })
  }
}

// ---------------------------------------------------------------- step 3: ready

interface DoneInfo {
  head: Segs[]
  written: string
  steps: Segs[]
  prompt: string
  then: Segs[]
  login: string
  open: string
  tab: string
  profile?: string
  back?: string
}

/** Step 3: what to do next, first: copy the prompt for your AI (it has the ReelForge folder's path in it, so nothing
 * needs dragging in; after setup is run again, it's the update prompt), paste it, and the video turns up on Publish.
 * Then what was made and what runs in the background. The prompt itself isn't shown: its Copy prompt button sits
 * right under step 1, near the top, so it's on screen at any window size (it says so for a moment once it has
 * copied). */
class Done implements Part {
  private info: DoneInfo | null = null
  private copied = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private auto = { focused: false }

  constructor(private s: SetupContext) {}

  enter() {
    this.auto.focused = false
    void this.s.bridge.ask<DoneInfo>("done_info").then((said) => {
      if (said) this.info = said
      this.s.redraw()
    })
  }

  leave() {
    if (this.timer) clearTimeout(this.timer)
  }

  escape() {
    this.s.quit(0)
  }

  private copy() {
    this.s.bridge.send("copy_prompt")
    this.copied = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.copied = false
      this.s.redraw()
    }, 3000)
    this.s.redraw()
  }

  view(frame: Frame) {
    const { init, quit } = this.s
    const info = this.info
    const f = setupFrame(frame, init, "ready", { bigMinHeight: 32, mascot: { once: "success", animation: "idle" } })
    const buttons: Btn[] = [
      {
        id: "open",
        label: info?.open ?? "Open ReelForge",
        min: 20,
        onPress: () => quit(0, { open: "dashboard", tab: info?.tab ?? "overview", ...(info?.profile ? { profile: info.profile } : {}) }),
      },
      { id: "close", label: info?.back || "Close", min: 20, onPress: () => quit(0) },
    ]
    screenBody(frame, "setup:done", f.rect, buttons, (w) => this.body(frame, { x: 0, y: 0, columns: w, rows: 0 }, false), (c) => this.body(frame, c, true))
    if (info?.prompt) autoFocus(frame, "copy", this.auto)
  }

  /** What's next, in a panel; returns its rows. */
  private body(frame: Frame, c: Rect, draw: boolean): number {
    const info = this.info
    if (!info) return 0
    const { init, bridge } = this.s
    const iw = c.columns - 6
    const head = info.head.flatMap((l) => wrapSegs(l, iw))
    const steps = info.steps.flatMap((l) => hanging(l, iw))
    const then = info.then.flatMap((l) => hanging(l, iw))
    const login = info.login ? wrapSegs(plain(info.login, DASH.warn), iw) : []
    const written = info.written ? wrapSegs(plain(`Written:  ${info.written}`, DASH.muted), iw) : []
    const system = (bridge.view<{ rows: Segs[] }>("system")?.rows ?? [[["  Setting up your background stats…", DASH.muted]]]).flatMap((l) => hanging(l, iw))
    // Copy prompt, five columns in (under step 1's words), with what to do next beside it once it has copied
    const copyW = Math.max(24, cellLen("Copy prompt") + 4)
    const said = "Now paste it into your AI."
    const beside = 5 + copyW + 2 + cellLen(said) <= iw
    const copyRows = info.prompt ? 3 + (this.copied && !beside ? 1 : 0) : 0
    const rows =
      2 + head.length + 1 + 1 + steps.length + copyRows + then.length + (login.length ? 1 + login.length : 0) + (written.length ? 1 + written.length : 0) + 1 + system.length
    if (!draw) return rows
    panel(frame, { x: c.x, y: c.y, columns: c.columns, rows }, { pad: [1, 3], color: SURFACE }, (inner) => {
      let y = drawLines(frame, inner.x, inner.y, head)
      put(frame, inner.x, y + 1, "What's next", { fg: "#ffffff", bold: true })
      y = drawLines(frame, inner.x, y + 2, steps)
      if (info.prompt) {
        const x = inner.x + 5
        buttonRow(frame, x, y + 1, inner.columns - 5, [{ id: "copy", label: this.copied ? `${init.check} Copied` : "Copy prompt", variant: "primary", min: copyW, onPress: () => this.copy() }])
        if (this.copied) {
          if (beside) put(frame, x + copyW + 2, y + 1, said, { fg: DASH.muted as Hex })
          else put(frame, x, y + 2, said, { fg: DASH.muted as Hex })
        }
        y += copyRows
      }
      y = drawLines(frame, inner.x, y, then)
      if (login.length) y = drawLines(frame, inner.x, y + 1, login)
      if (written.length) y = drawLines(frame, inner.x, y + 1, written)
      drawLines(frame, inner.x, y + 1, system)
    })
    return rows
  }
}
