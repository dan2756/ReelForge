// The notifications drawer, drawn without a terminal on demo data with its real Python side: the inbox and n open and
// close it, Esc closes it, a notification's × deletes it, Delete and Backspace delete the highlighted one, a click
// goes to what it's about, the keyboard goes into it as it opens (and comes back as it closes), and its words fit. The
// same four notifications at any hour (notes_preload.py): the demo's own depend on the clock. Then the pop-ups.

import { afterEach, describe, expect, test } from "bun:test"
import { DRAWER_WIDTH } from "../src/dashboard/drawer.ts"
import type { TableView } from "../src/dashboard/types.ts"
import { activeTab, focused, window, type Headless, closeAll } from "./helpers.ts"
import { ownData } from "./scratch.ts"

afterEach(closeAll)

// newest first: a finished video, a video past 100K views (on TikTok, so a click shows it on the Videos tab), the
// update, and a followers milestone that's been read
const NOTES = ["A new video is ready to post", "A video passed 100K views on TikTok", /^ReelForge \S+ is out$/, "TikTok passed 10K followers"]

const frame = (h: Headless) => h.screen().map((r) => r.replace(/▀/g, " ")).join("\n")
const titles = (h: Headless) => h.bridge.view<{ items: { title: [string, string][] }[] }>("notes")!.items.map((n) => n.title.map((s) => s[0]).join(""))

/** The demo with the drawer open, on the same notifications at any hour. */
const drawer = (tab = "overview", size: [number, number] = [180, 50], open = true) => window(tab, size, open, {}, ownData("notes_preload.py"))

/** Wait (up to 5 s) for something to be so. */
async function wait(h: Headless, ok: () => boolean) {
  for (let i = 0; i < 25 && !ok(); i++) await h.settle(200)
}

describe("opening and closing it", () => {
  test("the inbox sits in the top right corner with the unread count, and opens and closes the drawer", async () => {
    const h = await window("overview", [122, 30], false, {}, ownData())
    expect(h.screen()[0]).toMatch(/Inbox ▐\d+▌\s*$/) // the unread count's pill, at the corner
    expect(frame(h)).not.toContain("NOTIFICATIONS")
    await h.click("Inbox", 1)
    expect(frame(h)).toContain("NOTIFICATIONS")
    await h.click("Inbox", 1)
    expect(frame(h)).not.toContain("NOTIFICATIONS")
  })

  test("n opens and closes the notifications, as the inbox does", async () => {
    const h = await window("overview", [122, 30], false, {}, ownData())
    await h.press("n")
    expect(frame(h)).toContain("NOTIFICATIONS")
    await h.press("n")
    expect(frame(h)).not.toContain("NOTIFICATIONS")
  })

  test("Esc closes it", async () => {
    const h = await drawer()
    expect(frame(h)).toContain("NOTIFICATIONS")
    await h.press("escape")
    expect(frame(h)).not.toContain("NOTIFICATIONS")
  })

  test("beside the tab in a wide window, over it in a narrow one", async () => {
    const h = await drawer("overview", [180, 50])
    const left = h.find("NOTIFICATIONS")!.x
    const tab = frame(h)
      .split("\n")
      .slice(2, 10)
      .map((r) => r.slice(0, left - 4))
      .join("\n")
    expect(tab).toContain("All") // the tab, made narrower beside it, all of its tiles there
    expect(tab).toContain("X followers")
    h.app.resize(120, 30)
    await h.settle(500)
    expect(h.find("NOTIFICATIONS")!.x).toBe(120 - DRAWER_WIDTH + 2) // over the tab: its right edge
  })
})

describe("the notifications", () => {
  test("a notification's × deletes it without opening it", async () => {
    const h = await drawer("overview", [180, 50])
    const before = titles(h)
    const at = h.find(before[0]!.slice(0, 20))!
    h.app.click([...h.screen()[at.y]!].lastIndexOf("×"), at.y) // its ×, beside its title
    await h.settle(500)
    await wait(h, () => titles(h).length === before.length - 1)
    expect(titles(h)).toEqual(before.slice(1))
    expect(activeTab(h)).toBe("Overview")
  })

  test("Delete deletes the highlighted one, and Backspace (a Mac's delete) the next; a click opens what it's about", async () => {
    const h = await drawer("overview", [180, 50])
    const before = titles(h)
    expect(before.length).toBe(NOTES.length)
    before.forEach((title, i) => expect(title).toMatch(NOTES[i]!))
    h.bridge.emit("focus", { id: "notes-list" }) // the list has the keyboard
    await h.settle(200)
    await h.press("home")
    for (let i = 0; i < 2; i++) await h.press("down", 200) // the highlight, down to the update's
    await h.press("delete")
    await wait(h, () => titles(h).length === 3)
    expect(titles(h)).toEqual([before[0]!, before[1]!, before[3]!])
    expect(activeTab(h)).toBe("Overview") // deleted, not opened
    await h.press("backspace") // the highlight moved on to the next one, which goes too
    await wait(h, () => titles(h).length === 2)
    expect(titles(h)).toEqual([before[0]!, before[1]!])
    await h.click("A video passed 100K", 2) // one click goes to what it's about
    await wait(h, () => activeTab(h) === "Videos")
    expect(activeTab(h)).toBe("Videos")
  })

  test("a notification's line that exactly fills the drawer keeps its last letter", async () => {
    // The words were wrapped to one column more than is drawn (the list's scrollbar column): "…doubled in size ever"
    // for "every".
    const h = await drawer("overview", [120, 30])
    const notes = h.bridge.view<{ items: { body: string }[] }>("notes")!.items.filter((n) => n.body)
    expect(notes.length).toBeGreaterThan(0)
    const drawn = h
      .screen()
      .map((r) => [...r].slice(120 - DRAWER_WIDTH).join(""))
      .join(" ")
      .replace(/[▀┃│▌×]/g, " ")
      .replace(/\s+/g, " ")
    // (the start of each body: as far as its first two rows go, whatever the numbers after it are today)
    for (const n of notes.slice(0, 3)) expect(drawn).toContain(n.body.replace(/\s+/g, " ").slice(0, 44))
  })
})

describe("the keyboard", () => {
  /** Tab to the Top performers table's headings, where Enter sorts it. */
  async function toHeadings(h: Headless) {
    for (let i = 0; i < 30 && focused(h) !== "top-table-head"; i++) await h.press("tab", 60)
    expect(focused(h)).toBe("top-table-head")
  }
  const sorted = (h: Headless) => (h.bridge.view<TableView>("top")?.columns ?? []).map((c) => c.label.map((s) => s[0]).join("")).find((l) => /[▲▼]/.test(l))

  test("goes into the drawer as it opens, on the newest one, so n then Enter opens it, and never sorts the tab under it", async () => {
    // (The keyboard used to move in a moment after the drawer opened: n then Enter, fast, sorted the table under it.)
    const h = await drawer("overview", [180, 50], false)
    await toHeadings(h)
    const before = sorted(h)
    h.app.press("n")
    h.app.press("enter") // no pause at all
    await h.settle(600)
    expect(sorted(h)).toBe(before) // not the tab's...
    expect(h.bridge.view<{ items: { read: boolean }[] }>("notes")!.items[0]!.read).toBe(true) // ... the drawer's: the newest, opened
  })

  test("... while the window's own keys go on to the window: n then n opens and closes it, and the keyboard comes back", async () => {
    const h = await drawer("overview", [180, 50], false)
    await toHeadings(h)
    // with no pause between them, as a quick hand sends them (sent in one read they're a burst, which the window's own
    // keys leave alone)
    h.app.press("n")
    h.app.advance(400) // (the drawer slides in: no key waits for it)
    expect(frame(h)).toContain("NOTIFICATIONS")
    h.app.press("n")
    await h.settle(600)
    expect(frame(h)).not.toContain("NOTIFICATIONS")
    expect(focused(h)).toBe("top-table-head") // the keyboard is back where it was
    h.app.press("n")
    h.app.press("3") // the third tab along, while the drawer's list has the keyboard
    await h.settle(600)
    expect(activeTab(h)).toBe("Compare")
  })

  test("over the tab, Tab stays in the drawer", async () => {
    const h = await drawer("overview", [120, 30])
    for (let i = 0; i < 6; i++) {
      await h.press("tab", 60)
      expect(focused(h)).toMatch(/^notes/)
    }
  })

  test("Clear all leaves the keyboard on Close, and the mascot asleep over what it says", async () => {
    const h = await drawer("overview", [180, 50])
    await h.click(" Clear all ", 2)
    await wait(h, () => titles(h).length === 0)
    expect(titles(h)).toEqual([])
    expect(frame(h)).toContain("Nothing yet.")
    expect(focused(h)).toBe("notes-close") // not nowhere
  })
})

describe("pop-ups", () => {
  test("a click anywhere on the pop-ups closes one, even on the row between two: nothing under them shows through", async () => {
    const h = await window("accounts", [180, 50], false, { unconnected: ["x"] }, ownData())
    for (const n of [1, 2]) h.bridge.emit("toast", { title: `Pop-up ${n}`, body: "It stays until it's clicked.", timeout: 60 })
    await h.settle(500)
    const at = h.find("Pop-up 1")!
    h.app.click(at.x, at.y + 3) // under its title: its line, its padding, then the row between the two
    await h.settle(600)
    expect(frame(h)).not.toContain("Pop-up 1")
    expect(frame(h)).toContain("Pop-up 2")
  })
})
