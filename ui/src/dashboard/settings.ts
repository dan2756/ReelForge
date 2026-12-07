// The Settings tab: this channel's answers from first-time setup and the FAQ side by side (one under the other in a
// narrow window), the order of the tabs along the top, what ReelForge set up on this computer (with the Background
// refresh switch, and ReelForge's own folder with Open and Move…) and Restart, your profiles (Delete beside each one this
// window can delete, Restore beside each one deleted), and the danger zone across the bottom: factory reset and
// uninstall, each behind a dialog where you type the channel's name. None of them deletes anything: what they clear
// goes to a backup or the Recycle Bin (Trash). dashboard/settings_tab.py sends the "settings" view and does the work
// (with studio/reset.py and studio/move.py, and dashboard/service.py and studio/profiles.py for the profiles);
// dashboard/faq.py writes the FAQ, and dashboard/tabs.py keeps the tab order.

import type { Frame, Key, Rect } from "tui"
import { clip, fillRect, put } from "../kit/clip.ts"
import { button, buttonWidth, control, focusId, hovered, isPress, segs } from "../kit/control.ts"
import { textField, toggle } from "../kit/fields.ts"
import { markdownLines, wrapSegs, wrapStyled } from "../kit/markdown.ts"
import { dialogButtons, heading, modal, modalRoom, panel, reading, scroller, scrollTo } from "../kit/panel.ts"
import { cellLen, type Segs } from "../lib/styled.ts"
import { DASH, mix } from "../theme.ts"
import { PUBLISH_KEY, TAB_NAMES, type DashState, type Tab } from "./state.ts"

type Hex = `#${string}`

export interface ComputerRow {
  key: string
  label: string
  on: boolean
  value: string
  button: string
  switch?: boolean // a switch in place of the button: Background refresh, where this window can change it
  problem?: boolean // Background refresh: its value starts with what went wrong (the hourly job's last read, the daily backup)
  move?: string // ReelForge's folder: Move… beside its Open button, when it isn't in a folder of its own and can go there
}

/** A question and its answer (a little Markdown). */
export interface FaqItem {
  q: string
  a: string
}

export interface SettingsView {
  name: string
  onboarded: boolean
  rows: [string, string][]
  faq: FaqItem[]
  computer: ComputerRow[] | null // null while it's being looked up
  demo: boolean
  bin: string
  several: boolean
  profiles: ProfilesSettings
}

/** The Profiles panel (dashboard/service.py profiles_settings): every profile, then the deleted ones kept in backups. */
export interface ProfilesSettings {
  rows: { key: string; number: number; name: string; current: boolean; main: boolean; deletable: boolean; note: string }[]
  deleted: DeletedProfile[]
}

export interface DeletedProfile {
  id: string // its backup's folder name
  name: string
  when: string // "deleted today at 4:05 PM"
  size: string // "" until it's added up
  where: string // its backup, from the ReelForge folder
}

export interface ResetData {
  note: Segs
  word: string
}

export interface UninstallData {
  note: Segs
  word: string
  bin: string
  keep_to: string
  videos: number
  videos_size: string
  channels: string[]
}

/** The Move dialog (dashboard/settings_tab.py move_info): from where to where and what follows, or why it can't. */
export interface MoveData {
  note: Segs
  to: string
  problem: string // why it can't move ("" when it can)
}

/** Narrower than this, the FAQ goes under the channel's answers instead of beside them. */
const SIDE_BY_SIDE = 110
const DANGER = DASH.bad
const RESTART = "Restart"

/** What's typed matches the name to type: any case, spaces squeezed (studio/reset.py matches). */
export function typedMatches(typed: string, word: string): boolean {
  const norm = (t: string) => t.split(/\s+/).filter(Boolean).join(" ").toLowerCase()
  return norm(typed) !== "" && norm(typed) === norm(word)
}

/** What the tab keeps between frames, for each window: the FAQ's open answer and highlighted question, the tab picked
 * (and the one held by the pointer) in Tab order, and this computer's rows with the switches just pressed. */
interface Local {
  open: number | null
  cursor: number
  reveal: boolean // bring the highlighted question into view
  faqHad: boolean // the FAQ had the keyboard in the last frame
  picked: Tab | null
  pressed: Tab | null // a tab the pointer went down on: a drag moves it
  held: Tab | null // ... once it's being dragged
  before: string // the order when it went down
  places: Map<Tab, Rect>
  shown: ComputerRow[] | null // the rows as they were, while they're looked up again (after a change)
  flipped: Record<string, boolean> // switches just pressed, until the rows say how it went
  flippedOn: ComputerRow[] | null // the rows they were pressed on
  offset: number // how far the tab is scrolled
}

const locals = new WeakMap<DashState, Local>()

function local(s: DashState): Local {
  let l = locals.get(s)
  if (!l) {
    l = { open: null, cursor: 0, reveal: false, faqHad: false, picked: null, pressed: null, held: null, before: "", places: new Map(), shown: null, flipped: {}, flippedOn: null, offset: 0 }
    locals.set(s, l)
  }
  return l
}

const since = new WeakMap<DashState, number>()

/** A part of the tab: the rows it takes at the width it was laid out for, and what draws it there. */
interface Part {
  rows: number
  draw: (rect: Rect) => void
}

export function settings(frame: Frame, rect: Rect, s: DashState) {
  const v = s.bridge.view<SettingsView>("settings")
  if (!v) {
    if (!since.has(s)) since.set(s, frame.time)
    return reading(frame, { ...rect, x: rect.x + 1, y: rect.y + 1 }, "your settings", since.get(s)!)
  }
  const l = local(s)
  if (v.computer) {
    l.shown = v.computer
    if (v.computer !== l.flippedOn) l.flipped = {}
  }
  // laid out at the view's width, and again a column narrower when it's taller than the view (its scrollbar's)
  let layout = parts(frame, s, v, l, rect.columns, rect)
  if (layout.total > rect.rows) layout = parts(frame, s, v, l, rect.columns - 1, rect)
  scroller(frame, "tab:settings", rect, layout.total, (c) => {
    l.offset = rect.y - c.y
    let y = c.y
    for (const row of layout.rows) {
      const tall = Math.max(...row.map((p) => p.part.rows))
      for (const p of row) p.part.draw({ x: c.x + p.x, y, columns: p.columns, rows: tall })
      y += tall + 1
    }
    // a tab held by the pointer: the drag goes on anywhere over the tab
    if (l.pressed) dragCatcher(frame, s, l, rect)
  })
}

/** The tab's parts, row by row (the channel and the FAQ side by side when it's wide enough), at `width`. */
function parts(frame: Frame, s: DashState, v: SettingsView, l: Local, width: number, view: Rect) {
  const rows: { x: number; columns: number; part: Part }[][] = []
  if (width >= SIDE_BY_SIDE) {
    const half = Math.floor((width - 1) / 2)
    rows.push([
      { x: 0, columns: half, part: channel(frame, s, v, half) },
      { x: half + 1, columns: width - half - 1, part: faq(frame, l, v.faq, width - half - 1, view) },
    ])
  } else {
    rows.push([{ x: 0, columns: width, part: channel(frame, s, v, width) }])
    rows.push([{ x: 0, columns: width, part: faq(frame, l, v.faq, width, view) }])
  }
  for (const part of [tabOrder(frame, s, l, width), computer(frame, s, v, l, width), profilesPanel(frame, s, v, width), dangerZone(frame, s, v, width)])
    rows.push([{ x: 0, columns: width, part }])
  const total = rows.reduce((n, row) => n + Math.max(...row.map((p) => p.part.rows)) + 1, 0) - 1
  return { rows, total }
}

/** A pop-up from this window (not the Python side). */
function say(s: DashState, title: string, body: string, severity = "info") {
  s.bridge.emit("toast", { title, body, severity, timeout: 5 })
}

// ---------------------------------------------------------------- the channel

/** This channel's answers, the button that asks first-time setup's questions again, and (once it's set up) the one
 * that copies the prompt that starts your AI on it. */
function channel(frame: Frame, s: DashState, v: SettingsView, width: number): Part {
  const inner = width - 4
  const labelW = Math.max(...v.rows.map(([label]) => cellLen(label)), 8) + 3
  const body: Segs[] = v.onboarded
    ? v.rows.flatMap(([label, value]) =>
        wrapSegs([[value, DASH.text]], Math.max(8, inner - labelW)).map((line, i): Segs => [[(i ? "" : label).padEnd(labelW), DASH.muted], ...line]),
      )
    : wrapSegs([["This channel isn't set up yet: first-time setup asks a few questions about it and writes your AI's notes.", DASH.muted]], inner)
  const change = v.onboarded ? "Change your answers" : "Set it up"
  const copy = v.onboarded ? "Copy prompt for your AI" : ""
  const together = !copy || buttonWidth(change) + 1 + buttonWidth(copy) <= inner
  const rows = 2 + body.length + 1 + (together ? 1 : 3) + 2
  return {
    rows,
    draw: (rect) =>
      panel(frame, rect, {}, (r) => {
        heading(frame, r.x, r.y, "THIS CHANNEL", v.name, r.columns)
        body.forEach((line, i) => segs(frame, r.x, r.y + 2 + i, line, { width: r.columns }))
        const y = r.y + 2 + body.length + 1
        const press = () => {
          if (v.demo) return say(s, "Demo mode", "Nothing is changed in the demo.")
          s.nav.onboard("settings", "settings")
        }
        const after = button(frame, "settings-change", r.x, y, change, press, { variant: "primary" })
        if (copy) button(frame, "settings-prompt", together ? after + 1 : r.x, together ? y : y + 2, copy, () => s.bridge.send("copy_ai_prompt"))
      }),
  }
}

// ---------------------------------------------------------------- the FAQ

/** The FAQ: a question a row, its answer opening under it (one at a time). A click opens or closes one; with the
 * keyboard (Tab), the arrows move and Enter or Space opens. */
function faq(frame: Frame, l: Local, items: FaqItem[], width: number, view: Rect): Part {
  const inner = width - 4
  const questions = items.map((item) => wrapSegs([[item.q, ""]], Math.max(4, inner - 2)))
  const answer = l.open !== null && items[l.open] ? markdownLines(items[l.open]!.a, Math.max(8, inner - 3)) : []
  const heights = questions.map((q, i) => q.length + (i === l.open ? answer.length + 2 : 0))
  const listRows = heights.reduce((a, b) => a + b, 0)
  const toggle = (i: number) => {
    l.open = l.open === i ? null : i
  }
  return {
    rows: 2 + listRows + 2,
    draw: (rect) =>
      panel(frame, rect, {}, (r) => {
        heading(frame, r.x, r.y, "FAQ", "click a question for its answer", r.columns)
        const top = r.y + 2
        const tops: number[] = []
        let y = top
        for (const h of heights) {
          tops.push(y)
          y += h
        }
        const at = (row: number) => tops.findIndex((t, i) => row >= t && row < t + questions[i]!.length)
        const n = items.length
        control(
          frame,
          "settings-faq",
          { x: r.x, y: top, columns: r.columns, rows: Math.max(1, listRows) },
          {
            focusable: n > 0,
            label: "FAQ",
            keys: (key: Key) => {
              if (key.name === "up" || key.name === "down") {
                l.cursor = (l.cursor + (key.name === "up" ? -1 : 1) + n) % n
                l.reveal = true
              } else if (isPress(key)) toggle(l.cursor)
              else return false
              return true
            },
            mouse: (key: Key) => {
              if (!isPress(key) || !key.mouse) return false
              const i = at(key.mouse.y)
              if (i < 0) return false
              l.cursor = i
              toggle(i)
              return true
            },
          },
          (focused) => {
            if (focused && !l.faqHad) l.reveal = true // it just got the keyboard: show where it is
            l.faqHad = focused
            items.forEach((_item, i) => {
              const shown = l.open === i
              const here = focused && l.cursor === i
              const q = questions[i]!
              const qRect = { x: r.x, y: tops[i]!, columns: r.columns, rows: q.length }
              const hover = hovered(frame, qRect)
              const bg = here ? DASH.cursor : hover ? DASH.raised : null
              const draw = () =>
                q.forEach((line, k) => {
                  if (!k) put(frame, r.x, qRect.y, shown ? "▾" : "▸", { fg: (shown ? DASH.text : DASH.faint) as Hex })
                  const fg = shown || here || hover ? DASH.text : DASH.muted
                  segs(frame, r.x + 2, qRect.y + k, line, { base: `${shown ? "bold " : ""}${fg}`, width: r.columns - 2 })
                })
              if (bg) {
                fillRect(frame, qRect, { bg: bg as Hex })
                clip.on(bg, draw)
              } else draw()
              if (shown) answer.forEach((line, k) => segs(frame, r.x + 2, qRect.y + q.length + 1 + k, line, { width: r.columns - 3 }))
            })
            if (focused && l.reveal) reveal(frame, l, tops[l.cursor] ?? top, questions[l.cursor]?.length ?? 1, view)
          },
        )
      }),
  }
}

/** Scroll the tab so the highlighted question shows: the list is longer than a short window. */
function reveal(frame: Frame, l: Local, y: number, rows: number, view: Rect) {
  if (y >= view.y && y + rows <= view.y + view.rows) {
    l.reveal = false
    return
  }
  scrollTo("tab:settings", y < view.y ? l.offset - (view.y - y) : l.offset + (y + rows - (view.y + view.rows)))
  frame.redraw()
}

// ---------------------------------------------------------------- the tab order

/** The tabs along the top, in their order, each with the number that opens it. Drag one to another place, or pick one
 * (click it, or ← → while the row has the keyboard) and move it with the arrows (the buttons, or Shift+← →). Each move
 * is kept at once, for every profile; Reset to default puts them back in the default order (Overview first, Settings
 * and Updates last). Publish isn't one of them: under them, a line says where its button is. */
function tabOrder(frame: Frame, s: DashState, l: Local, width: number): Part {
  const inner = width - 4
  const labels = s.order.map((t, k) => ({ tab: t, number: `${k + 1} `, name: TAB_NAMES[t], w: cellLen(`${k + 1} ${TAB_NAMES[t]}`) + 2 }))
  const left = "← Move left"
  const right = "Move right →"
  const arrowsW = buttonWidth(left) + 1 + buttonWidth(right)
  const allW = labels.reduce((n, x) => n + x.w, 0) + 2 * (labels.length - 1)
  const together = allW + 4 + arrowsW <= inner
  // the tabs flow along rows the strip's width, a new row when the next one doesn't fit
  const spots: { x: number; row: number }[] = []
  let x = 0
  let row = 0
  for (const item of labels) {
    if (x > 0 && x + item.w > inner) {
      x = 0
      row++
    }
    spots.push({ x, row })
    x += item.w + 2
  }
  const stripRows = row + 1
  const stripW = Math.min(inner, Math.max(...spots.map((p, i) => p.x + labels[i]!.w)))
  const note = wrapSegs([[`Publish has its own green button at the top right, and ${PUBLISH_KEY} opens it.`, DASH.faint]], inner)
  const body = (together ? stripRows : stripRows + 2) + 1 + note.length
  return {
    rows: 2 + body + 2,
    draw: (rect) =>
      panel(frame, rect, {}, (r) => {
        const reset = "Reset to default"
        const resetW = buttonWidth(reset)
        heading(frame, r.x, r.y, "TAB ORDER", "drag a tab, or click one and use the arrows", Math.max(0, r.columns - resetW - 2))
        button(frame, "settings-tab-reset", r.x + r.columns - resetW, r.y, reset, () => s.setOrder(s.defaultOrder), { disabled: s.order.join() === s.defaultOrder.join() })
        const top = r.y + 2
        const at = l.picked ? s.order.indexOf(l.picked) : -1
        const place = (tab: Tab, to: number, keep = true) => {
          const rest = s.order.filter((t) => t !== tab)
          const next = [...rest.slice(0, to), tab, ...rest.slice(to)]
          if (next.join() !== s.order.join()) s.setOrder(next, keep)
        }
        const nudge = (by: -1 | 1) => {
          const tab = l.picked
          const i = tab ? s.order.indexOf(tab) : -1
          if (tab && i + by >= 0 && i + by < s.order.length) place(tab, i + by)
        }
        control(
          frame,
          "settings-tab-order",
          { x: r.x, y: top, columns: Math.max(1, stripW), rows: stripRows },
          {
            label: "Tab order",
            keys: (key: Key) => {
              const by = key.name === "left" ? -1 : key.name === "right" ? 1 : 0
              if (!by || key.ctrl || key.alt) return false
              const i = l.picked ? s.order.indexOf(l.picked) : -1
              if (key.shift) nudge(by)
              else l.picked = s.order[Math.min(Math.max(i + by, 0), s.order.length - 1)]!
              return true
            },
          },
          (focused) => {
            if (focused && !l.picked) l.picked = s.order[0]! // the row has the keyboard: show where it is
            l.places.clear()
            labels.forEach((item, k) => {
              const spot = spots[k]!
              const box = { x: r.x + spot.x, y: top + spot.row, columns: item.w, rows: 1 }
              l.places.set(item.tab, box)
              const press = (key: Key) => {
                if (!isPress(key)) return false
                l.picked = item.tab
                l.pressed = item.tab
                l.before = s.order.join()
                return true
              }
              control(frame, `settings-order-${item.tab}`, box, { focusable: false, mouse: press }, (_f, hover) => {
                const held = item.tab === l.held
                const lit = held || item.tab === l.picked
                const bg = held ? mix(DASH.raised, "#ffffff", 0.1) : item.tab === l.picked ? (focused ? DASH.cursor : DASH.raised) : hover ? DASH.raised : null
                const draw = () => {
                  const c = put(frame, box.x + 1, box.y, item.number, { fg: DASH.faint as Hex })
                  put(frame, c, box.y, item.name, { fg: (lit || hover ? DASH.text : DASH.muted) as Hex, bold: lit })
                }
                if (bg) {
                  fillRect(frame, box, { bg: bg as Hex })
                  clip.on(bg, draw)
                } else draw()
              })
            })
          },
        )
        const ay = together ? top : top + stripRows + 1
        const ax = together ? r.x + allW + 4 : r.x
        const after = button(frame, "settings-tab-left", ax, ay, left, () => nudge(-1), { disabled: at <= 0 })
        button(frame, "settings-tab-right", after + 1, ay, right, () => nudge(1), { disabled: at < 0 || at >= s.order.length - 1 })
        note.forEach((line, i) => segs(frame, r.x, ay + 2 + i, line, { width: r.columns }))
      }),
  }
}

/** While a tab is held: the pointer anywhere over the tab moves it to where it is, and letting go keeps the order. */
function dragCatcher(frame: Frame, s: DashState, l: Local, rect: Rect) {
  const dropAt = (tab: Tab, x: number, y: number) => {
    const ys = [...l.places.values()].map((p) => p.y)
    const row = Math.min(Math.max(y, Math.min(...ys)), Math.max(...ys))
    return s.order.filter((t) => {
      const p = t !== tab && l.places.get(t)
      return p && (p.y < row || (p.y === row && p.x + p.columns / 2 <= x))
    }).length
  }
  control(
    frame,
    "settings-order-drag",
    rect,
    {
      focusable: false,
      mouse: (key: Key) => {
        const m = key.mouse
        const tab = l.pressed
        if (!m || !tab) return false
        if (m.action === "drag") {
          l.held = tab
          const rest = s.order.filter((t) => t !== tab)
          const to = dropAt(tab, m.x, m.y)
          const next = [...rest.slice(0, to), tab, ...rest.slice(to)]
          if (next.join() !== s.order.join()) s.setOrder(next, false)
          return true
        }
        if (m.action === "release") {
          if (l.held && s.order.join() !== l.before) s.setOrder(s.order)
          l.pressed = l.held = null
          return true
        }
        if (m.action === "press") l.pressed = l.held = null // (it was let go somewhere else)
        return false
      },
    },
    () => {},
  )
}

// ---------------------------------------------------------------- this computer

const SWITCH_WIDTH = 9 // the switch and "Off", its widest

/** What ReelForge set up on this computer, each with its button (all as wide as the widest, lined up on the right).
 * Background refresh (the hourly stats read) has a switch instead: it flips at once and says it's turning on or off
 * until the computer says how it went. The last row is ReelForge's own folder, green when it's in a folder of its own,
 * with Open in Explorer (Finder), and Move… beside it (its dialog: moveFolderDialog) when it isn't and can go there.
 * Under them, Restart closes the window, and the launcher opens ReelForge again. */
function computer(frame: Frame, s: DashState, v: SettingsView, l: Local, width: number): Part {
  const inner = width - 4
  const rows = l.shown
  const bw = Math.max(RESTART.length, ...(rows ?? []).map((row) => cellLen(row.button))) + 4
  interface Item {
    key: string
    label: string
    value: Segs[]
    controlW: number
    draw: (x: number, y: number) => void
  }
  const item = (key: string, label: string, value: string, tone: "good" | "warn" | "plain", controlW: number, draw: Item["draw"]): Item => {
    const fg = tone === "good" ? DASH.good : tone === "warn" ? DASH.warn : DASH.muted
    return { key, label, value: wrapSegs([[value, fg]], Math.max(8, inner - (controlW ? controlW + 1 : 0))), controlW, draw }
  }
  const flip = (row: ComputerRow, on: boolean) => {
    if (!v.demo) {
      l.flipped = { ...l.flipped, [row.key]: on } // the demo changes nothing, so it stays as it is
      l.flippedOn = v.computer
    }
    s.bridge.send("settings_toggle", row.key, on)
  }
  const items: Item[] = (rows ?? []).map((row) => {
    const on = l.flipped[row.key] ?? row.on
    const value = row.key in l.flipped ? (on ? "turning it on…" : "turning it off…") : row.value
    const tone = row.key in l.flipped ? "plain" : row.problem ? "warn" : on ? "good" : "plain"
    if (row.switch)
      return item(row.key, row.label, value, tone, bw, (x, y) => {
        toggle(frame, `settings-${row.key}`, x + Math.max(Math.floor((bw - SWITCH_WIDTH) / 2), 0), y, on, (want) => flip(row, want), ["On", "Off"])
      })
    if (row.key === "folder") {
      const moveW = row.move ? buttonWidth(row.move) + 1 : 0
      return item(row.key, row.label, value, tone, moveW + bw, (x, y) => {
        if (row.move) button(frame, "settings-move", x, y, row.move, () => void s.openDialog("move_folder", s.bridge.call("move_info")))
        button(frame, "settings-folder", x + moveW, y, row.button, () => s.bridge.send("open_reelforge_folder"), { width: bw })
      })
    }
    if (row.button)
      return item(row.key, row.label, value, tone, bw, (x, y) => {
        button(frame, `settings-${row.key}`, x, y, row.button, () => s.bridge.send("settings_toggle", row.key), { width: bw })
      })
    return item(row.key, row.label, value, tone, 0, () => {})
  })
  items.push(
    item("restart", "Restart ReelForge", "closes ReelForge and opens it again", "plain", bw, (x, y) => {
      button(frame, "settings-restart", x, y, RESTART, () => s.bridge.send("restart"), { width: bw })
    }),
  )
  const looking = rows === null ? 2 : 0
  const body = looking + items.reduce((n, it) => n + 2 + it.value.length, 0)
  return {
    rows: 1 + body + 2,
    draw: (rect) =>
      panel(frame, rect, {}, (r) => {
        heading(frame, r.x, r.y, "ON THIS COMPUTER", undefined, r.columns)
        let y = r.y + 1
        if (looking) {
          put(frame, r.x, y + 1, "Looking…", { fg: DASH.muted as Hex })
          y += looking
        }
        for (const it of items) {
          y += 1 // a line of space over each row
          put(frame, r.x, y, it.label, { fg: DASH.text as Hex, bold: true }, { x: r.x, y, columns: r.columns - it.controlW - 1, rows: 1 })
          it.value.forEach((line, k) => segs(frame, r.x, y + 1 + k, line, { width: r.columns - (it.controlW ? it.controlW + 1 : 0) }))
          if (it.controlW) it.draw(r.x + r.columns - it.controlW, y)
          y += 1 + it.value.length
        }
      }),
  }
}

// ---------------------------------------------------------------- profiles

const DELETE_WIDTH = 18

/** Every profile, with Delete… beside each one this window can delete (and why not beside the others) and New profile
 * under them, then the deleted ones kept in backups, each with Restore and Move to the Recycle Bin. */
function profilesPanel(frame: Frame, s: DashState, v: SettingsView, width: number): Part {
  const p = v.profiles
  const demo = () => say(s, "Demo mode", "Profiles can't be added, deleted or restored in the demo.")
  const discard = `Move to the ${v.bin}`
  const restoreW = buttonWidth("Restore") + 1 + buttonWidth(discard)
  const body = 3 * p.rows.length + 2 + (p.deleted.length ? 2 + 3 * p.deleted.length : 0)
  return {
    rows: 1 + body + 2,
    draw: (rect) =>
      panel(frame, rect, {}, (r) => {
        heading(frame, r.x, r.y, "PROFILES", "one for each channel: its own accounts, stats and log-ins", r.columns)
        let y = r.y + 1
        for (const row of p.rows) {
          const room = r.columns - (row.deletable ? DELETE_WIDTH + 1 : 0)
          segs(frame, r.x, y + 1, [[row.current ? "● " : "  ", `bold ${DASH.good}`], [`${row.number}  `, DASH.faint], [row.name, `bold ${DASH.text}`]], { width: room })
          put(frame, r.x, y + 2, `     ${row.note}`, { fg: DASH.muted as Hex }, { x: r.x, y: y + 2, columns: room, rows: 1 })
          if (row.deletable) {
            const press = () => (v.demo ? demo() : void s.openDialog("delete_profile", s.bridge.call("delete_profile_info", row.key)))
            button(frame, `settings-delete-${row.number}`, r.x + r.columns - DELETE_WIDTH, y + 1, "Delete…", press, { variant: "danger", width: DELETE_WIDTH })
          }
          y += 3
        }
        button(frame, "settings-new-profile", r.x, y + 1, "+ New profile", () => (v.demo ? demo() : s.nav.onboard("new", "settings")))
        y += 2
        if (!p.deleted.length) return
        heading(frame, r.x, y + 1, "DELETED", "kept whole in backups until you restore them", r.columns)
        y += 2
        p.deleted.forEach((d, i) => {
          const room = r.columns - restoreW - 1
          put(frame, r.x, y + 1, `     ${d.name}`, { fg: DASH.text as Hex, bold: true }, { x: r.x, y: y + 1, columns: room, rows: 1 })
          put(frame, r.x, y + 2, `     ${[d.when, d.size, d.where].filter(Boolean).join(" · ")}`, { fg: DASH.muted as Hex }, { x: r.x, y: y + 2, columns: room, rows: 1 })
          const after = button(frame, `settings-restore-${i}`, r.x + r.columns - restoreW, y + 1, "Restore", () => (v.demo ? demo() : s.bridge.send("restore_profile", d.id)), { variant: "primary" })
          button(frame, `settings-discard-${i}`, after + 1, y + 1, discard, () => (v.demo ? demo() : s.set({ dialog: { kind: "discard_profile", data: { ...d, bin: v.bin } } })))
          y += 3
        })
      }),
  }
}

// ---------------------------------------------------------------- the danger zone

/** Factory reset and uninstall: red, across the bottom, each opening a dialog that asks for the channel's name. */
function dangerZone(frame: Frame, s: DashState, v: SettingsView, width: number): Part {
  const inner = width - 4
  const room = Math.max(8, inner - DELETE_WIDTH - 1)
  const items = [
    {
      id: "settings-reset",
      title: "Factory reset",
      what: v.several
        ? "Every channel goes to a backup (your first channel's videos stay), then first-time setup starts again."
        : "Your settings, log-ins and stats go to a backup, then first-time setup starts again. Your videos stay.",
      label: "Factory reset…",
      press: () => void s.openDialog("factory_reset", s.bridge.call("reset_info")),
    },
    {
      id: "settings-uninstall",
      title: "Uninstall ReelForge",
      what: `Removes ReelForge from this computer (to the ${v.bin}). Your videos and channels can be kept in a folder beside it.`,
      label: "Uninstall…",
      press: () => void s.openDialog("uninstall", s.bridge.call("uninstall_info")),
    },
  ].map((it) => ({ ...it, lines: wrapSegs([[it.what, DASH.muted]], room) }))
  const body = items.reduce((n, it) => n + 2 + it.lines.length, 0)
  return {
    rows: 1 + body + 2,
    draw: (rect) =>
      panel(frame, rect, {}, (r) => {
        put(frame, r.x, r.y, "DANGER ZONE", { fg: DANGER as Hex, bold: true })
        let y = r.y + 1
        for (const it of items) {
          put(frame, r.x, y + 1, it.title, { fg: DANGER as Hex, bold: true })
          it.lines.forEach((line, k) => segs(frame, r.x, y + 2 + k, line, { width: r.columns - DELETE_WIDTH - 1 }))
          button(frame, it.id, r.x + r.columns - DELETE_WIDTH, y + 1, it.label, it.press, { variant: "danger", width: DELETE_WIDTH })
          y += 2 + it.lines.length
        }
      }),
  }
}

// ---------------------------------------------------------------- dialogs

/** What had the keyboard before each dialog opened (by its data), so closing it hands the keyboard back. */
const before = new WeakMap<object, string>()

/** Give a dialog's control the keyboard when the dialog first shows (Cancel, or the box to type in). */
export function firstFocus(frame: Frame, data: object, id: string) {
  if (before.has(data)) return
  before.set(data, frame.focused)
  frame.focused = id
}

/** Close a dialog, giving the keyboard back to what had it before. */
export function closing(frame: Frame, data: object, close: () => void): () => void {
  return () => {
    const back = before.get(data)
    close()
    if (back) frame.focused = back
    frame.redraw()
  }
}

/** What's typed in a dialog's box, and its switch (by the dialog's data). */
const typing = new WeakMap<object, { typed: string; keep: boolean }>()

export function typedIn(data: object): { typed: string; keep: boolean } {
  let t = typing.get(data)
  if (!t) typing.set(data, (t = { typed: "", keep: true }))
  return t
}

/** Rows the box for the name takes, with its instruction and a line over it (confirmBox draws them). */
export const CONFIRM_ROWS = 3

/** The box for the name, under its instruction (here, and before deleting a profile: profiles.ts). */
export function confirmBox(frame: Frame, id: string, x: number, y: number, width: number, word: string, typed: string, setTyped: (t: string) => void, onSubmit: () => void) {
  segs(frame, x, y + 1, [["Type ", DASH.text], [word, `bold ${DASH.text}`], [" to confirm:", DASH.text]], { width })
  textField(frame, id, { x, y: y + 2, columns: width, rows: 1 }, typed, setTyped, { placeholder: word, onSubmit: () => onSubmit(), label: `Type ${word} to confirm` })
}

export interface AskOptions {
  title: string
  width: number
  onClose: () => void
  titleColor?: string
}

/** A question: its note, which scrolls when the window is short, over its foot (`footRows` rows: the box to type in,
 * the choices, the buttons), which stays in view however short the window is. */
export function ask(frame: Frame, id: string, o: AskOptions, note: Segs, footRows: number, foot: (x: number, y: number, width: number) => void) {
  const width = modalRoom(o.width, frame.rect.columns)
  const room = Math.max(1, frame.rect.rows - 6 - footRows) // the rows a dialog's body has in this window, less its foot
  let lines = note.length ? wrapStyled(note, width) : []
  if (lines.length > room) lines = wrapStyled(note, width - 1) // (beside its scrollbar)
  const shown = Math.min(lines.length, room)
  modal(frame, id, { title: o.title, width: o.width, rows: shown + footRows, onClose: o.onClose, titleColor: o.titleColor }, (inner) => {
    scroller(frame, `${id}:note`, { x: inner.x, y: inner.y, columns: inner.columns, rows: shown }, lines.length, (c) => {
      lines.forEach((line, i) => segs(frame, c.x, c.y + i, line, { width: c.columns }))
    })
    foot(inner.x, inner.y + shown, inner.columns)
  })
}

/** Are you sure? A deleted profile's backup goes to the Recycle Bin (Trash) to free its space: Restore can't bring it
 * back after that. */
export function discardProfileDialog(frame: Frame, s: DashState, data: DeletedProfile & { bin: string }, close: () => void) {
  firstFocus(frame, data, focusId("db-cancel"))
  const done = closing(frame, data, close)
  const note: Segs = [
    [data.name, `bold ${DASH.text}`],
    [`'s backup (${[data.size, data.where].filter(Boolean).join(", in ")}) goes to the ${data.bin} to free its space. Restore can't bring it back after that.`, DASH.muted],
  ]
  ask(frame, "discard-profile", { title: `MOVE ${data.name.toUpperCase()} TO THE ${data.bin.toUpperCase()}`, width: 76, onClose: done }, note, 2, (x, y) => {
    dialogButtons(frame, x, y + 1, [
      { id: "db-cancel", label: "Cancel", onPress: done },
      {
        id: "db-discard",
        label: `Move to the ${data.bin}`,
        variant: "error",
        onPress: () => {
          done()
          s.bridge.send("discard_profile", data.id)
        },
      },
    ])
  })
}

export function factoryResetDialog(frame: Frame, s: DashState, data: ResetData, close: () => void) {
  firstFocus(frame, data, "reset-word/field")
  const done = closing(frame, data, close)
  const t = typedIn(data)
  const ok = typedMatches(t.typed, data.word)
  const go = () => {
    if (!typedMatches(t.typed, data.word)) return
    done()
    s.bridge.send("factory_reset", t.typed)
  }
  ask(frame, "factory-reset", { title: "FACTORY RESET", width: 90, onClose: done, titleColor: DANGER }, data.note, CONFIRM_ROWS + 2, (x, y, w) => {
    confirmBox(frame, "reset-word", x, y, w, data.word, t.typed, (typed) => (t.typed = typed), go)
    dialogButtons(frame, x, y + CONFIRM_ROWS + 1, [
      { id: "reset-cancel", label: "Cancel", onPress: done },
      { id: "reset-go", label: "Reset ReelForge", variant: "error", disabled: !ok, onPress: go },
    ])
  })
}

/** Moving ReelForge into a folder of its own: nothing to type, since nothing is lost (studio/move.py). Cancel has the
 * keyboard when it opens, as in every other question: an Enter still held from Move…, or a second one, would otherwise
 * move the folder (and ReelForge closes to do it) before a word was read. */
export function moveFolderDialog(frame: Frame, s: DashState, data: MoveData, close: () => void) {
  firstFocus(frame, data, focusId("move-cancel"))
  const done = closing(frame, data, close)
  const go = () => {
    if (data.problem) return
    done()
    s.bridge.send("move_folder", data.to)
  }
  const width = modalRoom(90, frame.rect.columns)
  const problem = data.problem ? wrapSegs([[data.problem, DASH.warn]], width) : []
  const footRows = (problem.length ? problem.length + 1 : 0) + 2
  ask(frame, "move-folder", { title: "MOVE REELFORGE", width: 90, onClose: done }, data.note, footRows, (x, y, w) => {
    problem.forEach((line, i) => segs(frame, x, y + 1 + i, line, { width: w }))
    const by = y + (problem.length ? problem.length + 1 : 0) + 1
    dialogButtons(frame, x, by, [
      { id: "move-cancel", label: data.problem ? "Close" : "Cancel", onPress: done },
      ...(data.problem ? [] : [{ id: "move-go", label: "Move ReelForge", variant: "primary" as const, onPress: go }]),
    ])
  })
}

export function uninstallDialog(frame: Frame, s: DashState, data: UninstallData, close: () => void) {
  firstFocus(frame, data, "uninstall-word/field")
  const done = closing(frame, data, close)
  const t = typedIn(data)
  const ok = typedMatches(t.typed, data.word)
  const go = () => {
    if (!typedMatches(t.typed, data.word)) return
    done()
    s.bridge.send("uninstall", t.typed, t.keep)
  }
  const width = modalRoom(90, frame.rect.columns)
  const what = data.channels.length ? `${data.videos} files, ${data.videos_size}` : ""
  const said: Segs[] = data.channels.length
    ? wrapSegs(
        [
          [
            t.keep
              ? `Moved first to ${data.keep_to} (${what}): a folder for each channel, with its videos and its answers from first-time setup.`
              : `They go to the ${data.bin} with the rest of ReelForge (${what}).`,
            t.keep ? DASH.good : DASH.warn,
          ],
        ],
        width,
      )
    : wrapSegs([["There are no videos or channel answers in the ReelForge folder, so there's nothing to keep.", DASH.muted]], width)
  const choice = 2 + (data.channels.length ? 1 : 0) + said.length // a line over it, its heading, the switch, what it does
  ask(frame, "uninstall", { title: "UNINSTALL REELFORGE", width: 90, onClose: done, titleColor: DANGER }, data.note, choice + CONFIRM_ROWS + 2, (x, y, w) => {
    put(frame, x, y + 1, "Your videos and channels", { fg: DASH.text as Hex, bold: true })
    let row = y + 2
    if (data.channels.length) {
      const c = put(frame, x, row, "Keep them", { fg: DASH.text as Hex })
      toggle(frame, "uninstall-keep", c + 2, row, t.keep, (keep) => (t.keep = keep), ["Yes", "No"])
      row++
    }
    said.forEach((line, i) => segs(frame, x, row + i, line, { width: w }))
    row += said.length
    confirmBox(frame, "uninstall-word", x, row, w, data.word, t.typed, (typed) => (t.typed = typed), go)
    dialogButtons(frame, x, row + CONFIRM_ROWS + 1, [
      { id: "uninstall-cancel", label: "Cancel", onPress: done },
      { id: "uninstall-go", label: "Uninstall ReelForge", variant: "error", disabled: !ok, onPress: go },
    ])
  })
}
