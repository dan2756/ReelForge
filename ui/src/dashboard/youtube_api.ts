// Posting to YouTube through its own API, as the window shows and starts it. On the Publish tab, above Post…: one
// quiet line for the connection (apiLine), which is only its button until a client file was given. That button opens
// the connection's dialog (apiDialog): where it stands, the client file, Connect, Disconnect, and the two choices for
// posts to come. The YouTube row's own button opens the question before a post (apiPostDialog): exactly what will be
// sent, who can see it, and that this way of posting has never been run against YouTube itself.
//
// dashboard/youtube_api_tab.py sends the "youtube_api" view and writes its words; docs/YOUTUBE-API.md is the page for
// the person. Nothing here uploads by itself, and no press on a row does: an upload starts with your yes in the
// question, and only there. The sign-in is kept by the window's Python side while the window is open and never in a
// file, so every window connects before it can post.

import type { Frame } from "tui"
import { put } from "../kit/clip.ts"
import { button, buttonWidth, focus, focusId, placed, segs } from "../kit/control.ts"
import { textField } from "../kit/fields.ts"
import { dialogButtons, modal, modalRoom, scroller, toasts } from "../kit/panel.ts"
import { fit } from "../lib/fit.ts"
import { cellLen, type Action, type Parts, type Seg, type Segs } from "../lib/styled.ts"
import { DASH } from "../theme.ts"
import { dialogRoom, dialogState, gap, stack, wrapped, type Block } from "./posting.ts"
import type { ApiPostData, DashState } from "./state.ts"
import type { PostingRow, PostingView, YouTubeApiView } from "./types.ts"

type Hex = `#${string}`

/** The connection to YouTube's API, on the Publish tab: the row above Post…, which was empty. So the tab is no taller
 * with it, and everything that starts a post still shows in a window 30 rows tall. For a channel that never gave a
 * client file it is one quiet button at the row's end. With a client on file the row also says where the connection
 * stands, in the Python side's words (and, while a post is on offer on the YouTube row, how far this way of posting
 * is tested). Only where it can be used: with YouTube connected, and never in the demo. */
export function apiLine(frame: Frame, s: DashState, rows: PostingRow[], width: number): Block {
  const api = s.bridge.view<YouTubeApiView>("youtube_api")
  if (!api || s.init.demo || !rows.some((r) => r.key === "youtube")) return gap()
  const label = "YouTube API…"
  const bw = buttonWidth(label)
  const press = (x: number, y: number) => button(frame, "api-open", x + width - bw, y, label, () => s.set({ dialog: { kind: "youtube_api" } }), { variant: "ghost" })
  if (api.state === "off") return { rows: 1, draw: press }
  // Its first words always, then how far it is tested, then the rest piece by piece while there's room (the Python
  // side sends the line in pieces that each end on a whole word). A click on any of it opens the dialog, as the
  // button does.
  const open: Action = ["youtube_api"]
  const clickable = (seg: Seg): Seg => [seg[0], seg[1], open]
  const parts: Parts = [
    [api.line.slice(0, 1).map(clickable), 0],
    [api.words.caveat ? [[`  ${api.words.caveat}`, DASH.faint, open]] : [], 1],
    ...api.line.slice(1).map((seg, i): Parts[number] => [[clickable(seg)], 2 + i]),
  ]
  const room = width - bw - 1
  return {
    rows: 1,
    draw: (x, y) => {
      segs(frame, x, y, fit(parts, room), { width: room })
      press(x, y)
    },
  }
}

/** After the yes to a question before a post, once it has closed: the keyboard goes to the first button of the first
 * of these platforms' rows (its Cancel, while the post is under way), else to Post…. It went to nothing: the button
 * that opened the question had gone from the row, and the next Tab started again at the Caption box, ten stops away
 * from the row's new Cancel. The row's new buttons come with the Python side's next word about it, which can take a
 * moment on a busy computer: it looks again for up to two seconds, unless the keyboard has been moved meanwhile. */
export function focusRow(s: DashState, keys: string[]) {
  let tries = 0
  let was: string | null = null
  const look = () => {
    const f = s.frame
    if (!f || s.dialog || s.closed) return // (another profile's window has taken this one's place meanwhile)
    // moved by you: it stays where you put it (moved by tui, because the control that had it went from the row, it
    // looks on: that's what it's waiting for)
    if (was !== null && f.focused !== was && placed.has(was)) return
    was = f.focused
    const rows = s.bridge.view<PostingView>("posting")?.rows ?? []
    const ids = keys.flatMap((key) => rows.filter((r) => r.key === key).flatMap((r) => r.actions.map((a) => `post-${key}-${a}`)))
    const first = ids.find((id) => placed.has(focusId(id)))
    if (first) return focus(f, first)
    if (++tries < 20) return void setTimeout(look, 100)
    if (placed.has(focusId("post-go"))) focus(f, "post-go")
  }
  setTimeout(look, 120) // (after the dialog has handed the keyboard back, and the rows have drawn their new buttons)
}

/** One of a few, all in one row: ● marks the one picked, and a press (or Tab to one, then Enter) picks another. In a
 * row because these sit in a part of a dialog that scrolls in a short window: a list of them one under the other was
 * cut off there, and its arrows moved on to an option out of sight. Returns the column after them. */
function picks(frame: Frame, id: string, x: number, y: number, options: [string, string][], value: string, onChange: (key: string) => void): number {
  let col = x
  for (const [key, label] of options)
    col = button(frame, `${id}-${key || "none"}`, col, y, `${key === value ? "●" : "○"} ${label}`, () => onChange(key), { variant: key === value ? "default" : "ghost" }) + 1
  return col
}

// ---------------------------------------------------------------- the connection

const WIDTH = 96 // the connection's dialog
const CHOICE = 24 // columns for what each of the two choices is called, before its options

interface ApiDialogState {
  path: string
  bad: boolean // the file at that path wasn't taken
  why: string // why the last try at connecting couldn't start, in the Python side's words
  leaving: boolean // Disconnect was pressed: asking
  busy: boolean
  /** What the Python side said (which time, by its said_id) that something typed since has put away. By its words, a
   * second no from Google after a retry was put away too, as the first had been: it was said nowhere. */
  read: number
}
const connections = new WeakMap<object, ApiDialogState>()

/** YouTube's API: where the connection stands, and everything that changes it. With no client on file (or one Google
 * no longer knows), the box for the client file's path. With one, Connect (Google's consent page opens in your
 * browser, and the dialog says what it is waiting for), Disconnect, which asks first, and the two choices for posts
 * to come: who can see a new post, and the made-for-kids answer, which is "not answered" until you give one. Each
 * choice is kept as soon as it is picked. connect: it was opened by the YouTube row's Connect API button, and that
 * press was the ask: Google's page opens at once. */
export function apiDialog(frame: Frame, s: DashState, now: boolean | undefined, close: () => void) {
  const api = s.bridge.view<YouTubeApiView>("youtube_api")
  const [st, fresh] = dialogState(connections, s.dialog ?? {}, () => ({ path: "", bad: false, why: "", leaving: false, busy: false, read: -1 }))
  const redraw = () => s.frame?.redraw()
  // While this dialog is open, the Python side says in it how connecting and disconnecting went (the view's "said").
  // As pop-ups those came up over its Close button, and the first click there only put the pop-up away.
  const done = () => {
    s.bridge.send("youtube_api_dialog", false)
    close()
  }
  /** Connect: with the client file at this path, or ("") with the one on file. The answer is true when Google's page
   * is opening, and the view follows your answer on that page. When it can't start, the answer is the sentence that
   * says why, which is shown here. (true: this dialog says how it goes, so the Python side sends no pop-up to sit on
   * its buttons. In a window 24 rows tall the one for a file that wasn't taken covered Close for fifteen seconds.) */
  const connect = async (file: string) => {
    if (st.busy) return
    st.busy = true
    redraw()
    const asked = s.dialog
    const said = await s.bridge.ask<boolean | string>("youtube_api_connect", file, true)
    st.busy = false
    if (s.dialog !== asked || s.closed) return // (closed meanwhile: the keyboard stays where it is now)
    st.bad = Boolean(file) && said !== true
    st.why = typeof said === "string" ? said : ""
    redraw()
    if (said !== true) return
    // (What was typed stays in the box until the connection is made: after a no on Google's page, a path as long as
    // these are had to be pasted a second time.) Google's page is open: a second Enter doesn't open it again.
    if (s.frame && placed.has(focusId("api-close"))) focus(s.frame, "api-close")
  }
  if (fresh) {
    s.bridge.send("youtube_api_dialog", true)
    if (now && api?.state === "again" && !api.wants_file) void connect("")
  }
  if (!api) {
    modal(frame, "youtube-api", { title: "YOUTUBE API", width: WIDTH, rows: 3, onClose: done }, (inner) => {
      put(frame, inner.x, inner.y, "Looking at the connection…", { fg: DASH.muted as Hex })
      dialogButtons(frame, inner.x, inner.y + 2, [{ id: "api-close", label: "Close", onPress: done }])
    })
    if (fresh) focus(frame, "api-close")
    return
  }
  const waiting = api.state === "connecting"
  const on = api.state === "on"
  const said = api.said_id === st.read ? [] : api.said // what the Python side has to say, until something is typed
  const withFile = (typed = st.path) => {
    if (typed.trim()) void connect(typed)
    else {
      st.bad = true
      redraw()
    }
  }
  const kids = api.made_for_kids === null ? "" : api.made_for_kids ? "yes" : "no"
  // "Not answered" is there until you answer: an answer can be changed, and not taken back.
  const kidsOptions: [string, string][] = [...(api.made_for_kids === null ? ([["", "Not answered"]] as [string, string][]) : []), ["no", "No"], ["yes", "Yes"]]
  const room = modalRoom(WIDTH, frame.rect.columns)
  const choices = api.client && !api.wants_file // (a client Google no longer knows: the file first)
  const top: Block[] = [wrapped(frame, api.line, room)]
  if (waiting || (st.why && !api.wants_file)) top.push(wrapped(frame, [[waiting ? api.words.waiting : st.why, DASH.warn]], room, 1))
  else if (said.length && !api.wants_file) top.push(wrapped(frame, said, room, 1))
  const head = stack(top)
  // What scrolls, in a window too short for all of it, so that the box for the file, what it is for and the buttons
  // always show. (Two columns short of the dialog's: the scrollbar and a column of air beside it.)
  const inner = room - 2
  const body: Block[] = api.lines.map((l, i) => wrapped(frame, l, inner, i ? 0 : 1))
  if (choices) {
    body.push({ rows: 2, draw: (x, y) => put(frame, x, y + 1, "FOR POSTS TO COME", { fg: "#ffffff", bold: true }) })
    body.push({
      rows: 2,
      draw: (x, y) => {
        put(frame, x, y, "Who can see a new post", { fg: DASH.text as Hex })
        picks(frame, "api-privacy", x + CHOICE, y, api.privacies.map((p) => [p.key, p.label]), api.privacy, (key) => s.bridge.send("youtube_api_defaults", key, null))
        put(frame, x, y + 1, "Made for kids", { fg: DASH.text as Hex })
        picks(frame, "api-kids", x + CHOICE, y + 1, kidsOptions, kids, (key) => (key ? s.bridge.send("youtube_api_defaults", null, key === "yes") : undefined))
      },
    })
    body.push(wrapped(frame, [[api.words.start_as, DASH.muted]], inner, 1))
    body.push(wrapped(frame, [[api.words.kids, DASH.muted]], inner))
  }
  const scroll = stack(body)
  const foot: Block[] = []
  // (while Google's page is waiting, the box alone: what it is for was read on the way here, and with it the dialog's
  // buttons no longer fit in a window 24 rows tall)
  if (api.wants_file && !waiting) {
    // (why a file wasn't taken, or how what this dialog asked for went, in the place of what the box is for, until
    // something else is typed: under it there is no row to spare in a window 24 rows tall)
    const what = wrapped(frame, st.why ? [[st.why, DASH.warn]] : said.length ? said : [[api.words.file, DASH.muted]], room)
    foot.push({
      rows: 2 + what.rows,
      draw: (x, y) => {
        put(frame, x, y + 1, "CLIENT FILE", { fg: "#ffffff", bold: true })
        what.draw(x, y + 2)
      },
    })
  }
  if (api.wants_file) {
    // The box takes the room the button leaves and no more, whatever is in it: a real path is long (Google's own file
    // name alone is about 90 characters), and it pushed Connect with this file out of the dialog.
    const label = "Connect with this file"
    const bw = buttonWidth(label)
    foot.push({
      rows: 2,
      draw: (x, y) => {
        textField(frame, "api-file", { x, y: y + 1, columns: room - bw - 1, rows: 1 }, st.path, (v) => {
          st.path = v
          st.bad = false
          st.why = ""
          st.read = api.said_id
          redraw()
        }, { placeholder: "/path/to/client_secret_….json", onSubmit: (typed) => withFile(typed) })
        if (st.bad) put(frame, x, y + 1, "▎", { fg: DASH.bad as Hex })
        button(frame, "api-file-connect", x + room - bw, y + 1, label, () => withFile(), { variant: "primary", disabled: st.busy })
      },
    })
  }
  if (st.leaving) foot.push(wrapped(frame, [[api.words.leave, DASH.warn]], room, 1))
  foot.push({
    rows: 2,
    draw: (x, y) => {
      y += 1
      if (st.leaving) {
        // At the left, under their question, where nothing was to press: in a window as short as the dialog this row
        // doesn't move, and the red button came up under the right end of the first Disconnect. The second click of
        // a double click there disconnected before the question could be read.
        const after = button(frame, "api-keep", x, y, "Keep it", () => {
          st.leaving = false
          redraw()
        })
        button(frame, "api-drop", after + 1, y, "Disconnect", () => {
          st.leaving = false
          s.bridge.send("youtube_api_disconnect")
          redraw()
        }, { variant: "error" })
        return
      }
      // (not while Google's page is waiting: one thing at a time, and with it where the guide is no longer fits beside
      // the buttons in a window 80 columns wide)
      const list: [string, string, () => void, "primary" | "default", boolean][] = []
      if (api.client && !waiting)
        list.push(["api-disconnect", "Disconnect", () => {
          st.leaving = true
          focus(frame, "api-keep")
          redraw()
        }, "default", false])
      list.push(["api-close", "Close", done, "default", false])
      if (api.client && !on && !api.wants_file) list.push(["api-connect", waiting ? "Open Google's page again" : "Connect", () => void connect(""), "primary", st.busy])
      const span = list.reduce((n, b) => n + buttonWidth(b[1]) + 1, -1)
      put(frame, x, y, `Guide: ${api.docs}`, { fg: DASH.faint as Hex }, { x, y, columns: room - span - 1, rows: 1 })
      let bx = x + room - span
      for (const [id, label, press, variant, disabled] of list) bx = button(frame, id, bx, y, label, press, { variant, disabled }) + 1
    },
  })
  const tail = stack(foot)
  const scrollRows = Math.max(1, Math.min(scroll.rows, dialogRoom(frame) - head.rows - tail.rows))
  modal(frame, "youtube-api", { title: "YOUTUBE API", width: WIDTH, rows: head.rows + (scroll.rows ? scrollRows : 0) + tail.rows, onClose: done }, (box) => {
    head.draw(box.x, box.y)
    let y = box.y + head.rows
    if (scroll.rows) {
      scroller(frame, "api-body", { x: box.x, y, columns: box.columns, rows: scrollRows }, scroll.rows, (c) => scroll.draw(c.x, c.y))
      y += scrollRows
    }
    tail.draw(box.x, y)
  })
  // Close has the keyboard when the dialog opens, unless the box for the file does: an Enter still held from the
  // button that opened it closes it again. On Connect it opened Google's consent page.
  if (fresh) {
    if (api.wants_file && !waiting) {
      frame.focused = "api-file/field"
      frame.redraw()
    } else focus(frame, "api-close")
  }
}

// ---------------------------------------------------------------- the question before a post

export const STAYS_UP = 400 // ms the question stays after its yes was answered: longer than a double click takes

interface ApiQuestion {
  privacy: string
  busy: boolean
  sent: boolean // Post was pressed (a second Enter can come before the window has drawn again)
  gone: boolean
}
const apiQuestions = new WeakMap<object, ApiQuestion>()

/** The question before a post through YouTube's API: the video and its review, what happens after your yes, that this
 * way of posting has never been run against YouTube itself, then exactly what will be sent, a row for each thing,
 * with who can see it to choose for this one post, and what is left to YouTube Studio. A video that is up there
 * already is only posted again by the button that says so. Nothing is uploaded until Post, and the yes goes with
 * what the question showed (the video, the file it was, the made-for-kids answer): the Python side starts nothing
 * when that is no longer so. */
export function apiPostDialog(frame: Frame, s: DashState, data: ApiPostData, close: () => void) {
  const { info } = data
  const [st, fresh] = dialogState(apiQuestions, data, () => ({ privacy: info.send?.privacy ?? info.privacy, busy: false, sent: false, gone: false }))
  const redraw = () => s.frame?.redraw()
  // The question is about one video. When another is the picked one by now (this one was hidden or removed in another
  // window, or its file is gone), it closes: nothing it shows would be what Post uploads. (A yes that is on its way is
  // the Python side's to answer, and it says so.)
  const now = s.bridge.view<PostingView>("posting")
  if (info.video && now && now.video?.path !== info.video.path && !st.sent && !st.gone) {
    st.gone = true
    toasts.add({ title: "Nothing was started", body: `${info.video.name} isn't the picked video any more, so the question about it closed.`, severity: "warning", timeout: 10 })
    return close()
  }
  const ok = info.can_post && Boolean(info.video && info.send) && !st.busy
  const go = async () => {
    if (!ok || st.sent) return
    st.sent = true
    st.busy = true
    redraw()
    const asked = s.dialog
    // What it started, and why not when it didn't, come back as the YouTube row and as pop-ups.
    const shown = { video: info.video!.path, sha256: info.video!.sha256, made_for_kids: info.send!.made_for_kids }
    await s.bridge.ask("post_with_api", data.caption, data.tags, st.privacy, info.force, shown)
    // The answer comes at once, and the second click of a double click a moment later, on the same spot. The question
    // stays up for it: closed straight away, that click went to whatever is under the button on the Publish tab (Open
    // all 4 →, in a window 120 columns by 30 rows).
    await new Promise((resolve) => setTimeout(resolve, STAYS_UP))
    if (s.dialog !== asked || s.closed) return // (Esc closed it meanwhile, or the window went)
    close()
    focusRow(s, ["youtube"]) // the keyboard, to the row's new button
  }
  // Who can see it, in words: while the yes is on its way the choice can't be changed any more, and reads as it went.
  const who = info.privacies.find((p) => p.key === st.privacy)?.label
  const review: Segs = now?.review.line ?? (info.review ? [[info.review.line, DASH.muted]] : [])
  // What stops it, unless the review's own line above already says so. A video that is up there isn't stopped: it
  // says so, with what a post again means.
  const stuck = !info.can_post && info.why !== info.review?.line ? info.why : ""
  const again = info.force && info.blocked ? `${info.blocked.message} ${info.again}` : ""
  const labels = Math.max(0, ...info.fields.map((f) => cellLen(f.label))) + 2
  const room = modalRoom(100, frame.rect.columns)
  const top: Block[] = []
  if (info.video) top.push(wrapped(frame, [[info.video.name, "bold #ffffff"], [`  ${info.video.size}    `, DASH.muted], ...review], room))
  if (stuck || again) top.push(wrapped(frame, [[stuck || again, DASH.warn]], room, info.video ? 1 : 0))
  if (info.fields.length) {
    top.push(wrapped(frame, [[info.how, DASH.text]], room, 1))
    top.push(wrapped(frame, [[info.note, DASH.muted]], room))
    top.push(gap())
  }
  const head = stack(top)
  // exactly what will be sent, a row each: the part that scrolls (a column kept for its scrollbar, and one of air)
  const inner = room - 2
  const body: Block[] = info.fields.map((f) => {
    // who can see it: yours to choose for this one post, whatever posts start as
    const choose = f.key === "privacy" && ok
    const text = choose ? null : wrapped(frame, [[f.key === "privacy" ? (who ?? f.text) : f.text, DASH.text]], inner - labels)
    return {
      rows: text?.rows ?? 1,
      draw: (x: number, y: number) => {
        put(frame, x, y, f.label, { fg: DASH.faint as Hex })
        if (text) text.draw(x + labels, y)
        else picks(frame, "api-post-privacy", x + labels, y, info.privacies.map((p) => [p.key, p.label]), st.privacy, (key) => {
          st.privacy = key
          redraw()
        })
      },
    }
  })
  if (info.fields.length) body.push(wrapped(frame, [[info.left, DASH.faint]], inner, 1))
  const scroll = stack(body)
  const scrollRows = Math.max(0, Math.min(scroll.rows, dialogRoom(frame) - head.rows - 2))
  modal(frame, "api-post", { title: "POST TO YOUTUBE THROUGH ITS API", width: 100, rows: head.rows + scrollRows + 2, onClose: close }, (box) => {
    head.draw(box.x, box.y)
    let y = box.y + head.rows
    if (scrollRows) scroller(frame, "api-post-body", { x: box.x, y, columns: box.columns, rows: scrollRows }, scroll.rows, (c) => scroll.draw(c.x, c.y))
    y += scrollRows
    // Cancel has the keyboard when the question opens: an Enter still held from the row's button closes it.
    dialogButtons(frame, box.x, y + 1, [
      { id: "api-post-cancel", label: info.can_post ? "Cancel" : "Close", onPress: close },
      { id: "api-post-start", label: st.busy ? "Starting…" : info.force ? "Post it again" : "Post to YouTube", variant: "primary", disabled: !ok, onPress: () => void go() },
    ])
  })
  if (fresh) focus(frame, "api-post-cancel")
}
