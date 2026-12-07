// The Settings tab, drawn without a terminal with its real Python side, on demo data and on a channel set up in a
// scratch folder: what it shows (Copy prompt for your AI by the channel's answers), the FAQ (with the mouse and the
// keyboard), the tab order (moved with a click and the arrows, a drag or the keyboard, and kept for the next window),
// the Background refresh switch (it flips at once, then shows what the computer did) and Restart (exit code 75, for
// the launcher), and the danger zone's dialogs, which do nothing until the channel's name is typed (and nothing at all
// in the demo). Nothing on this computer changes: the windows run with STUDIO_DRY_SYSTEM, and the preloads stand in for
// the launcher that would reset, uninstall or move ReelForge.

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { headless } from "../scripts/headless.ts"
import { ROOT } from "../src/bridge.ts"
import { typedMatches } from "../src/dashboard/settings.ts"
import { TAB_NAMES } from "../src/dashboard/state.ts"
import { placed } from "../src/kit/control.ts"
import { scrollTo, toasts } from "../src/kit/panel.ts"
import { DASH } from "../src/theme.ts"
import { activeTab, focused, until, window, type Headless, closeAll } from "./helpers.ts"

afterEach(closeAll)

const BIN = process.platform === "win32" ? "Recycle Bin" : "Trash" // what dashboard/desktop.py calls it here
const FILES = process.platform === "win32" ? "Explorer" : process.platform === "darwin" ? "Finder" : "the file manager" // and this
const DEFAULT = ["Overview", "Videos", "Compare", "Stats", "Accounts", "Settings", "Updates"]
const NAMES = Object.values(TAB_NAMES).filter((n) => n !== "Publish")

/** The screen's rows as words: a panel's ground is drawn in half-block pixels, which read as spaces here. */
const rows = (h: Headless) => h.screen().map((r) => r.replace(/▀/g, " "))
const text = (h: Headless) => rows(h).join("\n")
/** What the pop-ups say, each as "title: body". */
const said = () => toasts.list.map((t) => `${t.title ?? ""}: ${t.body}`)

/** The tabs along the top, left to right (Publish is the button at the right, not one of them). */
function header(h: Headless): string[] {
  const row = h.screen()[0]!
  const tabs = row.slice(0, row.indexOf("Publish"))
  return NAMES.filter((n) => tabs.includes(` ${n} `)).sort((a, b) => tabs.indexOf(` ${a} `) - tabs.indexOf(` ${b} `))
}

/** The Settings tab's Tab order, left to right, checking each tab's number on the way. */
function strip(h: Headless): string[] {
  const row = rows(h).find((r) => /\b1 [A-Z]\w+ {2,}2 [A-Z]/.test(r)) ?? ""
  const items = [...row.matchAll(/\b(\d) ([A-Z]\w+)/g)]
  items.forEach((m, i) => expect(m[1]).toBe(String(i + 1)))
  return items.map((m) => m[2]!)
}

/** The row some text is on (-1: not on screen). */
const rowOf = (h: Headless, words: string) => rows(h).findIndex((r) => r.includes(words))

/** Drag with the left button held, from one cell to another, a column at a time, then let go. */
async function drag(h: Headless, from: { x: number; y: number }, to: { x: number; y: number }) {
  const at = (code: number, x: number, y: number, end: string) => `\x1b[<${code};${x + 1};${y + 1}${end}`
  h.app.input(at(0, from.x, from.y, "M"))
  await h.settle(100)
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1)
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(from.x + ((to.x - from.x) * i) / steps)
    const y = Math.round(from.y + ((to.y - from.y) * i) / steps)
    h.app.input(at(32, x, y, "M"))
  }
  await h.settle(100)
  h.app.input(at(0, to.x, to.y, "m"))
  await h.settle(400)
}

/** The demo on the Settings tab, scrolled to its top (the views that scroll keep their place for the whole process). */
function settingsWindow(size: [number, number] = [150, 80]): Promise<Headless> {
  scrollTo("tab:settings", 0)
  return window("settings", size)
}

describe("the Settings tab", () => {
  test("shows the channel, the FAQ, this computer and the danger zone, and no setting for your AI's reasoning", async () => {
    const h = await settingsWindow()
    const f = text(h)
    for (const words of ["THIS CHANNEL", "FAQ", "▸ Which model does my AI use, and how hard does it think?", "▸ Something isn't working.", "ON THIS COMPUTER", "DANGER ZONE", "Factory reset…", "Uninstall…", "Change your answers", "Copy prompt for your AI"])
      expect(f).toContain(words)
    for (const gone of ["REASONING", "Max", "High", "Fast", "the standard"]) expect(f).not.toContain(gone)
  })

  test("Copy prompt for your AI sits by Change your answers, and copies nothing in the demo", async () => {
    for (const size of [
      [150, 76],
      [100, 40],
      [60, 30],
    ] as [number, number][]) {
      const h = await settingsWindow(size)
      toasts.clear()
      const change = h.find("Change your answers")!
      const copy = h.find("Copy prompt for your AI")!
      expect(copy.y - change.y).toBeLessThanOrEqual(2) // beside it, or on the row under it in a narrow window
      await h.click("Copy prompt for your AI", 2)
      for (let i = 0; i < 25 && !said().some((t) => t.includes("In your own ReelForge, this copies the prompt")); i++) await h.settle(200)
      expect(said().join("\n")).toContain("In your own ReelForge, this copies the prompt")
      expect(h.exits).toEqual([])
      await h.close() // (each demo window rebuilds the demo's data: one at a time)
    }
  })

  test("in an 80-column window what a row under On this computer says wraps, where it was cut off at its button", async () => {
    const h = await settingsWindow([80, 90])
    expect(text(h)).toContain("ON THIS COMPUTER")
    // what the rows say, without the switch or button at the right of each: those begin where Restart's button does
    // (the buttons are as wide as the widest of them, which differs by computer: Move to the Recycle Bin, Open in the
    // file manager, Move to the Trash)
    const all = rows(h)
    const buttons = [...all.find((r) => r.includes("Restart ReelForge"))!].indexOf("▐")
    expect(buttons).toBeGreaterThan(40)
    const said = all.map((r) => [...r].slice(2, buttons).join("").trim()).join(" ").replace(/\s+/g, " ")
    expect(said).toContain("on: your stats update every hour, even with ReelForge closed")
    expect(said).toContain("open ReelForge without typing a command")
    expect(text(h)).toContain("Turn off") // its button, still in full beside it
    // however many lines a row takes, it has a line of space over it and its button beside its name
    for (const name of ["The reelforge command", "ReelForge's icon", "ReelForge's folder", "Restart ReelForge"]) {
      const y = all.findIndex((r) => r.includes(name))
      expect(all[y - 1]!.replace(/[│┃\s]/g, "")).toBe("")
      expect(all[y]).toMatch(/▐.+▌/)
    }
  })

  test("Settings and Updates are the last two tabs, so 6 opens it and 7 Updates", async () => {
    scrollTo("tab:settings", 0)
    const h = await window("overview", [150, 72])
    expect(header(h)).toEqual(DEFAULT)
    await h.press("6", 1500)
    expect(text(h)).toContain("DANGER ZONE")
    expect(activeTab(h)).toBe("Settings")
    expect(strip(h)).toEqual(DEFAULT)
    expect(text(h)).toContain("Publish has its own green button at the top right, and u opens it.")
    await h.press("7", 800)
    expect(activeTab(h)).toBe("Updates")
  })

  test("the danger zone runs across the bottom, under everything else", async () => {
    const h = await settingsWindow()
    const all = rows(h)
    const at = (words: string) => all.findIndex((l) => l.includes(words))
    expect(at("DANGER ZONE")).toBeGreaterThan(at("ON THIS COMPUTER"))
    expect(at("ON THIS COMPUTER")).toBeGreaterThan(at("Does ReelForge cost anything?"))
    expect(all[at("DANGER ZONE")]!.indexOf("DANGER ZONE")).toBeLessThan(10) // from the left edge: the whole width, not one half
    expect(all.slice(at("DANGER ZONE")).join("\n")).toContain("Uninstall…")
  })

  test("a question opens its answer under it, one at a time, and closes again", async () => {
    const h = await settingsWindow()
    await h.click("How do I make a video?", 3)
    let f = text(h)
    expect(f).toContain("▾ How do I make a video?")
    expect(f).toContain("After that, make today's videos")
    const at = (words: string) => rowOf(h, words)
    expect(at("After that, make today's videos")).toBeGreaterThan(at("How do I make a video?"))
    expect(at("After that, make today's videos")).toBeLessThan(at("My AI doesn't know about my channel."))
    await h.click("Does ReelForge post for me?", 3)
    f = text(h)
    expect(f).not.toContain("After that, make today's videos")
    expect(f).toContain("▾ Does ReelForge post for me?")
    expect(f).toContain("Not by itself, and never without your press.")
    expect(f.replace(/\s+/g, " ")).toContain("Two optional things can do more of it: the browser extension")
    await h.click("Does ReelForge post for me?", 3)
    expect(text(h)).not.toContain("never without your press")
    expect(text(h)).toContain("▸ Does ReelForge post for me?")
  })

  test("the first answer is the honest one: your AI app picks the model and how hard it thinks", async () => {
    const h = await settingsWindow()
    await h.click("Which model does my AI use", 3)
    const f = text(h)
    const flat = f.replace(/\s+/g, " ")
    for (const words of ["Your AI app decides that, not ReelForge.", "Opus at high effort", "can't control it everywhere:", "/model or /effort"]) expect(flat).toContain(words)
    expect(f).toContain("• The Claude desktop app uses the model and effort") // a bullet, with its mark
  })

  test("with the keyboard: the arrows move through the questions and Enter or Space opens one", async () => {
    const h = await settingsWindow()
    await h.click("Where are my videos?", 3) // it takes the keyboard, and opens
    expect(focused(h)).toBe("settings-faq")
    expect(text(h)).toContain("and as files:")
    await h.press("down", 300)
    await h.press("enter", 300)
    expect(text(h)).toContain("▾ Do my stats update while ReelForge is closed?")
    expect(text(h)).toContain("once an hour")
    expect(text(h)).not.toContain("and as files:")
    await h.press("space", 300)
    expect(text(h)).not.toContain("once an hour")
  })

  test("in a narrow window the FAQ goes under the channel's answers, and every question still fits", async () => {
    const h = await settingsWindow([90, 60])
    const at = (words: string) => rowOf(h, words)
    expect(at("FAQ  click a question")).toBeGreaterThan(at("Change your answers"))
    expect(rows(h)[at("FAQ  click a question")]!.indexOf("FAQ")).toBeLessThan(10)
    expect(text(h)).toContain("▸ Which model does my AI use, and how hard does it think?")
    for (const [w, hh] of [
      [64, 24],
      [40, 20],
      [200, 52],
    ] as const) {
      h.app.resize(w, hh) // drawn whole at every size
      await h.settle(300)
      expect(text(h)).toContain("THIS CHANNEL")
    }
    expect(text(h)).toContain("FAQ  click a question for its answer")
  })

  test("on this computer: Background refresh has an On/Off switch, and Restart a button under the rest", async () => {
    const h = await settingsWindow()
    const all = rows(h)
    const at = (words: string) => all.findIndex((l) => l.includes(words))
    expect(all[at("Background refresh")]).toMatch(/█ On/)
    expect(all[at("Background refresh") + 1]).toContain("on: your stats update every hour, even with ReelForge closed")
    expect(text(h)).not.toContain("Hourly stats read")
    expect(at("Background refresh")).toBeGreaterThan(at("ON THIS COMPUTER"))
    expect(at("Restart ReelForge")).toBeGreaterThan(at("ReelForge's icon"))
    expect(at("Restart ReelForge")).toBeLessThan(at("PROFILES"))
    expect(all[at("Restart ReelForge")]).toMatch(/Restart ReelForge +▐ +Restart +▌/)
    expect(all[at("Restart ReelForge") + 1]).toContain("closes ReelForge and opens it again")
    // the demo changes nothing: a click on the switch says so, and it stays on
    const y = at("Background refresh")
    const x = all[y]!.indexOf("█ On")
    h.app.click(x, y)
    await h.settle(500)
    for (let i = 0; i < 25 && !said().some((t) => t.includes("Demo mode: nothing is changed.")); i++) await h.settle(200)
    expect(said().join("\n")).toContain("Demo mode: nothing is changed.")
    expect(rows(h)[y]).toMatch(/█ On/)
    expect(h.exits).toEqual([])
  })

  test("Restart closes the window and asks the launcher to open ReelForge again", async () => {
    const h = await settingsWindow()
    const y = rowOf(h, "Restart ReelForge")
    const x = rows(h)[y]!.lastIndexOf("Restart ") // the button, at the right of the row
    h.app.click(x, y)
    for (let i = 0; i < 25 && !h.exits.length; i++) await h.settle(200)
    expect(h.exits).toEqual([{ code: 75, result: { restart: true } }]) // the launcher starts ReelForge again on 75
  })

  test("the demo resets and uninstalls nothing: no dialog opens", async () => {
    const h = await settingsWindow()
    await h.click("Factory reset…", 2)
    await h.settle(800)
    expect(text(h)).not.toContain("Type ")
    toasts.clear()
    await h.settle(300)
    await h.click("Uninstall…", 2)
    await h.settle(800)
    expect(text(h)).not.toContain("UNINSTALL REELFORGE")
  })
})

describe("the tab order", () => {
  test("a click picks a tab and the arrows move it: the header and the numbers follow", async () => {
    const h = await settingsWindow()
    expect(text(h)).toContain("TAB ORDER")
    await h.click("5 Accounts", 3)
    for (let i = 0; i < 4; i++) await h.click("← Move left", 3)
    const moved = ["Accounts", "Overview", "Videos", "Compare", "Stats", "Settings", "Updates"]
    expect(strip(h)).toEqual(moved)
    expect(header(h)).toEqual(moved)
    for (let i = 0; i < 25 && !said().some((t) => t.includes("this order isn't kept")); i++) await h.settle(200)
    expect(said().join("\n")).toContain("Demo mode: this order isn't kept.")
    await h.click("← Move left", 3) // at the far left already: nothing moves
    expect(strip(h)).toEqual(moved)
    await h.click("Move right →", 3)
    expect(strip(h).slice(0, 3)).toEqual(["Overview", "Accounts", "Videos"])
    await h.press("2", 800)
    expect(activeTab(h)).toBe("Accounts")
  })

  test("a tab dragged to the far left goes there, and Reset to default puts them all back", async () => {
    const h = await settingsWindow()
    await drag(h, { ...h.find("7 Updates")!, x: h.find("7 Updates")!.x + 3 }, h.find("1 Overview")!)
    const dragged = ["Updates", ...DEFAULT.slice(0, 6)]
    expect(strip(h)).toEqual(dragged)
    expect(header(h)).toEqual(dragged)
    await h.click("Reset to default", 3)
    expect(strip(h)).toEqual(DEFAULT)
    expect(header(h)).toEqual(DEFAULT)
    // dragged off the row (up into the panel's title, here): where along the row still decides
    const stats = h.find("4 Stats")!
    const videos = h.find("2 Videos")!
    await drag(h, { x: stats.x + 3, y: stats.y }, { x: videos.x, y: videos.y - 2 })
    expect(strip(h)).toEqual(["Overview", "Stats", "Videos", "Compare", "Accounts", "Settings", "Updates"])
  })

  test("with the keyboard: ← → pick a tab and Shift+← → move it", async () => {
    const h = await settingsWindow()
    await h.click("3 Compare", 3)
    expect(focused(h)).toBe("settings-tab-order")
    await h.press("right", 200) // Stats
    for (let i = 0; i < 4; i++) await h.press("shift+right", 200) // the last one, at the far right already, does nothing
    expect(strip(h)).toEqual(["Overview", "Videos", "Compare", "Accounts", "Settings", "Updates", "Stats"])
    h.app.press("left") // Updates
    h.app.press("shift+left") // straight after, before the window has settled
    await h.settle(300)
    expect(strip(h).slice(4)).toEqual(["Updates", "Settings", "Stats"])
    await h.press("5", 800) // the number keys still open tabs while the row has the keyboard
    expect(activeTab(h)).toBe("Updates")
  })

  test("in a narrow window the row wraps, and every tab still has its number", async () => {
    const h = await settingsWindow([70, 60])
    expect(text(h)).toContain("TAB ORDER")
    const f = text(h)
    DEFAULT.forEach((name, i) => expect(f).toContain(`${i + 1} ${name}`))
    expect(f).toContain("Reset to default")
  })
})

// ---------------------------------------------------------------- a channel that's set up, in a scratch folder

let scratch: Headless[] = []
let tmp = ""

afterEach(async () => {
  for (const h of scratch) await h.close() // first: its Python side has the scratch folder's files open
  scratch = []
  toasts.clear()
  if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  tmp = ""
})

/** A window on settings_preload.py's channel (Night Physics, set up, with a video) in a scratch folder of its own. */
async function onChannel(tab = "settings", size: [number, number] = [150, 72], preload = "settings_preload.py", env: Record<string, string> = {}): Promise<Headless> {
  tmp ||= mkdtempSync(join(tmpdir(), "reelforge-settings-"))
  scrollTo("tab:settings", 0)
  const h = await headless("dashboard", { tab }, size[0], size[1], {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", preload),
    REELFORGE_TEST_ROOT: tmp,
    ...env,
  })
  scratch.push(h)
  await h.settle(3000)
  return h
}

/** What the window asked the launcher to do (studio/reset.py's request), or null. */
const asked = () => (existsSync(join(tmp, ".reelforge-pending.json")) ? JSON.parse(readFileSync(join(tmp, ".reelforge-pending.json"), "utf-8")) : null)

async function closed(h: Headless) {
  for (let i = 0; i < 25 && !h.exits.length; i++) await h.settle(200)
}

/** Click text that's on screen below other text (a dialog's button, where the tab behind has the same words). */
async function clickBelow(h: Headless, under: string, words: string, dx = 2) {
  const top = rowOf(h, under)
  const y = rows(h).findIndex((r, i) => i > top && r.includes(words))
  if (top < 0 || y < 0) throw new Error(`"${words}" isn't on screen under "${under}"`)
  h.app.click(rows(h)[y]!.indexOf(words) + dx, y)
  await h.settle(500)
}

/** The words inside the open dialog's box, as one line: the rows on the dialog's colour, from its title down. */
function dialogText(h: Headless, title: string): string {
  const at = h.find(title)!
  const left = at.x - 3
  const out: string[] = []
  for (let y = at.y - 1; y < h.screen().length; y++) {
    if (String(h.app.cell(left, y).bg) !== DASH.overlay) break
    const row = rows(h)[y]!
    out.push([...row].slice(left, left + (h.app.frame.rect.columns - 2 * left)).join(""))
  }
  return out.join(" ").replace(/[│┃]/g, " ").replace(/\s+/g, " ")
}

describe("the tab order on a channel that's set up", () => {
  const kept = () => {
    const f = join(tmp, "dashboard", "data", "tab-order.json")
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf-8")).order : null
  }

  test("an order you pick is kept, and the next window opens with it; the default keeps nothing", async () => {
    let h = await onChannel("settings", [150, 45])
    expect(kept()).toBeNull()
    await h.click("5 Accounts", 3)
    for (let i = 0; i < 4; i++) await h.click("← Move left", 3)
    for (let i = 0; i < 25 && !kept(); i++) await h.settle(200)
    expect(kept()).toEqual(["accounts", "overview", "videos", "compare", "totals", "settings", "updates"])
    expect(said().join("\n")).not.toContain("Demo mode")
    await h.close()
    scratch = scratch.filter((x) => x !== h)
    h = await onChannel("overview", [150, 45])
    expect(header(h)).toEqual(["Accounts", "Overview", "Videos", "Compare", "Stats", "Settings", "Updates"])
    await h.press("1", 1000)
    expect(activeTab(h)).toBe("Accounts")
    await h.press("6", 1500)
    await h.click("Reset to default", 3)
    for (let i = 0; i < 25 && kept(); i++) await h.settle(200)
    expect(kept()).toBeNull()
    expect(header(h)).toEqual(DEFAULT)
  })
})

describe("the danger zone on a channel that's set up", () => {
  test("factory reset does nothing until the channel's name is typed, then asks for it and closes ReelForge", async () => {
    const h = await onChannel()
    await h.click("Factory reset…", 2)
    expect(await until(h, "FACTORY RESET")).toBe(true)
    expect(text(h)).toContain("Type Night Physics to confirm")
    expect(dialogText(h, "FACTORY RESET")).toContain("Your videos stay where they are")
    expect(focused(h)).toBe("reset-word") // the box for the name has the keyboard
    await h.type("Night", 300)
    await clickBelow(h, "Type Night Physics", "Reset ReelForge")
    await h.press("enter", 800)
    expect(asked()).toBeNull()
    expect(h.exits).toEqual([])
    await h.type(" PHYSICS", 300)
    await clickBelow(h, "Type Night Physics", "Reset ReelForge")
    await closed(h)
    expect(asked()?.do).toBe("reset")
    expect(h.exits.map((e) => e.code)).toEqual([75]) // the launcher starts ReelForge again and does it first
    expect(existsSync(join(tmp, "my-studio", "answers.json"))).toBe(true) // nothing moved by the window itself
  })

  test("in a window 24 or 25 rows tall, uninstall's one choice has a row of its own, and its buttons stay in view", async () => {
    const h = await onChannel()
    await h.click("Uninstall…", 2)
    expect(await until(h, "UNINSTALL REELFORGE")).toBe(true)
    for (const [w, hh] of [
      [80, 24],
      [80, 25],
      [120, 24],
      [150, 24],
      [80, 26],
    ] as const) {
      h.app.resize(w, hh)
      await h.settle(500)
      const all = rows(h)
      const at = all.findIndex((r) => r.includes("Keep them"))
      expect(all[at]).toMatch(/Keep them +█ Yes/) // the switch and nothing else
      expect(all[at + 1]).toContain("Moved first to")
      expect(all.find((r) => r.includes("Uninstall ReelForge ▌"))).toMatch(/▐ Cancel ▌ +▐ Uninstall ReelForge ▌/)
      expect(text(h)).toContain("Type Night Physics to confirm:")
    }
  })

  test("uninstall says where the videos go, can let them go too, and asks once the name is typed", async () => {
    const h = await onChannel()
    await h.click("Uninstall…", 2)
    expect(await until(h, "UNINSTALL REELFORGE")).toBe(true)
    expect(text(h)).toContain("Moved first to")
    expect(dialogText(h, "UNINSTALL REELFORGE")).toContain("(STUDIO_DRY_SYSTEM)") // the computer's settings are left alone here
    await clickBelow(h, "UNINSTALL REELFORGE", "Cancel")
    expect(text(h)).not.toContain("UNINSTALL REELFORGE")
    expect(asked()).toBeNull()
    await h.click("Uninstall…", 2)
    expect(await until(h, "UNINSTALL REELFORGE")).toBe(true)
    await h.type("night physics", 300)
    const y = rowOf(h, "Keep them")
    h.app.click(rows(h)[y]!.indexOf("█ Yes"), y) // Keep them: off
    await h.settle(300)
    expect(text(h)).toContain(`They go to the ${BIN} with the rest`)
    await clickBelow(h, "Type Night Physics", "Uninstall ReelForge")
    await closed(h)
    expect(asked()).toMatchObject({ do: "uninstall", keep: false })
    expect(h.exits.map((e) => e.code)).toEqual([75])
  })

  test("Move puts ReelForge in a folder of its own: the dialog says from where to where, then the launcher does it", async () => {
    const h = await onChannel()
    expect(text(h)).toContain("ReelForge's folder")
    await h.click("Move…", 2)
    expect(await until(h, "MOVE REELFORGE")).toBe(true)
    const f = text(h)
    for (const words of ["  from  ", "  to    ", "-home"]) expect(f).toContain(words)
    const flat = dialogText(h, "MOVE REELFORGE")
    for (const words of ["Moves ReelForge into a folder of its own", "nothing is copied"]) expect(flat).toContain(words)
    await clickBelow(h, "MOVE REELFORGE", "Cancel")
    expect(text(h)).not.toContain("MOVE REELFORGE")
    expect(asked()).toBeNull()
    await h.click("Move…", 2)
    expect(await until(h, "MOVE REELFORGE")).toBe(true)
    await h.click("Move ReelForge", 2)
    await closed(h)
    expect(asked()?.do).toBe("move")
    expect(asked()?.to).toMatch(/-home[\\/]ReelForge$/)
    expect(h.exits.map((e) => e.code)).toEqual([75]) // the launcher starts the move as it starts ReelForge again
    expect(existsSync(join(tmp, "my-studio", "answers.json"))).toBe(true) // nothing moved by the window itself
  })

  test("Move's question opens on Cancel: Enter twice on Move… moves nothing", async () => {
    const h = await onChannel()
    for (let i = 0; i < 80 && focused(h) !== "settings-move"; i++) await h.press("tab", 80)
    expect(focused(h)).toBe("settings-move")
    await h.press("enter")
    expect(await until(h, "MOVE REELFORGE")).toBe(true)
    expect(focused(h)).toBe("move-cancel") // the way out has the keyboard, not the button that moves
    await h.press("enter", 800) // a second Enter
    expect(text(h)).not.toContain("MOVE REELFORGE")
    expect(asked()).toBeNull()
    expect(h.exits).toEqual([])
    expect(focused(h)).toBe("settings-move") // and the keyboard is back where it was
  })

  test("with a browser connected to the extension, each dialog says the one thing that leaves for you to do in it", async () => {
    const h = await onChannel()
    /** What a dialog says, as one line; then Cancel. */
    const sayAbout = async (button: string, title: string) => {
      await h.click(button, 2)
      expect(await until(h, title)).toBe(true)
      // the whole note, scrolled through where the window is too short for it
      let words = dialogText(h, title)
      for (let i = 0; i < 6; i++) {
        const at = h.find(title)!
        h.app.wheel(at.x + 2, at.y + 3, "down")
        await h.settle(100)
        words += " " + dialogText(h, title)
      }
      await clickBelow(h, title, "Cancel")
      return words
    }
    // Nobody connected: not a word about it (the dialogs are long enough).
    for (const [button, title] of [
      ["Move…", "MOVE REELFORGE"],
      ["Factory reset…", "FACTORY RESET"],
      ["Uninstall…", "UNINSTALL REELFORGE"],
    ] as const)
      expect(await sayAbout(button, title)).not.toContain("extension")
    expect(await sayAbout("Uninstall…", "UNINSTALL REELFORGE")).toContain("are left alone.")
    // A browser connects (dashboard/extension_api.py's file, as it writes one; only its SHA-256 of the token is kept).
    mkdirSync(join(tmp, "dashboard", "data"), { recursive: true })
    writeFileSync(join(tmp, "dashboard", "data", "extension.json"), JSON.stringify({ app_id: "a", extension_ids: [], paired: [{ install: "chrome", name: "Chrome on this PC", token_sha256: "ab".repeat(32) }] }))
    expect(await sayAbout("Move…", "MOVE REELFORGE")).toContain("After the move, load the browser extension again from the new folder, and connect it again if it then says it isn't connected.")
    expect(await sayAbout("Factory reset…", "FACTORY RESET")).toContain("The browser extension stays in your browser, and has to be connected again afterwards.")
    const uninstall = await sayAbout("Uninstall…", "UNINSTALL REELFORGE")
    expect(uninstall).toContain("Uninstalling can't take the extension out of your browser: remove it yourself, on your browser's extensions page.")
    expect(uninstall).not.toContain("abab")
  })

  test(`Open in ${FILES} beside ReelForge's folder opens that folder`, async () => {
    const h = await onChannel()
    const opened = join(tmp, "opened.txt") // what the made-up open_folder was given (ui/test/settings_preload.py)
    await h.click(`Open in ${FILES}`, 2)
    for (let i = 0; i < 25 && !existsSync(opened); i++) await h.settle(200)
    expect(readFileSync(opened, "utf-8")).toBe(realpathSync.native(tmp))
    expect(text(h)).toContain("Move…") // still beside it, since this ReelForge isn't in a folder of its own
    expect(h.exits).toEqual([])
  })
})

describe("Background refresh on a channel that's set up", () => {
  const job = () => readFileSync(join(tmp, "job.txt"), "utf-8") // the made-up hourly job (ui/test/job_preload.py)

  /** The colour of the words on the row that has these words. */
  const colour = (h: Headless, words: string) => {
    const at = h.find(words)!
    return String(h.app.cell(at.x, at.y).fg)
  }

  test("the switch flips at once, says it's turning off until the hourly read is off, then turns it on again", async () => {
    const h = await onChannel("settings", [150, 64], "job_preload.py")
    expect(await until(h, /█.On/)).toBe(true)
    expect(text(h)).toContain("on: your stats update every hour, even with ReelForge closed")
    const y = rowOf(h, "Background refresh")
    h.app.click(rows(h)[y]!.indexOf("█ On"), y)
    await h.settle(150)
    expect(rows(h)[y]).toMatch(/█ +Off/) // at once, while the computer is still turning it off
    expect(text(h)).toContain("turning it off…")
    expect(await until(h, "off: your stats update only while ReelForge is open")).toBe(true)
    expect(job()).toBe("off")
    expect(rows(h)[y]).toMatch(/█ +Off/)
    expect(said().join("\n")).toContain("Background stats are off.")
    toasts.clear()
    expect(focused(h)).toBe("settings-stats") // the switch has the keyboard since the click
    await h.press("enter", 150)
    expect(rows(h)[y]).toMatch(/█ On/)
    expect(text(h)).toContain("turning it on…")
    expect(await until(h, "on: your stats update every hour, even with ReelForge closed")).toBe(true)
    expect(job()).toBe("on")
    expect(text(h)).not.toContain("turning it")
  })

  test("a problem with the hourly job's last read is drawn as a warning, and can be read to its end", async () => {
    // (ui/test/job_preload.py: the made-up job, which is on, with its last read marked as having had a problem. A
    // window that leaves the computer alone, as the other tests' windows do, has no job that is on, and nothing is
    // said about the last read of a job that's off.)
    const h = await onChannel("settings", [100, 72], "job_preload.py", { REELFORGE_TEST_JOB: "problem" })
    expect(await until(h, "had a problem (see data/refresh.log)")).toBe(true)
    expect(colour(h, "its last read, 0m ago, had a problem")).toBe(DASH.warn)
    expect(colour(h, "closes ReelForge and opens it again")).toBe(DASH.muted) // a row with nothing wrong
    // In a window too narrow for it, the warning goes on under itself instead of being cut at the panel's edge.
    const all = rows(h)
    const y = rowOf(h, "had a problem (see data/refresh.log)")
    expect(all[y - 1]).toContain("Background refresh")
    expect(all.slice(y + 1, y + 3).join(" ")).toContain("ReelForge closed") // the end of "on: your stats update …", under it
    expect(colour(h, "ReelForge closed")).toBe(DASH.warn)
    // Switched off, the row says it's off and nothing about what the job last did.
    const sy = rowOf(h, "Background refresh")
    h.app.click(rows(h)[sy]!.indexOf("█ On"), sy)
    expect(await until(h, "off: your stats update only while ReelForge is open")).toBe(true)
    expect(job()).toBe("off")
    expect(text(h)).not.toContain("had a problem")
    expect(colour(h, "off: your stats update only")).toBe(DASH.muted)
  })
})

describe("the keyboard on the Settings tab", () => {
  test("at 100x30, whatever Tab lands on is on screen, all the way round", async () => {
    const h = await settingsWindow([100, 30])
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      await h.press("tab", 90)
      const id = focused(h)
      if (!id || id.startsWith("profile-button") || /-button$|^inbox$/.test(id)) continue // the header's, always in view
      const at = placed.get(h.app.focused())!
      expect(at).toBeDefined()
      expect(at.y).toBeGreaterThanOrEqual(2) // under the header
      expect(at.y).toBeLessThan(29) // over the status bar
      seen.add(id)
    }
    expect(seen.size).toBeGreaterThanOrEqual(12) // the channel, the FAQ, the tab order, this computer, the profiles, the danger zone
  })

  test("the arrows in the FAQ keep the highlighted question on screen", async () => {
    const h = await settingsWindow([100, 24])
    const last = "Does ReelForge cost anything?"
    expect(text(h)).not.toContain(last)
    /** The words on the row lit as the FAQ's highlighted question. */
    const lit = () => {
      const all = h.screen()
      for (let y = 0; y < all.length; y++) {
        const row = all[y]!
        const x = [...row].findIndex((ch, i) => ch.trim() && String(h.app.cell(i, y).bg) === DASH.cursor)
        if (x >= 0) return rows(h)[y]!.trim()
      }
      return ""
    }
    for (let i = 0; i < 12 && focused(h) !== "settings-faq"; i++) await h.press("tab", 120)
    expect(lit()).toContain("Which model does my AI use")
    for (let i = 0; i < 20 && !lit().includes(last); i++) {
      await h.press("down", 120)
      expect(lit()).not.toBe("") // each question it moves to shows
    }
    expect(lit()).toContain(last)
  })

  test("Page Up and Page Down scroll the tab, with or without a button holding the keyboard", async () => {
    const h = await settingsWindow([100, 30])
    expect(text(h)).toContain("THIS CHANNEL")
    expect(text(h)).not.toContain("DANGER ZONE")
    for (let i = 0; i < 8 && !text(h).includes("DANGER ZONE"); i++) await h.press("pagedown", 150)
    expect(text(h)).toContain("DANGER ZONE")
    expect(text(h)).not.toContain("THIS CHANNEL")
    await h.press("tab", 150) // a button has the keyboard: the page still scrolls
    for (let i = 0; i < 8 && !text(h).includes("THIS CHANNEL"); i++) await h.press("pageup", 150)
    expect(text(h)).toContain("THIS CHANNEL")
  })
})

describe("typing the name", () => {
  test("matches in any case, with spaces squeezed, and never when empty", () => {
    expect(typedMatches("night  physics ", "Night Physics")).toBe(true)
    expect(typedMatches("Night", "Night Physics")).toBe(false)
    expect(typedMatches("", "")).toBe(false)
  })
})
