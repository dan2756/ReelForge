// The window's own dialogs: how ReelForge works, typing in stats, removing a video, which video a post is, making an
// account (or the channel's Gmail), disconnecting one, logging ReelForge's browser out of one, and the stats from
// before a handle changed. Each keeps its buttons (and a box to type in) in view: in a window too short for all of it,
// its words scroll above them.

import type { Frame, Rect } from "tui"
import { put } from "../kit/clip.ts"
import { button, segs, type Variant } from "../kit/control.ts"
import { radio, textField } from "../kit/fields.ts"
import { optionList } from "../kit/lists.ts"
import { dialogButtons, modal, modalRoom, scroller } from "../kit/panel.ts"
import { wrapped, wrappedRows } from "../kit/prose.ts"
import { cellLen, truncate, type Segs } from "../lib/styled.ts"
import { DASH } from "../theme.ts"
import { PUBLISH_KEY, type DashState, type EpisodeData, type LogData, type SignupData } from "./state.ts"

type Hex = `#${string}`

interface Choice {
  id: string
  label: string
  onPress: () => void
  variant?: Variant
  disabled?: boolean
}

/** Rows the body of a dialog can have in this window (its title, its padding and the window's edge take the rest). */
const roomRows = (frame: Frame) => Math.max(4, frame.rect.rows - 6)

/** Columns a dialog's words get, a column kept free beside the scrollbar. */
const roomColumns = (frame: Frame, width: number) => modalRoom(width, frame.rect.columns) - 1

/** The first time a dialog is drawn: the keyboard goes to the control that should have it (tui gives it to the first
 * one drawn, which isn't always it). */
const opened = new WeakSet<object>()
function autoFocus(frame: Frame, data: object, id: string) {
  if (opened.has(data)) return
  opened.add(data)
  frame.focused = id
  frame.redraw()
}

/** The buttons at a dialog's foot, after a row of space. */
function foot(frame: Frame, inner: Rect, list: Choice[]) {
  dialogButtons(frame, inner.x, inner.y + inner.rows - 1, list)
}

/** A question: what the Python side says about it, then its buttons (the first has the keyboard: Cancel, where one
 * is). */
function question(frame: Frame, id: string, title: string, note: Segs, close: () => void, list: Choice[]) {
  const words = wrappedRows(note, roomColumns(frame, 100))
  const rows = Math.min(words + 2, roomRows(frame))
  modal(frame, id, { title, width: 100, rows, onClose: close }, (inner) => {
    scroller(frame, `${id}:note`, { ...inner, rows: rows - 2 }, words, (c) => wrapped(frame, c.x, c.y, c.columns, note))
    foot(frame, inner, list)
  })
}

// ---------------------------------------------------------------- help

/** How ReelForge works: the tabs first, in the order they sit along the top, each with the number that opens it, then
 * Publish (the green button at the right) with its key, then the rest, and the keys. */
export function helpDialog(frame: Frame, s: DashState, close: () => void) {
  const place = (tab: string) => (s.order as string[]).indexOf(tab) // -1 for Publish: it isn't along the top
  const rank = (tab: string) => (place(tab) < 0 ? s.order.length : place(tab))
  const key = (tab: string) => (place(tab) < 0 ? PUBLISH_KEY : String(place(tab) + 1))
  const topics = s.init.help.map((topic, i) => ({ topic, rank: topic[2] ? rank(topic[2]) : s.order.length + 1 + i })).sort((a, b) => a.rank - b.rank)
  const width = roomColumns(frame, 100)
  const keyW = Math.max(0, ...s.init.keys.map(([k]) => cellLen(k))) + 4
  // each row as it's drawn
  const out: Segs[] = []
  for (const { topic } of topics) {
    const [title, text, tab] = topic
    out.push([[tab ? `${title} (${key(tab)})` : title, `bold ${DASH.text}`]])
    for (const line of wrapRows(text, width)) out.push([[line, DASH.muted]])
    out.push([])
  }
  out.push([["Keys", `bold ${DASH.text}`]])
  for (const [k, what] of s.init.keys) {
    // each key in a column as wide as the longest, what it does wrapping beside it
    wrapRows(what, width - keyW).forEach((line, i) => out.push([[i ? " ".repeat(keyW) : `  ${k}`.padEnd(keyW), `bold ${DASH.text}`], [line, DASH.muted]]))
  }
  out.push([["Everything else is a button on the page it applies to.", DASH.muted]])
  const shown = Math.min(out.length, 30, roomRows(frame) - 2)
  modal(frame, "help", { title: "HOW REELFORGE WORKS", width: 100, rows: shown + 2, onClose: close }, (inner) => {
    scroller(frame, "help:topics", { ...inner, rows: shown }, out.length, (c) => {
      out.forEach((line, i) => segs(frame, c.x, c.y + i, line, { width: c.columns }))
    })
    foot(frame, inner, [{ id: "help-close", label: "Close", variant: "primary", onPress: close }])
  })
}

/** Plain text in rows of at most `width` columns, broken at spaces. */
function wrapRows(text: string, width: number): string[] {
  const out: string[] = []
  let line = ""
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word
    if (cellLen(next) <= width || !line) line = next
    else {
      out.push(line)
      line = word
    }
  }
  out.push(line)
  return out.flatMap((l) => (cellLen(l) <= width ? [l] : chop(l, width)))
}

function chop(text: string, width: number): string[] {
  const out: string[] = []
  let rest = text
  while (cellLen(rest) > width) {
    const head = truncate([[rest]], Math.max(1, width))[0]?.[0] || [...rest][0]!
    out.push(head)
    rest = rest.slice(head.length)
  }
  return [...out, rest]
}

// ---------------------------------------------------------------- typing in stats

interface Typed {
  platform: string
  followers: string
  views: Record<string, string>
  problem: string
}
const typing = new WeakMap<LogData, Typed>()

/** The numbers saved last for a platform, in its boxes. */
function filled(data: LogData, key: string, problem = ""): Typed {
  const last = data.last[key]
  return {
    platform: key,
    followers: last?.followers === null || last?.followers === undefined ? "" : String(last.followers),
    views: Object.fromEntries(data.episodes.map((e) => [String(e.id), last?.views[String(e.id)] !== undefined ? String(last.views[String(e.id)]) : ""])),
    problem,
  }
}

const BOX = 18 // a number's box, at the right of its row

/** Type in numbers for platforms ReelForge can't read itself (Instagram and X before logging in). */
export function logDialog(frame: Frame, s: DashState, data: LogData, close: () => void) {
  let t = typing.get(data)
  if (!t) typing.set(data, (t = filled(data, data.start)))
  const now = t
  const change = (patch: Partial<Typed>) => {
    typing.set(data, { ...(typing.get(data) ?? now), ...patch })
    s.set({})
  }
  const save = async () => {
    const v = typing.get(data) ?? now
    const asked = s.dialog
    let error: string | null
    try {
      error = await s.bridge.call<string | null>("save_logged_stats", v.platform, v.followers, v.views)
    } catch (e) {
      if (s.dialog === asked && !s.closed) s.bridge.failed(e) // nothing was saved: the dialog stays, with what was typed
      return
    }
    if (s.dialog !== asked || s.closed) return // (closed meanwhile: the answer is about a dialog that's gone)
    if (error) change({ problem: error })
    else close()
  }
  const width = roomColumns(frame, 100)
  // What's wrong with what was typed, where the hint is: under the list it took a row from the list, and in a window
  // 24 rows tall the box with the wrong number went out of sight. It is red, as everywhere; a number lower than the
  // one saved is not wrong, it is asked about: amber, and Save again is the answer.
  const said: Segs = now.problem
    ? [[now.problem, now.problem.includes("Press Save again") ? DASH.warn : DASH.bad]]
    : [["Copy the numbers from the app. Blank fields are skipped; 3400 and 12K both work. Enter saves.", DASH.muted]]
  const saidRows = wrappedRows(said, width)
  const head = data.platforms.length + 1 + saidRows + 1 + 1 + 1 + 1 // the platforms, the hint, Followers, the list's heading
  const fixed = head + 2
  // as tall as its rows, up to ten of them, and in a short window it gives way first
  const listRows = Math.max(Math.min(data.episodes.length, 10, roomRows(frame) - fixed), data.episodes.length ? 1 : 0)
  const rows = Math.min(fixed + listRows, roomRows(frame))
  modal(frame, "log", { title: "TYPE IN STATS", width: 100, rows, onClose: close }, (inner) => {
    let y = radio(
      frame,
      "ls-platform",
      inner.x,
      inner.y,
      inner.columns,
      data.platforms.map((p) => ({ key: p.key, label: p.name })),
      now.platform,
      (key) => change(filled(data, key)),
    )
    y = wrapped(frame, inner.x, y + 1, width, said) + 1
    autoFocus(frame, data, "ls-followers/field")
    put(frame, inner.x, y, "Followers", { fg: DASH.text as Hex, bold: true })
    numberBox(frame, "ls-followers", inner, y, now.followers, "followers", (v) => change({ followers: v }), save)
    y += 2
    if (data.episodes.length) put(frame, inner.x, y, "VIEWS PER VIDEO", { fg: DASH.muted as Hex, bold: true })
    else put(frame, inner.x, y, "Videos show up here once you've uploaded them from the Publish tab.", { fg: DASH.muted as Hex }, inner)
    y += 1
    scroller(frame, "log:videos", { ...inner, y, rows: listRows }, data.episodes.length, (c) => {
      data.episodes.forEach((e, i) => {
        const row = c.y + i
        put(frame, c.x, row, e.title, { fg: DASH.text as Hex }, { x: c.x, y: row, columns: c.columns - BOX - 2, rows: 1 })
        numberBox(frame, `ls-ep-${e.id}`, c, row, now.views[String(e.id)] ?? "", "views", (v) => change({ views: { ...(typing.get(data) ?? now).views, [String(e.id)]: v } }), save)
      })
    })
    foot(frame, inner, [
      { id: "ls-cancel", label: "Cancel", onPress: close },
      { id: "ls-save", label: "Save", variant: "primary", onPress: () => void save() },
    ])
  })
}

/** A box for a number at the right of its row; Enter in it saves. */
function numberBox(frame: Frame, id: string, row: Rect, y: number, value: string, placeholder: string, onChange: (v: string) => void, save: () => Promise<void>) {
  textField(frame, id, { x: row.x + row.columns - BOX, y, columns: BOX, rows: 1 }, value, onChange, { placeholder, label: placeholder, onSubmit: () => void save() })
}

// ---------------------------------------------------------------- a video's questions

/** What to do with a video in the Publish list: move it to the Recycle Bin (or Trash), or hide it from the list. */
export function removeDialog(frame: Frame, s: DashState, data: { path: string; note: Segs; bin: string }, close: () => void) {
  const choose = (choice: string) => {
    close()
    s.bridge.send("remove_video", data.path, choice)
  }
  question(frame, "remove", "REMOVE VIDEO", data.note, close, [
    { id: "rm-cancel", label: "Cancel", onPress: close },
    { id: "rm-hide", label: "Hide from list", onPress: () => choose("hide") },
    { id: "rm-recycle", label: `Move to ${data.bin}`, variant: "error", onPress: () => choose("recycle") },
  ])
}

const picked = new WeakMap<EpisodeData, string | null>()

/** Which video a post is: one of your episodes, or not one of your videos. The list has the keyboard: the arrows move,
 * Enter picks. */
export function episodeDialog(frame: Frame, s: DashState, data: EpisodeData, close: () => void) {
  if (!picked.has(data)) picked.set(data, data.current ?? data.options[0]?.id ?? null)
  const selected = picked.get(data) ?? null
  const choose = (id: string) => {
    close()
    s.bridge.send("set_episode", data.key, id)
  }
  const width = roomColumns(frame, 100)
  const words = wrappedRows(data.note, width)
  const lines = data.options.reduce((n, o) => n + o.lines.length, 0)
  // in a window too short for the whole list it gives way first (it scrolls by itself), before what's said above it
  const listRows = Math.max(Math.min(lines, 16, roomRows(frame) - words - 3), Math.min(3, lines))
  const rows = Math.min(words + 1 + listRows + 2, roomRows(frame))
  modal(frame, "episode", { title: "WHICH VIDEO IS THIS?", width: 100, rows, onClose: close }, (inner) => {
    const said = Math.max(1, rows - 3 - listRows)
    scroller(frame, "episode:note", { ...inner, rows: said }, words, (c) => wrapped(frame, c.x, c.y, c.columns, data.note))
    autoFocus(frame, data, "episode-choices/face")
    optionList(frame, "episode-choices", { ...inner, y: inner.y + said + 1, rows: Math.min(listRows, inner.rows - said - 3) }, data.options, {
      selected,
      cursor: true,
      onSelect: (id) => {
        picked.set(data, id)
        s.set({})
      },
      onActivate: choose,
    })
    foot(frame, inner, [
      { id: "ep-cancel", label: "Cancel", onPress: close },
      { id: "ep-pick", label: "This one", variant: "primary", disabled: !selected, onPress: () => selected && choose(selected) },
    ])
  })
}

// ---------------------------------------------------------------- making an account

interface Signing {
  opened: string // what opened, said under the button: a private window, for a second channel
  handle: string
  problem: string
}
const signing = new WeakMap<SignupData, Signing>()

/** Making an account you don't have yet (or the channel's Gmail): a few steps, a button that opens the platform's own
 * sign-up page in your usual browser (a private window of it for a second channel, so the other one stays logged in),
 * and a box for the @handle you end up with, which Connect connects. ReelForge never makes the account, fills in a
 * form or sees a password. */
export function signupDialog(frame: Frame, s: DashState, data: SignupData, close: () => void) {
  let st = signing.get(data)
  if (!st) signing.set(data, (st = { opened: "", handle: s.handles[data.key] ?? "", problem: "" }))
  const now = st
  const change = (patch: Partial<Signing>) => {
    signing.set(data, { ...(signing.get(data) ?? now), ...patch })
    s.set({})
  }
  const open = async () => {
    const asked = s.dialog
    let said: string | null
    try {
      said = await s.bridge.call<string | null>("open_signup", data.key)
    } catch (e) {
      if (s.dialog === asked && !s.closed) s.bridge.failed(e) // nothing opened, so nothing here says it did
      return
    }
    if (s.dialog !== asked || s.closed) return // (closed meanwhile: the keyboard stays where it is now)
    change({ opened: said || "Opened in your browser. Come back here when you're done." })
    if (s.frame) s.frame.focused = data.account ? "su-handle/field" : "su-done/face"
  }
  const done = (typed = (signing.get(data) ?? now).handle) => {
    if (!data.account) return close()
    if (!typed.trim()) return change({ problem: "Type your new @handle first." })
    close()
    void s.connect(data.key, typed)
  }
  // The reason and the steps, as many rows as they wrap to. In a window too short for the whole dialog (three of the
  // four are a row taller than a window 24 rows tall takes) they scroll, and the button, the box for the handle and
  // the dialog's own buttons keep their rows.
  const width = roomColumns(frame, 84)
  const stepRows = data.steps.map((step) => wrapRows(step, width - 4))
  const words = wrapRows(data.why, width).length + 1 + stepRows.reduce((n, r) => n + r.length, 0)
  const openedRows = now.opened ? wrappedRows([[`✓ ${now.opened}`, ""]], width - 4) : 0
  const fixed = 2 + openedRows + (data.account ? 3 + (now.problem ? 1 : 0) : 0) + 2
  const shown = Math.max(1, Math.min(words, roomRows(frame) - fixed))
  modal(frame, "signup", { title: data.title, width: 84, rows: shown + fixed, onClose: close }, (inner) => {
    scroller(frame, "signup:steps", { ...inner, rows: shown }, words, (c) => {
      let y = wrapped(frame, c.x, c.y, c.columns, [[data.why, DASH.muted]]) + 1
      stepRows.forEach((rows, i) => {
        put(frame, c.x, y, `${i + 1}.`.padStart(3), { fg: DASH.text as Hex, bold: true })
        for (const line of rows) put(frame, c.x + 4, y++, line, { fg: DASH.text as Hex })
      })
    })
    let y = inner.y + shown + 1
    button(frame, "su-open", inner.x + 4, y, data.button, () => void open(), { variant: "primary" })
    y += 1
    if (now.opened) y = wrapped(frame, inner.x + 4, y, width - 4, [[`✓ ${now.opened}`, DASH.good]])
    if (data.account) {
      put(frame, inner.x, y + 1, "Your @handle", { fg: DASH.text as Hex, bold: true })
      textField(frame, "su-handle", { x: inner.x, y: y + 2, columns: Math.min(inner.columns, 40), rows: 1 }, now.handle, (v) => change({ handle: v }), {
        placeholder: "@yourname",
        label: "Your @handle",
        onSubmit: (v) => done(v),
      })
      if (now.problem) put(frame, inner.x, y + 3, now.problem, { fg: DASH.bad as Hex }, inner)
    }
    foot(frame, inner, [
      { id: "su-cancel", label: "Cancel", onPress: close },
      { id: "su-done", label: data.account ? "Connect" : "Done", variant: data.account ? "primary" : "default", onPress: () => done() },
    ])
  })
}

// ---------------------------------------------------------------- an account's questions

/** Are you sure? Disconnecting a platform hides it everywhere in ReelForge and stops its reads; its stats stay. While
 * ReelForge's own browser is logged in to it (Instagram, X), that log-in stays too unless you pick Disconnect and log
 * out. */
export function disconnectDialog(frame: Frame, s: DashState, data: { key: string; title: string; note: Segs; logged_in?: boolean }, close: () => void) {
  const go = (logout: boolean) => {
    close()
    s.bridge.send("disconnect", data.key, logout)
  }
  question(frame, "disconnect", data.title, data.note, close, [
    { id: "dc-cancel", label: "Cancel", onPress: close },
    ...(data.logged_in ? [{ id: "disconnect-logout", label: "Disconnect and log out", variant: "error" as const, onPress: () => go(true) }] : []),
    { id: "disconnect", label: "Disconnect", variant: "error", onPress: () => go(false) },
  ])
}

/** Are you sure? Logging ReelForge's own browser out of a platform removes the log-in it keeps on this computer. The
 * platform stays connected with its stats, and isn't read again until you log in. */
export function logoutDialog(frame: Frame, s: DashState, data: { key: string; title: string; note: Segs; button: string }, close: () => void) {
  question(frame, "logout", data.title, data.note, close, [
    { id: "lo-cancel", label: "Cancel", onPress: close },
    {
      id: "logout",
      label: data.button,
      variant: "error",
      onPress: () => {
        close()
        s.bridge.send("logout", data.key)
      },
    },
  ])
}

/** A platform whose stats were read under another @handle before: keep those stats (the account was renamed), or
 * forget them (a typo, or someone else's account). Forgetting removes readings and videos, after a copy of the stats
 * database is saved, so it's the red button and Cancel has the keyboard. */
export function handleChangeDialog(frame: Frame, s: DashState, data: { key: string; title: string; note: Segs; forget: string; keep: string }, close: () => void) {
  const send = (what: string) => {
    close()
    s.bridge.send(what, data.key)
  }
  question(frame, "handle-change", data.title, data.note, close, [
    { id: "hc-cancel", label: "Cancel", onPress: close },
    { id: "hc-keep", label: data.keep, onPress: () => send("keep_handle_stats") },
    { id: "hc-forget", label: data.forget, variant: "error", onPress: () => send("forget_handle_stats") },
  ])
}
