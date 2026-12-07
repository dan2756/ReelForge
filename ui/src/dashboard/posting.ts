// Posting with the browser extension, as the window shows and starts it. On the Publish tab: where the picked video's
// post stands on each platform, with what can be done about it, and Post…, which asks first (postDialog: each
// platform's exact text, its account, what stops it) and then hands the posts to the extension through a page in your
// browser. The extension itself (extensionDialog: its state, the browsers it's connected in, connecting and
// disconnecting one, the steps that set it up); its line on the Accounts tab is accounts.ts's. YouTube's own API, a
// second way to post there, is youtube_api.ts: its line sits above Post…, and its buttons on the YouTube row are drawn
// here like any other row's.
//
// dashboard/posting_tab.py sends the "posting" and "extension" views and writes their words. Nothing here posts by
// itself: a post starts with your press in the question, and ends at the platform's own Post button. The question's
// "Stop before the Post button" switch, off, is one of three things the extension wants before it presses that
// button: Press Post for me on in its own settings, and your yes for that post in the browser, are the other two.
// The extension is optional, and everything on the Publish tab's By hand rows works without it.

import type { Frame, Key } from "tui"
import { fillRect, put } from "../kit/clip.ts"
import { button, buttonWidth, control, focus, isPress, segs, type ButtonOptions } from "../kit/control.ts"
import { toggle } from "../kit/fields.ts"
import { dialogButtons, modal, modalRoom, scrollOffset, scroller, scrollTo, toasts } from "../kit/panel.ts"
import { fit } from "../lib/fit.ts"
import { cellLen, lines as splitLines, plain, segsLen, type Parts, type Segs } from "../lib/styled.ts"
import { DASH } from "../theme.ts"
import type { DashState, PostData } from "./state.ts"
import type { ExtensionInstall, ExtensionView, FilesView, PlatformInfo, PostInfoPlatform, PostingRow, PostingView } from "./types.ts"
import { apiLine, focusRow, STAYS_UP } from "./youtube_api.ts"

type Hex = `#${string}`

// ---------------------------------------------------------------- laying out a part of a page

/** A part of a page laid out for its width: how many rows it takes, and what draws it from a cell. A page adds its
 * parts' rows up before it draws them, so a part that scrolls knows how tall it is. */
export interface Block {
  rows: number
  draw: (x: number, y: number) => void
}

/** Parts one under another. */
export function stack(parts: Block[]): Block {
  return {
    rows: parts.reduce((n, p) => n + p.rows, 0),
    draw: (x, y) => {
      let row = y
      for (const p of parts) {
        p.draw(x, row)
        row += p.rows
      }
    },
  }
}

/** Empty rows. */
export const gap = (rows = 1): Block => ({ rows, draw: () => {} })

/** Styled text wrapped at its spaces to `width` columns, a line of segments for each row. A word longer than a row is
 * broken inside, so every letter is kept; its newlines start new rows. */
export function wrapSegs(list: Segs, width: number): Segs[] {
  const room = Math.max(1, width)
  const out: Segs[] = []
  for (const line of splitLines(list)) {
    const chars = [...plain(line)]
    let start = 0
    let used = 0
    let space = -1 // the last space on this row
    for (let i = 0; i < chars.length; i++) {
      const w = cellLen(chars[i]!)
      if (used + w > room && i > start) {
        if (chars[i] === " ") {
          out.push(cut(line, start, i))
          start = i + 1
          used = 0
          space = -1
          continue
        }
        if (space > start) {
          out.push(cut(line, start, space))
          start = space + 1
        } else {
          out.push(cut(line, start, i))
          start = i
        }
        used = cellLen(chars.slice(start, i).join(""))
        space = -1
      }
      if (chars[i] === " ") space = i
      used += w
    }
    out.push(cut(line, start, chars.length))
  }
  return out
}

/** Characters a..b of a line of styled text (counted as characters, not as UTF-16). */
function cut(line: Segs, a: number, b: number): Segs {
  const out: Segs = []
  let at = 0
  for (const s of line) {
    const chars = [...s[0]]
    const from = Math.max(a, at)
    const to = Math.min(b, at + chars.length)
    if (to > from) out.push([chars.slice(from - at, to - at).join(""), s[1], s[2]])
    at += chars.length
  }
  return out
}

/** Styled text wrapped to `width`, as a part of a page. */
export function wrapped(frame: Frame, list: Segs, width: number, top = 0): Block {
  const rows = wrapSegs(list, width)
  return { rows: rows.length + top, draw: (x, y) => rows.forEach((l, i) => segs(frame, x, y + top + i, l, { width })) }
}

/** Where things `widths` wide go, left to right with `space` between, onto a new row where a row of `room` columns is
 * full: [row, column from the left] for each, and the rows they take. */
export function flow(widths: number[], room: number, space = 1): { at: [number, number][]; rows: number } {
  const at: [number, number][] = []
  let row = 0
  let x = 0
  for (const w of widths) {
    if (x > 0 && x + w > room) {
      row++
      x = 0
    }
    at.push([row, x])
    x += w + space
  }
  return { at, rows: widths.length ? row + 1 : 0 }
}

/** A heading's segments from the Python side, whose "bold" is the window's bold white. */
export function bright(list: Segs | undefined): Segs {
  return (list ?? []).map((sg) => (sg[1] === "bold" ? [sg[0], "bold #ffffff", sg[2]] : sg))
}

/** What a dialog keeps while it's open, by the dialog it is (a new one starts afresh). */
export function dialogState<T extends object>(map: WeakMap<object, T>, key: object, make: () => T): [T, boolean] {
  let st = map.get(key)
  const fresh = !st
  if (!st) map.set(key, (st = make()))
  return [st, fresh]
}

/** Rows a dialog's body can have in this window before the dialog scrolls (its title, padding and the window's edge
 * round it). */
export const dialogRoom = (frame: Frame) => Math.max(4, frame.rect.rows - 6)

/** A line from the Python side as parts for a narrow place: its first piece always, the rest while there's room. Every
 * piece opens the extension's dialog when clicked. */
function foldable(line: Segs): Parts {
  return line.map((seg, i) => [[[seg[0], seg[1], ["extension"]]], i ? 1 : 0])
}

/** Whether this window can hand a post to the extension now, as far as the extension goes: one is connected and of
 * this ReelForge's version, and this window is listening for it. */
const reachable = (ext: ExtensionView | undefined) => Boolean(ext && (ext.state === "on" || ext.state === "waiting") && !ext.problem)

const HINT_BUTTONS = 24 // columns Set it up and Hide take beside the hint, with the gaps
const DOUBLE_CLICK = 450 // ms: a second press this soon after the first is the second click of a double click
const NEXT_ROW = 250 // ms: ... and a press on the next row of the screen this soon is that click too, slipped a row
/** The clock a double click is told by (not the one on the wall, which can be set back). A test sets it, so that its
 * two clicks are as far apart as it says however slowly its machine draws. */
export const pressClock = { now: () => performance.now() }

/** Where a press was: the cell a click was on (none: the keyboard). */
type Cell = { x: number; y: number } | undefined
const cellOf = (key: Key): Cell => (key.name === "mouse" && key.mouse ? { x: key.mouse.x, y: key.mouse.y } : undefined)

/** What the POST block keeps, for as long as its window lasts. asking: the question is being put together (a new
 * video is read once first). last: the rows at the last press on one, when that was, and the cell the pointer pressed
 * at. */
const own = (s: DashState) => s.keep("post-block", () => ({ asking: false, last: { shown: "", at: -DOUBLE_CLICK } as { shown: string; at: number; cell?: Cell } }))

// ---------------------------------------------------------------- POST, on the Publish tab

/** POST, on the Publish tab: the picked video's review, a row for each connected platform, the line for YouTube's own
 * API (youtube_api.ts: one quiet button until it is set up), then Post… with the extension's state beside it, and
 * while the extension isn't set up one line that says it exists. */
export function postBlock(frame: Frame, s: DashState, width: number): Block {
  const kept = own(s)
  const v = s.bridge.view<PostingView>("posting")
  const ext = s.bridge.view<ExtensionView>("extension")
  const files = s.bridge.view<FilesView>("files")
  const demo = s.init.demo
  const picked = Boolean(v?.video)
  // A window that isn't listening for the extension matters once a browser is connected: until then it's one more
  // line in the extension's dialog, not a warning for someone who posts by hand.
  const problem = ext && ext.state !== "off" ? ext.problem : ""
  // Post explains the set-up, in place of the question, while only the extension is in the way: none connected, one
  // that needs an update, or a window that isn't listening for it.
  const setup = Boolean(v && picked && !demo && (v.setup || (v.can_post && problem)))
  const enabled = Boolean(v && picked && !kept.asking && (v.can_post || setup || demo))
  const press = () => {
    if (setup) return s.set({ dialog: { kind: "extension", from: "post" } })
    kept.asking = true
    s.frame?.redraw()
    void s.openPost().finally(() => {
      kept.asking = false
      s.frame?.redraw()
    })
  }
  const nothing = files && !files.items.length ? plain(files.empty?.[0]) || "No videos yet." : (v?.why ?? "")
  const head: Segs = !v ? [["Looking at this video…", DASH.muted]] : picked ? v.review.line : [[nothing, DASH.muted]]
  // Beside the button: why it can't be pressed (unless a line above already says so: the review's own, or the one for
  // a channel with no platform connected), why this window can't reach the extension, or how the extension is.
  const stuck = v && picked && !demo && !v.can_post && !v.setup && v.rows.length && !plain(v.review.line).includes(v.why) ? v.why : ""
  const rows = v?.rows ?? []
  const nameWidth = Math.max(0, ...rows.map((r) => cellLen(r.name))) + 2
  // The second click of a double click. A press moves its post on, and the buttons with it, in the same place: Cancel
  // becomes Try again, and It's posted comes up where It didn't post was. A row whose words get shorter takes one line
  // where it took two, and the rows under it move up: another platform's button is under the pointer. That second
  // click was a press of whatever had come up: a post just called off started again, or one that never went up
  // written down as posted. So a press on a row that comes straight after another, on the same spot, does nothing
  // when anything about the rows changed in between. (On the same spot: a press somewhere else that soon is one you
  // meant, Cancel on one row and then on the next, and it does what it says.)
  const shown = JSON.stringify([head, rows.map((r) => [r.key, r.line, r.actions, Boolean(r.api?.force)])])
  const pressRow = (row: PostingRow, action: string, cell: Cell) => {
    const now = pressClock.now()
    const was = kept.last
    const since = now - was.at
    // (A cell to either side is still the same spot: the hand moves a little between the two clicks. So is the row
    // above or below, with the pointer at a row's edge, for as long as no one takes to move on to the next row.)
    const dx = cell && was.cell ? Math.abs(cell.x - was.cell.x) : 0
    const dy = cell && was.cell ? Math.abs(cell.y - was.cell.y) : 0
    const sameSpot = cell && was.cell ? dx <= 1 && (dy === 0 || (dy === 1 && since < NEXT_ROW)) : !cell && !was.cell
    if (since >= 0 && since < DOUBLE_CLICK && was.shown !== shown && sameSpot) return
    kept.last = { shown, at: now, cell }
    s.postAction(row, action)
  }
  const parts: Block[] = []
  // POST and the review's line, its words wrapping beside the heading
  const headRows = wrapSegs(head, Math.max(width - 6, 1))
  parts.push({
    rows: headRows.length,
    draw: (x, y) => {
      put(frame, x, y, "POST", { fg: "#ffffff", bold: true })
      headRows.forEach((l, i) => segs(frame, x + 6, y + i, l, { width: width - 6 }))
    },
  })
  for (const row of rows) parts.push(postRow(frame, row, v!.labels, nameWidth, width - nameWidth, (action, cell) => pressRow(row, action, cell)))
  if (v && picked && !rows.length) {
    // no platform connected: why, and the way to the Accounts tab
    const label = "Open Accounts"
    const why = wrapSegs([[v.why, DASH.muted]], Math.max(1, width - buttonWidth(label) - 2))
    parts.push({
      rows: why.length,
      draw: (x, y) => {
        why.forEach((l, i) => segs(frame, x, y + i, l))
        button(frame, "post-accounts", x + Math.max(...why.map(segsLen)) + 2, y, label, () => s.setTab("accounts"))
      },
    })
  }
  // (the row above Post…: empty, as it was, unless this channel can post through YouTube's API)
  parts.push(apiLine(frame, s, rows, width))
  // Post…, with how the extension is beside it. Its line folds to its first words beside the button. Where even those
  // don't fit, they wrap, and only they: the browser's name and when it was last seen are in the extension's dialog,
  // and wrapped here whole they took six rows and pushed BY HAND off a window 100 columns by 30.
  const line = v?.extension.line ?? []
  const browsers = Boolean(v && v.extension.state !== "off" && !problem)
  const postW = buttonWidth("Post…")
  const browsersW = buttonWidth("Browsers…")
  const room = Math.max(1, width - postW - 2 - (browsers ? browsersW + 2 : 0))
  const fits = segsLen(line.slice(0, 1)) <= room
  const said = stuck || problem || !fits ? wrapSegs(stuck || problem ? [[stuck || problem, DASH.warn]] : line.slice(0, 1), room) : null
  parts.push({
    rows: Math.max(1, said?.length ?? 1),
    draw: (x, y) => {
      button(frame, "post-go", x, y, "Post…", press, { variant: "primary", disabled: !enabled })
      if (said) said.forEach((l, i) => segs(frame, x + postW + 2, y + i, l, { width: room }))
      else segs(frame, x + postW + 2, y, fit(foldable(line), room), { width: room })
      // the extension's dialog, for the keyboard too (its line is a click away already)
      if (browsers) button(frame, "ext-browsers", x + width - browsersW, y, "Browsers…", () => s.set({ dialog: { kind: "extension" } }), { variant: "ghost" })
    },
  })
  if (ext && ext.state === "off" && !ext.hint_dismissed && !demo) {
    // its words only while the part that always shows fits beside the buttons: half a sentence says nothing
    const words = Math.min(...ext.hint.filter(([, rank]) => !rank).map(([t]) => segsLen(t))) <= width - HINT_BUTTONS
    const setupW = buttonWidth("Set it up")
    const hideW = buttonWidth("Hide")
    parts.push({
      rows: 1,
      draw: (x, y) => {
        let bx = x
        if (words) {
          segs(frame, x, y, fit(ext.hint, width - HINT_BUTTONS), { width: width - HINT_BUTTONS })
          bx = x + width - setupW - 1 - hideW
        }
        bx = button(frame, "ext-setup", bx, y, "Set it up", () => s.set({ dialog: { kind: "extension" } })) + 1
        button(frame, "ext-hide", bx, y, "Hide", () => s.bridge.send("dismiss_extension_hint"), { variant: "ghost" })
      },
    })
  }
  return stack(parts)
}

/** One platform: its name, where its post stands in the Python side's words, and a button for each thing that can be
 * done about it: at the end of the line while it all fits in one (room: the columns after the name), else under the
 * words, which then wrap under themselves. A button says its words (labels), never an action's own name: one the
 * Python side sent no words for isn't drawn. On a row whose video is up on YouTube while this window is connected to
 * YouTube's API (row.api.force), one more button asks about posting it there again that way. press: what a press of
 * one does (postBlock's, which knows the second click of a double click). */
function postRow(frame: Frame, row: PostingRow, labels: Record<string, string>, nameWidth: number, room: number, press: (action: string, at: Cell) => void): Block {
  const actions = [...row.actions, ...(row.api?.force ? ["post_api_again"] : [])].filter((a) => labels[a])
  const widths = actions.map((a) => buttonWidth(labels[a]!))
  const buttons = widths.reduce((n, w) => n + w + 1, 0) // each with the gap before it
  const beside = segsLen(row.line) + buttons <= room
  const words = beside ? [row.line] : wrapSegs(row.line, room)
  // (under the words they go on under themselves where the row is too narrow for all of them: a posted YouTube row
  // has three, and the third was cut off in a window 100 columns wide)
  const placed = beside ? null : flow(widths, room)
  const draw = (x: number, y: number) => {
    put(frame, x, y, row.name, { fg: row.color as Hex, bold: true }, { x, y, columns: nameWidth, rows: 1 })
    const at = x + nameWidth
    words.forEach((l, i) => segs(frame, at, y + i, l, { width: beside ? room - buttons : room }))
    actions.forEach((action, i) => {
      const [r, c] = placed ? placed.at[i]! : [0, room - buttons + 1 + widths.slice(0, i).reduce((n, w) => n + w + 1, 0)]
      button(frame, `post-${row.key}-${action}`, at + c, y + (placed ? words.length : 0) + r, labels[action]!, (key) => press(action, cellOf(key)))
    })
  }
  return { rows: beside ? 1 : words.length + (placed?.rows ?? 0), draw }
}

// ---------------------------------------------------------------- the question before a post

/** Whether a platform can be ticked: nothing stops it, or it is up there already and can be posted again. */
const tickable = (p: PostInfoPlatform) => !p.blocked || p.again
/** Why a platform can't go, with how to post there again all the same where that can be asked for. Nothing when it's
 * what stops every platform (said): the dialog says that once, above them. */
const inTheWay = (p: PostInfoPlatform, said: string[]) =>
  p.blocked && !said.includes(p.blocked.message) ? p.blocked.message + (p.again ? " Tick it to post there again." : "") : ""
const TICK = 3 // columns for a platform's tick box, and the indent of what's under it
const labelWidth = (platforms: PostInfoPlatform[]) => Math.max(0, ...platforms.flatMap((p) => p.fields.map((f) => cellLen(f.label)))) + 2

interface PostQuestion {
  ticked: string[]
  stop: boolean
  busy: boolean
  /** Start was pressed (a second Enter can come before the window has drawn again). */
  sent: boolean
  cursor: number
  gone: boolean
}
const questions = new WeakMap<object, PostQuestion>()

/** Post…: the video and its review, what happens next in a sentence, then each platform with its tick box, its account
 * and the exact text for each of its boxes (or why it can't go). Start hands the ticked ones to the extension, through
 * a page ReelForge opens in your browser. Nothing is posted here: the extension fills in each upload page and stops,
 * unless you flip the switch here and also say yes on that page (the sentence under the video says which it is). */
export function postDialog(frame: Frame, s: DashState, data: PostData, close: () => void) {
  const { info, only } = data
  const [st, fresh] = dialogState(questions, data, () => ({
    ticked: info.platforms.filter((p) => (only ? only.includes(p.key) && tickable(p) : !p.blocked)).map((p) => p.key),
    stop: true,
    busy: false,
    sent: false,
    cursor: Math.max(info.platforms.findIndex(tickable), 0),
    gone: false,
  }))
  const redraw = () => s.frame?.redraw()
  // The question is about one video. The Python side picks another by itself when this one leaves the list (hidden or
  // removed in another window, or its file is gone): the question then goes, since nothing it shows would be what
  // Start posts. (A yes that is on its way is the Python side's to answer, and it says so.)
  const now = s.bridge.view<PostingView>("posting")
  if (now && now.video?.path !== info.video.path && !st.sent && !st.gone) {
    st.gone = true
    toasts.add({ title: "Nothing was started", body: `${info.video.name} isn't the picked video any more, so the question about it closed.`, severity: "warning", timeout: 10 })
    return close()
  }
  const chosen = info.platforms.filter((p) => st.ticked.includes(p.key))
  const mayPress = chosen.some((p) => p.press) // only then is there anything to switch
  const ok = info.can_post && chosen.length > 0 && !st.busy
  const go = async () => {
    if (!ok || st.sent) return
    st.sent = true
    st.busy = true
    redraw()
    // What it started and what it refused come back as the rows on the tab and as pop-ups. The video goes with the
    // yes: the Python side starts nothing when another one is picked by now.
    const asked = s.dialog
    await s.bridge.ask("post_with_extension", chosen.map((p) => p.key), data.caption, data.tags, st.stop || !mayPress, chosen.filter((p) => p.again).map((p) => p.key), info.video.path, info.video.sha256)
    // The answer comes as soon as the posts are handed over, and the second click of a double click a moment later,
    // on the same spot. The question stays up for it, as YouTube's API question does: closed straight away, that
    // click went to whatever is under Start on the Publish tab (a row's Cancel, or Open all 4 →).
    await new Promise((resolve) => setTimeout(resolve, STAYS_UP))
    if (s.dialog !== asked || s.closed) return // (Esc closed it meanwhile, or the window went)
    close()
    focusRow(s, chosen.map((p) => p.key))
  }
  const review = now?.review.line ?? [[info.review.line, DASH.muted]]
  const count = `${chosen.length} post${chosen.length === 1 ? "" : "s"}`
  const room = modalRoom(100, frame.rect.columns)
  const said = [info.why, info.review.line] // what stops the whole post isn't repeated under each platform
  // what's above the platforms and under them, which always shows
  const top: Block[] = [wrapped(frame, [[info.video.name, "bold #ffffff"], [`  ${info.video.size}    `, DASH.muted], ...review], room)]
  if (!(info.can_post || info.why === info.review.line || info.review.state === "demo")) top.push(wrapped(frame, [[info.why, DASH.warn]], room, 1))
  top.push(wrapped(frame, [[mayPress && !st.stop ? info.how_press : info.how, DASH.text]], room, 1))
  top.push(wrapped(frame, [[info.note, DASH.muted]], room))
  top.push(gap())
  const head = stack(top)
  const foot = (mayPress ? 2 : 0) + 2
  // the platforms, which scroll in a window too short for them all (a column kept for the scrollbar)
  const list = ticks(frame, s, info.platforms, st, said, room - 1)
  const listRows = Math.max(1, Math.min(list.rows, dialogRoom(frame) - head.rows - foot))
  modal(frame, "post", { title: "POST THIS VIDEO", width: 100, rows: head.rows + listRows + foot, onClose: close }, (inner) => {
    head.draw(inner.x, inner.y)
    const view = { x: inner.x, y: inner.y + head.rows, columns: inner.columns, rows: listRows }
    list.keep(view.rows)
    scroller(frame, "post-ticks", view, list.rows, (c) => list.draw(c.x, c.y))
    let y = view.y + listRows
    if (mayPress) {
      const label = "Stop before the Post button"
      put(frame, inner.x, y + 1, label, { fg: DASH.text as Hex })
      toggle(frame, "post-stop", inner.x + cellLen(label) + 2, y + 1, st.stop, (v) => {
        st.stop = v
        redraw()
      })
      y += 2
    }
    // Cancel has the keyboard when the question opens, as in every dialog whose yes can't be taken back: an Enter
    // still held from pressing Post… closes it, where on Start it began every ticked post before a word was read.
    dialogButtons(frame, inner.x, y + 1, [
      { id: "post-cancel", label: info.can_post ? "Cancel" : "Close", onPress: close },
      { id: "post-start", label: st.busy ? "Opening your browser…" : chosen.length ? `Start ${count}` : "Start", variant: "primary", disabled: !ok, onPress: () => void go() },
    ])
  })
  if (fresh) focus(frame, "post-cancel")
}

/** The platforms in the question, one stop for the keyboard: Up and Down move (the list keeps the one moved to in
 * view), Space or Enter (or a click) ticks. A platform that can't go has no box to tick and says why; one the video is
 * already up on starts unticked. keep: the rows the list is shown in, before it's drawn. */
function ticks(frame: Frame, s: DashState, platforms: PostInfoPlatform[], st: PostQuestion, said: string[], room: number): Block & { keep: (shown: number) => void } {
  const nameWidth = Math.max(0, ...platforms.map((p) => cellLen(p.name))) + 2
  const labels = labelWidth(platforms)
  const blocks = platforms.map((p) => {
    const why = inTheWay(p, said)
    const whyRows = why ? wrapSegs([[why, DASH.warn]], room - TICK) : []
    const fields = p.fields.map((f) => [f.label, wrapSegs([[f.text, ""]], room - TICK - labels)] as const)
    return { p, whyRows, fields, rows: 1 + whyRows.length + fields.reduce((n, [, l]) => n + l.length, 0) }
  })
  const tops: number[] = []
  let total = 0
  for (const b of blocks) {
    tops.push(total)
    total += b.rows
  }
  let shown = total
  const redraw = () => s.frame?.redraw()
  const move = (to: number) => {
    st.cursor = to
    const top = tops[to] ?? 0
    const bottom = top + (blocks[to]?.rows ?? 1)
    const offset = scrollOffset("post-ticks")
    if (top < offset) scrollTo("post-ticks", top)
    else if (bottom > offset + shown) scrollTo("post-ticks", Math.min(top, bottom - shown))
    redraw()
  }
  const toggleOne = (p: PostInfoPlatform | undefined) => {
    if (!p || !tickable(p)) return
    st.ticked = st.ticked.includes(p.key) ? st.ticked.filter((k) => k !== p.key) : [...st.ticked, p.key]
    redraw()
  }
  return {
    rows: total,
    keep: (n) => {
      shown = n
    },
    draw: (x, y) => {
      if (!platforms.length) return
      control(
        frame,
        "post-platforms",
        { x, y, columns: room, rows: total },
        {
          keys: (key) => {
            const n = platforms.length
            if (key.name === "up") move((st.cursor - 1 + n) % n)
            else if (key.name === "down") move((st.cursor + 1) % n)
            else if (isPress(key)) toggleOne(platforms[st.cursor])
            else return false
            return true
          },
          mouse: (key) => {
            if (!isPress(key) || !key.mouse) return false
            const i = tops.findIndex((t, j) => key.mouse!.y - y >= t && key.mouse!.y - y < t + blocks[j]!.rows)
            if (i < 0) return false
            st.cursor = i
            toggleOne(platforms[i])
            return true
          },
        },
        (focused) => {
          blocks.forEach((b, i) => {
            const { p } = b
            const on = st.ticked.includes(p.key)
            const row = y + tops[i]!
            const bg = focused && i === st.cursor ? (DASH.cursor as Hex) : undefined
            if (bg) fillRect(frame, { x, y: row, columns: room, rows: 1 }, { bg })
            put(frame, x, row, on ? "✓ " : tickable(p) ? "○ " : "– ", { fg: (on ? DASH.good : DASH.faint) as Hex, bold: true, bg })
            put(frame, x + TICK, row, p.name, { fg: p.color as Hex, bold: true, bg })
            put(frame, x + TICK + nameWidth, row, p.handle, { fg: DASH.muted as Hex, bg }, { x, y: row, columns: room, rows: 1 })
            let r = row + 1
            for (const l of b.whyRows) segs(frame, x + TICK, r++, l)
            for (const [label, text] of b.fields) {
              put(frame, x + TICK, r, label, { fg: DASH.faint as Hex })
              for (const l of text) segs(frame, x + TICK + labels, r++, l, { base: on ? DASH.text : DASH.muted })
            }
          })
        },
      )
    },
  }
}

// ---------------------------------------------------------------- the extension itself

const WIDTH = 96 // the extension's dialog
const STEP = 4 // columns for a step's number

interface ExtensionDialogState {
  leaving: string | null // the browser Disconnect was pressed for
  waiting: boolean // the page that connects a browser was opened
  shown: string // what Show the extension folder did, said here
  before: string[]
}
const extensionDialogs = new WeakMap<object, ExtensionDialogState>()

/** The browser extension: how it is, what it is (and why this window isn't listening for it, when it isn't), the
 * browsers it's connected in, each with what it was last seen signed in to and Disconnect (which asks first), and
 * while none is connected the steps that set it up. Connect a browser opens ReelForge's page in your browser, where the
 * extension connects by itself; the dialog shows it as soon as it has. from "post": Post was pressed without it, so the
 * platforms' by-hand buttons are here too, and Post… once it's connected. */
export function extensionDialog(frame: Frame, s: DashState, from: "post" | undefined, close: () => void) {
  const ext = s.bridge.view<ExtensionView>("extension")
  const [st, fresh] = dialogState(extensionDialogs, s.dialog ?? {}, () => ({ leaving: null, waiting: false, shown: "", before: pairsOf(ext) }))
  const redraw = () => s.frame?.redraw()
  if (!ext) {
    modal(frame, "extension", { title: "BROWSER EXTENSION", width: WIDTH, rows: 3, onClose: close }, (inner) => {
      put(frame, inner.x, inner.y, "Looking for the extension…", { fg: DASH.muted as Hex })
      dialogButtons(frame, inner.x, inner.y + 2, [{ id: "ext-close", label: "Close", onPress: close }])
    })
    if (fresh) focus(frame, "ext-close")
    return
  }
  // Each connected browser with when it connected. One that connects again keeps its place in the list and gets a new
  // time, so this, not how many there are, says that the page that opened has connected a browser.
  const pairs = pairsOf(ext)
  if (pairs.some((p) => !st.before.includes(p))) st.waiting = false // it connected
  st.before = pairs
  const pair = async () => {
    st.shown = ""
    if (await s.bridge.ask<boolean>("pair_extension")) st.waiting = true
    redraw()
  }
  // (true: this dialog says what happened. As a pop-up it sat on this dialog's buttons for fifteen seconds, Connect a
  // browser among them, which is the next thing to press.)
  const showFolder = async () => {
    st.shown = (await s.bridge.ask<string | null>("extension_folder", true)) || ""
    redraw()
  }
  const ps = s.bridge.view<{ platforms: PlatformInfo[] }>("platforms")?.platforms ?? s.init.platforms
  // Under a browser's name: what it was last seen signed in to, or the question once Disconnect is pressed for it.
  const under = (b: ExtensionInstall) => (st.leaving === b.install ? `Disconnect ${b.name}? It can't take posts from ReelForge until you connect it again.` : b.signed)
  const room = modalRoom(WIDTH, frame.rect.columns)
  const top: Block[] = [wrapped(frame, ext.line, room)]
  if (st.waiting)
    // (said here and not in a pop-up, which sat on this dialog's buttons)
    top.push(wrapped(frame, [["● Waiting for your browser: the page that opened connects it by itself. No extension in that browser yet? The page says how to add it.", DASH.warn]], room))
  else if (st.shown) top.push(wrapped(frame, [[`The extension's folder: ${st.shown}`, DASH.muted]], room))
  const head = stack(top)
  // What it is, then its browsers or its steps: the part that scrolls, in a window too short for all of it, so the
  // buttons under it always show. (A column kept for its scrollbar.)
  const inner = room - 1
  const body: Block[] = ext.lines.map((l, i) => wrapped(frame, l, inner, i ? 0 : 1))
  body.push({ rows: 2, draw: (x, y) => put(frame, x, y + 1, ext.installs.length ? "CONNECTED BROWSERS" : "SET IT UP, ONCE", { fg: "#ffffff", bold: true }) })
  ext.installs.forEach((b, i) => body.push(browserRow(frame, s, st, b, i, inner, under(b))))
  if (ext.installs.length) body.push(wrapped(frame, [[ext.signed_note, DASH.faint]], inner))
  else
    ext.steps.forEach((step, i) => {
      const text = wrapSegs([[step, DASH.text]], inner - STEP)
      body.push({
        rows: text.length,
        draw: (x, y) => {
          put(frame, x, y, `${i + 1}.`.padStart(3), { fg: "#ffffff", bold: true })
          text.forEach((l, k) => segs(frame, x + STEP, y + k, l))
        },
      })
    })
  const scroll = stack(body)
  // Or by hand, from here: the platform's own flow, as its button on the tab does it.
  const byHand = from === "post" && !reachable(ext) && ps.length
  const lead = "Or post by hand now: "
  const hands = byHand ? flow([cellLen(lead) - 1, ...ps.map((p) => buttonWidth(`${p.name} →`))], room) : null
  // the buttons: Connect and Show the folder at the left, Post… and Close at the right (under them where they don't fit)
  const left: [string, string, () => void, ButtonOptions][] = [
    ["ext-pair", ext.installs.length ? "Connect another browser" : "Connect a browser", () => void pair(), { variant: reachable(ext) ? "default" : "primary" }],
    ["ext-folder", "Show the extension folder", () => void showFolder(), {}],
  ]
  const right: [string, string, () => void, ButtonOptions][] = [
    ...(from === "post" && reachable(ext) ? ([["ext-post", "Post…", () => void s.openPost(), { variant: "primary" }]] as [string, string, () => void, ButtonOptions][]) : []),
    ["ext-close", "Close", close, {}],
  ]
  const span = (list: typeof left) => list.reduce((n, b) => n + buttonWidth(b[1]) + 1, -1)
  const oneRow = span(left) + 2 + span(right) <= room
  const footRows = (hands ? 1 + hands.rows : 0) + 1 + (oneRow ? 1 : 2)
  const scrollRows = Math.max(1, Math.min(scroll.rows, dialogRoom(frame) - head.rows - footRows))
  modal(frame, "extension", { title: "BROWSER EXTENSION", width: WIDTH, rows: head.rows + scrollRows + footRows, onClose: close }, (box) => {
    head.draw(box.x, box.y)
    let y = box.y + head.rows
    scroller(frame, "ext-body", { x: box.x, y, columns: box.columns, rows: scrollRows }, scroll.rows, (c) => scroll.draw(c.x, c.y))
    y += scrollRows
    if (hands) {
      y += 1
      put(frame, box.x, y, lead, { fg: DASH.muted as Hex })
      ps.forEach((p, i) => {
        const [r, c] = hands.at[i + 1]!
        button(frame, `ext-hand-${p.key}`, box.x + c, y + r, `${p.name} →`, () => s.bridge.send("open_upload", p.key, s.caption, s.tags), { accent: p.color })
      })
      y += hands.rows
    }
    y += 1
    let x = box.x
    for (const [id, label, press, o] of left) x = button(frame, id, x, y, label, press, o) + 1
    if (!oneRow) y += 1
    x = box.x + box.columns - span(right)
    for (const [id, label, press, o] of right) x = button(frame, id, x, y, label, press, o) + 1
  })
  if (fresh) focus(frame, !reachable(ext) ? "ext-pair" : from === "post" ? "ext-post" : "ext-close")
}

/** Each connected browser with when it connected. */
const pairsOf = (ext: ExtensionView | undefined) => (ext?.installs ?? []).map((b) => `${b.install} ${b.paired}`)

/** A connected browser: in parts, so that what doesn't fit beside its button is left out whole (its name always, then
 * that it needs an update, then its version and when it was seen: as one line it was cut against the button, "needs
 * a▐ Disconnect ▌", in a window 80 columns wide), Disconnect at the right, and under its name what it was last seen
 * signed in to, or the question Disconnect asks. */
function browserRow(frame: Frame, s: DashState, st: ExtensionDialogState, b: ExtensionInstall, i: number, room: number, under: string): Block {
  const asking = st.leaving === b.install
  const drop = buttonWidth("Disconnect")
  const keepW = 14
  const buttons = asking ? drop + 1 + keepW : drop
  const parts: Parts = [
    [[["● ", b.old ? DASH.bad : b.on ? DASH.good : DASH.warn], [b.name, `bold ${DASH.text}`]], 0],
    [[[`   ${b.version ? `v${b.version} · ` : ""}${b.seen === "never" ? "not heard from yet" : `seen ${b.seen}`}`, DASH.muted]], 2],
    ...(b.old ? ([[[[" · needs an update", DASH.bad]], 1]] as Parts) : []),
  ]
  const text = wrapSegs([[under, asking ? DASH.warn : DASH.muted]], room - 2)
  const redraw = () => s.frame?.redraw()
  return {
    rows: 1 + text.length,
    draw: (x, y) => {
      segs(frame, x, y, fit(parts, room - buttons - 1), { width: room - buttons - 1 })
      const bx = x + room - buttons
      if (asking) {
        // Keep it comes up where Disconnect was, as wide as it, and the red button beside it. In that place the red one
        // took the second click of a double click on Disconnect, and the browser was disconnected before the question
        // under its name could be read.
        button(frame, `ext-drop-${i}`, bx, y, "Disconnect", () => {
          st.leaving = null
          s.bridge.send("unpair_extension", b.install)
          redraw()
        }, { variant: "error" })
        button(frame, `ext-keep-${i}`, bx + drop + 1, y, "Keep it", () => {
          st.leaving = null
          redraw()
        }, { width: keepW })
      } else
        button(frame, `ext-disconnect-${i}`, bx, y, "Disconnect", () => {
          st.leaving = b.install
          focus(frame, `ext-keep-${i}`)
          redraw()
        })
      text.forEach((l, k) => segs(frame, x + 2, y + 1 + k, l))
    },
  }
}
