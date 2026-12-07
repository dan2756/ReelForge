// The window's own dialogs, drawn without a terminal on demo data with its real Python side: the help (? and the
// header's Help, Esc closes it, Page Up and Page Down scroll it), the keyboard going back to what had it when a dialog
// closes, Remove on the Publish tab, and Fix episode on the Videos tab (its list has the keyboard, and in a window 24
// rows tall the list gives way, not the words above it). The Accounts tab's dialogs are in accounts.test.ts.

import { afterEach, describe, expect, test } from "bun:test"
import { focused, until, window, type Headless, closeAll } from "./helpers.ts"
import { ownData } from "./scratch.ts"

afterEach(closeAll)

const rows = (h: Headless) => h.screen().map((r) => r.replace(/▀/g, " "))
const frame = (h: Headless) => rows(h).join("\n")
const demo = (tab: string, size: [number, number] = [180, 50]) => window(tab, size, false, {}, ownData())

describe("the help", () => {
  test("? opens it, Esc closes it", async () => {
    const h = await demo("overview")
    await h.type("?", 300)
    expect(frame(h)).toContain("HOW REELFORGE WORKS")
    expect(frame(h)).toContain("Overview (1)") // each tab with the number that opens it
    await h.press("escape")
    expect(frame(h)).not.toContain("HOW REELFORGE WORKS")
  })

  test("Help in the header opens it with Close holding the keyboard: Enter closes it", async () => {
    const h = await demo("updates")
    for (let i = 0; i < 2; i++) await h.press("tab")
    await h.click("? Help", 2)
    expect(frame(h)).toContain("HOW REELFORGE WORKS")
    expect(focused(h)).toBe("help-close")
    await h.press("enter")
    expect(frame(h)).not.toContain("HOW REELFORGE WORKS")
  })

  test("Page Up and Page Down scroll it, longer than its dialog, and leave the tab under it alone", async () => {
    const h = await demo("accounts", [120, 30])
    const tab = rows(h)[5]
    await h.type("?", 400)
    expect(frame(h)).toContain("HOW REELFORGE WORKS")
    const keys = "move between buttons, lists and fields"
    expect(frame(h).replace(/\s+/g, " ")).not.toContain(keys) // the keys are at its end
    for (let i = 0; i < 30 && !frame(h).replace(/\s+/g, " ").includes(keys); i++) await h.press("pagedown", 100)
    expect(frame(h).replace(/\s+/g, " ")).toContain(keys)
    for (let i = 0; i < 30 && !frame(h).includes("Overview (1)"); i++) await h.press("pageup", 100)
    expect(frame(h)).toContain("Overview (1)")
    await h.press("escape", 300)
    expect(rows(h)[5]).toBe(tab) // the tab is where it was
  })
})

describe("the keyboard and dialogs", () => {
  test("a dialog that closes gives the keyboard back to the button that had it", async () => {
    const h = await demo("updates")
    for (let i = 0; i < 12 && focused(h) !== "update-page"; i++) await h.press("tab")
    expect(focused(h)).toBe("update-page") // Release page →
    await h.type("?", 300)
    expect(frame(h)).toContain("HOW REELFORGE WORKS")
    expect(focused(h)).toBe("help-close") // the dialog's own button, while it's open
    await h.press("enter")
    expect(frame(h)).not.toContain("HOW REELFORGE WORKS")
    expect(focused(h)).toBe("update-page")
  })

  test("Tab moves between a dialog's buttons only, and Enter presses one", async () => {
    const h = await demo("publish", [200, 56])
    expect(await until(h, " Remove ")).toBe(true)
    await h.click(" Remove ", 2)
    expect(await until(h, "REMOVE VIDEO")).toBe(true)
    expect(focused(h)).toBe("rm-cancel") // Cancel first
    const seen = new Set<string>()
    for (let i = 0; i < 6; i++) {
      await h.press("tab", 80)
      seen.add(focused(h))
    }
    expect([...seen].sort()).toEqual(["rm-cancel", "rm-hide", "rm-recycle"])
    while (focused(h) !== "rm-cancel") await h.press("tab", 80)
    await h.press("enter")
    expect(frame(h)).not.toContain("REMOVE VIDEO")
  })
})

describe("a video's dialogs", () => {
  test("Remove asks what to do with the picked video; Cancel leaves it", async () => {
    const h = await demo("publish", [200, 56])
    expect(await until(h, " Remove ")).toBe(true)
    await h.click(" Remove ", 2)
    expect(await until(h, "REMOVE VIDEO")).toBe(true)
    expect(frame(h)).toContain("demo_everyone_jumps.mp4")
    expect(frame(h)).toMatch(/▐ Cancel ▌ +▐ Hide from list ▌ +▐ Move to (Recycle Bin|Trash) ▌/)
    await h.click(" Cancel ", 2)
    expect(frame(h)).not.toContain("REMOVE VIDEO")
    expect(frame(h)).toContain("demo_everyone_jumps.mp4")
  })

  test("Fix episode lists the videos to file a post under; Esc closes it", async () => {
    const h = await demo("videos")
    expect(await until(h, " Fix episode ")).toBe(true) // (the videos come a moment after the window, on a busy computer)
    await h.click(" Fix episode ", 2)
    expect(await until(h, "WHICH VIDEO IS THIS?")).toBe(true)
    expect(frame(h)).toContain("Not one of my videos")
    await h.press("escape")
    expect(frame(h)).not.toContain("WHICH VIDEO IS THIS?")
  })

  test("Fix episode opens with its list holding the keyboard: the arrows move, Enter picks", async () => {
    const h = await demo("videos")
    expect(await until(h, " Fix episode ")).toBe(true) // (the videos come a moment after the window, on a busy computer)
    await h.click(" Fix episode ", 2)
    expect(await until(h, "WHICH VIDEO IS THIS?")).toBe(true)
    expect(focused(h)).toBe("episode-choices")
    /** The option the list's lit edge is on, inside the dialog. */
    const lit = () => {
      const lines = rows(h)
      const top = lines.findIndex((r) => r.includes("WHICH VIDEO IS THIS?"))
      return lines.slice(top + 1).find((r) => r.includes("▌ "))?.trim() ?? ""
    }
    const first = lit()
    expect(first).not.toBe("")
    await h.press("up", 300) // no click and no Tab first (it opens on the post's own video, never the first choice)
    expect(lit()).not.toBe(first)
    await h.press("enter", 500)
    expect(frame(h)).not.toContain("WHICH VIDEO IS THIS?")
  })

  test("in a window 24 rows tall it keeps its words whole and its buttons in view: the list gives way, not the lines above it", async () => {
    const h = await demo("videos", [80, 24])
    expect(await until(h, " Fix episode ")).toBe(true) // (the videos come a moment after the window, on a busy computer)
    await h.click(" Fix episode ", 2)
    expect(await until(h, "WHICH VIDEO IS THIS?")).toBe(true)
    const flat = frame(h).replace(/[│┃]/g, " ").replace(/\s+/g, " ")
    expect(flat).toContain("ReelForge matches posts to videos by their caption. If it got this one wrong, pick the right video")
    expect(frame(h)).toContain("Not one of my videos")
    expect(frame(h)).toMatch(/▐ Cancel ▌ +▐ This one ▌/)
  })
})
