// The channel's questions in first-time setup, step by step, then a review: Create my studio writes everything. Mouse
// and keyboard both work: Tab moves between fields, Enter presses a button, Esc offers to leave. The questions, their
// defaults and when each shows come from studio/questions.py, through studio/setup_service.py. Your accounts has a
// sign-up guide for each platform (and the channel's Gmail) for someone without the accounts yet. In a big enough
// window the mascot stands under the list of steps.

import type { Frame, Rect } from "tui"
import { put } from "../kit/clip.ts"
import { focus, focusId } from "../kit/control.ts"
import { boxRows, checkList, radio, textBox, textField, toggle, type Choice } from "../kit/fields.ts"
import { mascot, MASCOT_BODY } from "../kit/mascot.ts"
import { modal, modalRoom, panel, scroller, scrollTo } from "../kit/panel.ts"
import { cellLen, type Segs } from "../lib/styled.ts"
import { DASH, mix } from "../theme.ts"
import type { SetupContext } from "./app.ts"
import { buttonPlaces, buttonRow, dialogFoot, drawLines, frameLayout, plain, RED, setupFrame, SURFACE, widthOf, wrapSegs } from "./frame.ts"

type Hex = `#${string}`

/** The full logo needs this many rows here, where the questions want the room. */
const BIG_MIN_HEIGHT = 48
/** The questions' view, for the scroller (and scrolling to an answer that needs fixing). */
const SCROLL = "setup:questions"

interface Field {
  key: string
  prompt: string
  required: boolean
  help: string
  kind: "text" | "number" | "long" | "choice" | "multi" | "yesno" | "handle"
  options: [string, string][]
  value: unknown
  placeholder: string
  visible: boolean
  platform?: string // a handle's platform, for its sign-up guide
}

/** How to make one account, or the channel's Gmail (setup_service.signup_guide). */
interface Guide {
  key: string
  title: string
  why: string
  steps: string[]
  button: string
  account: boolean
}

interface Step {
  index: number
  key: string
  title: string
  blurb: string
  fields?: Field[]
  review?: string
  gmail?: { title: string; why: string; button: string } // Your accounts: a Gmail for the channel first
}

/** The keyboard's id for a question's field: a text field takes it as tui's Input, the rest as a control. */
const fieldFocus = (f: Field) => (["text", "number", "handle", "long"].includes(f.kind) ? `w-${f.key}/field` : focusId(`w-${f.key}`))

/** The channel's questions, a step at a time. */
export class Onboard {
  private steps: [string, string][] = []
  private labels = { side: "Set up your channel", create: "Create my studio" }
  private step: Step | null = null
  private raws: Record<string, unknown> = {}
  private errors: Record<string, string> = {}
  private status = ""
  private detail = ""
  private leaving = false
  private guide: SignupGuide | null = null
  /** Where each question starts in the questions' view, for scrolling to one that needs fixing. */
  private tops: Record<string, number> = {}
  private frame: Frame | null = null

  constructor(private s: SetupContext) {}

  enter() {
    void (async () => {
      // A call that fails says so in a pop-up (Bridge.ask), and this screen keeps what it had.
      const start = await this.s.bridge.ask<{ steps: [string, string][]; side?: string; create?: string }>("onboard_start")
      if (!start) return
      this.steps = start.steps
      this.labels = { side: start.side ?? this.labels.side, create: start.create ?? this.labels.create }
      const first = await this.s.bridge.ask<Step>("onboard_step", 0)
      if (first) this.show(first)
      this.s.redraw()
    })()
  }

  /** Esc (or Ctrl+Q) offers to leave, from a text field too: onboarding has no one-key shortcuts to get back to. */
  escape() {
    if (this.leaving || this.guide) return
    this.leaving = true
  }

  /** Ctrl+Q or Ctrl+C in a dialog: with Leave without saving? up, leave; from a sign-up guide, that question. */
  quitKey() {
    if (this.leaving) return this.s.quit(0)
    if (this.guide) this.guide.closed = true
    this.guide = null
    this.leaving = true
    this.s.redraw()
  }

  /** Give the keyboard to something once the window is next drawn. */
  private focusOn(id: string) {
    if (!this.frame) return
    this.frame.focused = id
    this.frame.redraw()
  }

  private show(step: Step) {
    this.step = step
    this.raws = Object.fromEntries((step.fields ?? []).map((f) => [f.key, f.value]))
    this.errors = {}
    this.status = ""
    this.detail = ""
    const first = step.fields?.find((f) => f.visible)
    const given = first ? fieldFocus(first) : focusId("next")
    scrollTo(SCROLL, 0, given) // the step from its top: its first field has the keyboard without scrolling to it
    this.focusOn(given)
  }

  private async change(key: string, value: unknown) {
    this.raws = { ...this.raws, [key]: value }
    this.errors = { ...this.errors, [key]: "" }
    this.s.redraw()
    const asked = this.step?.key
    const res = await this.s.bridge.ask<{ fields: Field[] } | null>("onboard_change", key, value)
    // (Next or Back pressed meanwhile: the answer is about a step that's gone, and its fields aren't this one's)
    if (!res || !this.step || this.step.key !== asked) return
    this.step = { ...this.step, fields: res.fields }
    // A new format brings its own suggestions for the questions you haven't typed in.
    if (key === "format") {
      const out = { ...this.raws }
      for (const f of res.fields) if (f.key === "series" || f.key === "twist") out[f.key] = f.value
      this.raws = out
    }
    this.s.redraw()
  }

  /** Next or Back is on its way to the Python side: another press waits for it (a double click on Next moved on two
   * steps, the second one never seen), and an answer about a step that isn't the one showing is dropped. */
  private stepping = false

  private async oneAtATime(go: () => Promise<void>) {
    if (this.stepping) return
    this.stepping = true
    try {
      await go()
    } finally {
      this.stepping = false
    }
  }

  private next() {
    return this.oneAtATime(() => this.goNext())
  }

  private async goNext() {
    const step = this.step
    if (!step) return
    const { bridge } = this.s
    if (step.key === "review") {
      this.status = "Writing your studio…"
      this.s.redraw()
      const res = await bridge.ask<{ ok: boolean; status?: string; review?: string; detail?: string }>("onboard_create")
      if (!res) {
        this.status = "" // (the pop-up has said why)
        return this.s.redraw()
      }
      if (res.ok) return this.s.go("done")
      this.status = res.status ?? ""
      if (res.review) this.step = { ...step, review: res.review }
      if (res.detail) this.detail = res.detail
      return this.s.redraw()
    }
    const res = await bridge.ask<{ ok: boolean; step?: Step; errors?: Record<string, string>; first?: string; status?: string }>("onboard_next", this.raws)
    if (!res || this.step?.key !== step.key) return // (by its key: an answer to a change made the step a new object)
    if (res.ok && res.step) return this.show(res.step)
    this.errors = res.errors ?? {}
    this.status = res.status ?? ""
    if (res.first) {
      const f = step.fields?.find((x) => x.key === res.first)
      if (this.tops[res.first] !== undefined) scrollTo(SCROLL, this.tops[res.first]!)
      if (f) this.focusOn(fieldFocus(f))
    }
    this.s.redraw()
  }

  private back() {
    return this.oneAtATime(async () => {
      const from = this.step
      const s = await this.s.bridge.ask<Step | null>("onboard_back", this.raws)
      if (s && this.step?.key === from?.key) this.show(s)
    })
  }

  /** A platform's sign-up guide (or the Gmail one, "gmail"); the handle you type there goes into its box here. */
  private async signUp(key: string) {
    const from = this.step?.key
    const g = await this.s.bridge.ask<Guide>("signup_guide", key)
    if (!g || this.leaving || this.guide || this.step?.key !== from) return // (moved on meanwhile: Leave, Back, another guide)
    this.guide = new SignupGuide(this.s, g, String(this.raws[`handle_${g.key}`] ?? ""), (handle) => this.signedUp(g.key, handle))
    this.s.redraw()
  }

  private signedUp(key: string, handle: string | null) {
    if (this.guide) this.guide.closed = true // (however it closed: Done, Back, Esc)
    this.guide = null
    if (key !== "gmail" && handle !== null) void this.change(`handle_${key}`, handle) // counts as typed: your answer
    const f = this.step?.fields?.find((x) => x.key === `handle_${key}`)
    this.focusOn(key !== "gmail" && f ? fieldFocus(f) : focusId("next"))
    this.s.redraw()
  }

  view(frame: Frame) {
    this.frame = frame
    const { init } = this.s
    const f = setupFrame(frame, init, "channel", { bigMinHeight: BIG_MIN_HEIGHT })
    const rect = f.rect
    const { columns: width, rows: height } = frame.rect
    const roomy = width >= 100 // room for the list of steps beside the questions (each step's title says n/8 anyway)
    // the mascot under the steps, when the column has his rows and a gap below them (and their 3 rows of heading)
    const withMascot =
      roomy && width >= 110 && this.steps.length > 0 && frameLayout(init, width, height, BIG_MIN_HEIGHT, false).rows >= 3 + this.steps.length + 1 + MASCOT_BODY.height
    const i = this.step?.index ?? 0
    let x = rect.x
    if (roomy) {
      const colW = withMascot ? MASCOT_BODY.width + 3 : 30
      this.stepList(frame, { ...rect, columns: colW }, i)
      if (withMascot)
        // hello on the first step, then a glance round at each new one
        mascot(frame, "onboard", rect.x, rect.y + rect.rows - MASCOT_BODY.height, { fit: "animation", once: i === 0 ? "wink" : "look", cue: i, animation: "idle" })
      x += colW + 3
    }
    const right = { x, y: rect.y, columns: rect.x + rect.columns - x, rows: rect.rows }
    put(frame, right.x, right.y + 1, this.step?.title ?? "", { fg: "#ffffff", bold: true }, right)
    const bottom = right.y + right.rows
    const view = { x: right.x, y: right.y + 2, columns: right.columns, rows: Math.max(1, right.rows - 5) }
    // (taller than the view: the words leave a column of air beside the scrollbar)
    let total = this.questions(frame, { ...view, rows: 0 }, false)
    const over = total > view.rows
    if (over) total = this.questions(frame, { ...view, columns: view.columns - 2, rows: 0 }, false)
    scroller(frame, SCROLL, view, total, (c) => this.questions(frame, over ? { ...c, columns: c.columns - 1 } : c, true))
    // Back, Next (or Create), and what Next said
    const w = roomy ? 22 : 12
    const isReview = this.step?.key === "review"
    const buttons = [
      { id: "back", label: "Back", min: w, disabled: i === 0, onPress: () => void this.back() },
      { id: "next", label: isReview ? this.labels.create : "Next", variant: "primary" as const, min: w, onPress: () => void this.next() },
    ]
    buttonRow(frame, right.x, bottom - 2, right.columns, buttons)
    // (after the buttons as they're drawn: "Create my studio" is wider than a narrow window's 12)
    const { at } = buttonPlaces(buttons, right.columns)
    const statusX = right.x + Math.max(...buttons.map((b, n) => (at[n]![1] === 0 ? at[n]![0] + Math.min(widthOf(b), right.columns) : 0))) + 4
    if (this.status) put(frame, statusX, bottom - 2, this.status, { fg: DASH.muted as Hex }, { x: statusX, y: bottom - 2, columns: right.x + right.columns - statusX, rows: 1 })
    if (this.guide) this.guide.view(frame)
    else if (this.leaving) this.leaveDialog(frame)
  }

  /** The list of steps at the left, the one you're on lit, the ones done ticked, with a hairline down its right. */
  private stepList(frame: Frame, col: Rect, i: number) {
    const { init } = this.s
    for (let y = col.y; y < col.y + col.rows; y++) put(frame, col.x + col.columns - 1, y, "│", { fg: DASH.border as Hex })
    const room = { ...col, columns: col.columns - 3 }
    put(frame, col.x, col.y + 1, this.labels.side, { fg: DASH.faint as Hex }, room)
    this.steps.forEach(([, label], n) => {
      const y = col.y + 3 + n
      const here = n === i
      const bg = here ? (DASH.raised as Hex) : undefined
      if (here) put(frame, col.x, y, " ".repeat(Math.min(room.columns, cellLen(label) + 3)), { bg })
      put(frame, col.x, y, here ? "▌ " : "  ", { fg: RED as Hex, bg })
      put(frame, col.x + 2, y, (n < i ? `${init.check} ` : "") + label, { fg: (here ? DASH.text : n < i ? DASH.good : DASH.faint) as Hex, bg, bold: here }, room)
    })
  }

  /** What scrolls: the step's blurb, the Gmail box, then its questions (or the review). Returns the rows it takes. */
  private questions(frame: Frame, c: Rect, draw: boolean): number {
    const step = this.step
    if (!step) return 0
    const w = c.columns
    let y = c.y
    const blurb = wrapSegs(plain(step.blurb, DASH.muted), w)
    if (draw) drawLines(frame, c.x, y, blurb)
    y += blurb.length + 1
    if (step.gmail) y = this.gmailOffer(frame, c.x, y, w, step.gmail, draw)
    if (step.review !== undefined) {
      const md = markdown(step.review, w - 1)
      if (draw) drawLines(frame, c.x, y, md)
      y += md.length
    } else
      for (const f of (step.fields ?? []).filter((x) => x.visible)) {
        this.tops[f.key] = y - c.y
        y = this.question(frame, f, c.x, y, w, draw)
      }
    if (this.detail) {
      const lines = wrapSegs(plain(this.detail, DASH.bad), w)
      if (draw) drawLines(frame, c.x, y, lines)
      y += lines.length
    }
    return y - c.y
  }

  /** One question: its prompt, help line, the field, and a line for what's wrong with the answer; returns the row
   * after it (and a row of space). */
  private question(frame: Frame, f: Field, x: number, y: number, w: number, draw: boolean): number {
    const id = `w-${f.key}`
    const value = this.raws[f.key]
    const set = (v: unknown) => void this.change(f.key, v)
    const prompt = wrapSegs(plain(f.prompt + (f.required ? " *" : ""), "bold #ffffff"), w)
    const help = f.help ? wrapSegs(plain(f.help, DASH.muted), w) : []
    if (draw) drawLines(frame, x, y, [...prompt, ...help])
    let row = y + prompt.length + help.length
    const choices: Choice[] = f.options.map(([key, label]) => ({ key, label }))
    if (f.kind === "text" || f.kind === "number") {
      if (draw) textField(frame, id, { x, y: row, columns: Math.min(w, 72), rows: 1 }, String(value ?? ""), set, { placeholder: f.placeholder, label: f.prompt })
      row += 1
    } else if (f.kind === "handle") {
      const signup = "No account? Sign up →"
      const fieldW = Math.min(44, w)
      const beside = fieldW + 2 + Math.max(26, cellLen(signup) + 4) <= w
      if (draw) {
        textField(frame, id, { x, y: row, columns: fieldW, rows: 1 }, String(value ?? ""), set, { placeholder: f.placeholder, label: f.prompt })
        if (f.platform)
          buttonRow(frame, beside ? x + fieldW + 2 : x, beside ? row : row + 1, beside ? w - fieldW - 2 : w, [
            { id: `signup-${f.platform}`, label: signup, min: 26, onPress: () => void this.signUp(f.platform!) },
          ])
      }
      row += f.platform && !beside ? 2 : 1
    } else if (f.kind === "long") {
      const text = Array.isArray(value) ? value.join("\n") : String(value ?? "")
      const rows = Math.min(8, Math.max(4, boxRows(text, Math.min(w, 72))))
      if (draw) textBox(frame, id, { x, y: row, columns: Math.min(w, 72), rows }, text, set, { placeholder: f.placeholder, label: f.prompt })
      row += rows
    } else if (f.kind === "choice") {
      row = draw ? radio(frame, id, x, row, w, choices, (value as string) ?? null, set) : row + choices.length
    } else if (f.kind === "multi") {
      const picked = Array.isArray(value) ? (value as string[]) : []
      row = draw ? checkList(frame, id, x, row, w, choices, picked, set) : row + choices.length
    } else {
      if (draw) toggle(frame, id, x, row, Boolean(value), set)
      row += 1
    }
    const error = this.errors[f.key]
    if (error) {
      const lines = wrapSegs(plain(error, DASH.bad), w)
      if (draw) drawLines(frame, x, row, lines)
      row += lines.length
    }
    return row + 1
  }

  /** The box at the top of Your accounts: a Gmail just for the channel first, for someone starting from scratch.
   * Returns the row after it (and a row of space). */
  private gmailOffer(frame: Frame, x: number, y: number, w: number, offer: { title: string; why: string; button: string }, draw: boolean): number {
    const title = wrapSegs(plain(offer.title, "bold #ffffff"), w - 4)
    const why = wrapSegs(plain(offer.why, DASH.muted), w - 4)
    const rows = 2 + title.length + why.length + 2
    if (draw)
      panel(frame, { x, y, columns: w, rows }, { pad: [1, 2], color: SURFACE }, (inner) => {
        const row = drawLines(frame, inner.x, inner.y, [...title, ...why])
        buttonRow(frame, inner.x, row + 1, inner.columns, [{ id: "gmail", label: offer.button, onPress: () => void this.signUp("gmail") }])
      })
    return y + rows + 1
  }

  /** Leave without saving? */
  private leaveDialog(frame: Frame) {
    const stay = () => {
      this.leaving = false
      this.s.redraw()
    }
    modal(frame, "quit", { title: "Leave without saving?", width: 60, rows: 3, onClose: stay }, (inner) => {
      put(frame, inner.x, inner.y, "Your answers so far won't be saved.", { fg: DASH.text as Hex })
      dialogFoot(frame, inner, inner.y + 2, [
        { id: "stay", label: "Keep going", onPress: stay },
        { id: "leave", label: "Leave", variant: "error", onPress: () => this.s.quit(0) },
      ])
    })
  }
}

// ---------------------------------------------------------------- making an account

/** How to make one account (or the channel's Gmail): the steps, a button that opens the official sign-up page in your
 * own browser (a private window of it for a second channel, so the other one stays logged in), and for an account a
 * box for the @handle you end up with. Done hands that handle back (maybe ""), Back hands back null. ReelForge never
 * makes the account or sees a password. */
class SignupGuide {
  private opened = "" // what opened, said under the button: a private window, for a second channel
  private problem = ""
  /** It's no longer showing (Done, Back, Esc, or Ctrl+Q's Leave without saving? in its place): an answer that comes
   * now does nothing. */
  closed = false

  constructor(
    private s: SetupContext,
    private guide: Guide,
    private handle: string,
    private onDone: (handle: string | null) => void,
  ) {}

  private async open(frame: Frame) {
    const { bridge } = this.s
    let said: string | null
    try {
      said = await bridge.call<string | null>("open_signup", this.guide.key)
    } catch (e) {
      if (!this.closed) bridge.failed(e) // nothing opened, so nothing here says it did (and nothing once it's gone)
      return
    }
    if (this.closed) return
    this.opened = said || "Opened in your browser. Come back here when you're done."
    if (this.guide.account) frame.focused = "guide-handle/field"
    else focus(frame, "guide-done")
    this.s.redraw()
  }

  private async done(typed = this.handle) {
    if (this.closed) return
    if (!this.guide.account) return this.onDone(null)
    const res = await this.s.bridge.ask<{ handle?: string; error?: string }>("signup_handle", typed)
    if (!res || this.closed) return
    if (res.error) {
      this.problem = res.error
      this.s.redraw()
    } else this.onDone(res.handle ?? "")
  }

  view(frame: Frame) {
    const g = this.guide
    const room = modalRoom(84, frame.rect.columns)
    const why = wrapSegs(plain(g.why, DASH.muted), room)
    const steps = g.steps.flatMap((step, i) =>
      wrapSegs(plain(step), room - 4).map((l, n): Segs => [[n ? "    " : `${i + 1}.`.padStart(3) + " ", "bold"], ...l]),
    )
    const opened = this.opened ? wrapSegs(plain(`${this.s.init.check} ${this.opened}`, DASH.good), room - 4) : []
    const problem = this.problem ? wrapSegs(plain(this.problem, DASH.bad), room) : []
    const rows = why.length + 1 + steps.length + 2 + opened.length + (g.account ? 3 + problem.length : 0) + 2
    modal(frame, "guide", { title: g.title, width: 84, rows, onClose: () => this.onDone(null) }, (inner) => {
      let y = drawLines(frame, inner.x, inner.y, why)
      y = drawLines(frame, inner.x, y + 1, steps)
      buttonRow(frame, inner.x + 4, y + 1, inner.columns - 4, [{ id: "guide-open", label: g.button, variant: "primary", onPress: () => void this.open(frame) }])
      y = drawLines(frame, inner.x + 4, y + 2, opened)
      if (g.account) {
        put(frame, inner.x, y + 1, "Your @handle", { fg: "#ffffff", bold: true })
        textField(
          frame,
          "guide-handle",
          { x: inner.x, y: y + 2, columns: Math.min(inner.columns, 44), rows: 1 },
          this.handle,
          (v) => {
            this.handle = v
            this.problem = ""
          },
          { placeholder: "@yourname", label: "Your @handle", onSubmit: (v) => void this.done(v) },
        )
        y = drawLines(frame, inner.x, y + 3, problem)
      }
      dialogFoot(frame, inner, y + 1, [
        { id: "guide-back", label: "Back", onPress: () => this.onDone(null) },
        { id: "guide-done", label: "Done", variant: "primary", onPress: () => void this.done() },
      ])
    })
  }
}

// ---------------------------------------------------------------- the review, in a little Markdown

/** Inline Markdown in a line: **bold**, `code`, _italic_, [links](url) and <links> (shown as their text), nested (a
 * link inside bold stays bold), and \* style escapes. */
function inline(text: string, base: string, code: string): Segs {
  const out: Segs = []
  const re = /(\*\*(.+?)\*\*|`([^`]+)`|(?<![\w\\])_([^_]+)_(?![\w])|\[([^\]]+)\]\([^)\s]+\)|<(https?:\/\/[^>\s]+)>)/g
  let last = 0
  const text_ = (t: string) => {
    if (t) out.push([t.replace(/\\([\\`*_[\]()#|<>-])/g, "$1"), base])
  }
  for (const m of text.matchAll(re)) {
    text_(text.slice(last, m.index))
    if (m[2] !== undefined) out.push(...inline(m[2], `bold ${base}`, code))
    else if (m[3] !== undefined) out.push([m[3], code])
    else if (m[4] !== undefined) out.push(...inline(m[4], `italic ${base}`, code))
    else if (m[5] !== undefined) out.push(...inline(m[5], `underline ${base}`, code))
    else out.push([m[6]!, `underline ${base}`])
    last = m.index! + m[0].length
  }
  text_(text.slice(last))
  return out
}

/** The review's Markdown as lines `width` wide: headings in bold white, bullets (each wrapping under its own text),
 * paragraphs, and code blocks on the inset tone. */
export function markdown(text: string, width: number): Segs[] {
  const code = `${mix(DASH.text, DASH.warn, 0.35)} on ${DASH.panel}`
  const out: Segs[] = []
  const gap = () => {
    if (out.length && out[out.length - 1]!.length) out.push([])
  }
  let fence: string[] | null = null
  let para = ""
  const flush = () => {
    if (para) out.push(...wrapSegs(inline(para, DASH.text, code), width))
    para = ""
  }
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    if (fence) {
      if (raw.trim().startsWith("```")) {
        const box = `${DASH.muted} on ${DASH.panel}`
        out.push([[" ".repeat(width), box]])
        for (const l of fence) for (const piece of wrapSegs(plain(l || " "), width - 2)) out.push([["  " + piece.map((p) => p[0]).join("").padEnd(width - 2), box]])
        out.push([[" ".repeat(width), box]])
        fence = null
      } else fence.push(raw)
      continue
    }
    const line = raw.trimEnd()
    const bullet = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)
    if (!line.trim()) {
      flush()
      gap()
    } else if (line.trim().startsWith("```")) {
      flush()
      fence = []
    } else if (/^#{1,6}\s/.test(line)) {
      flush()
      gap()
      out.push(...wrapSegs(inline(line.replace(/^#+\s*/, ""), "bold #ffffff", code), width))
    } else if (bullet) {
      flush()
      const indent = Math.min(bullet[1]!.length, 4)
      const mark = /^\d/.test(bullet[2]!) ? bullet[2]!.replace(")", ".") : indent ? "◦" : "•"
      const margin = indent + cellLen(mark) + 1
      wrapSegs(inline(bullet[3]!, DASH.text, code), width - margin).forEach((l, n) =>
        out.push([[n ? " ".repeat(margin) : `${" ".repeat(indent)}${mark} `, DASH.faint], ...l]),
      )
    } else para = para ? `${para} ${line.trim()}` : line.trim()
  }
  flush()
  while (out.length && !out[0]!.length) out.shift()
  while (out.length && !out[out.length - 1]!.length) out.pop()
  return out
}

