// The Videos tab, drawn without a terminal on demo data with its real Python side: the chips over the table and where
// they go in a narrow window, sorting, the highlighted video and its views-since-posting chart, its badges, the keys in
// the table, and Fix episode's dialog.

import { afterEach, describe, expect, test } from "bun:test"
import { fit, fitRows } from "../src/lib/fit.ts"
import { plain, type Parts } from "../src/lib/styled.ts"
import { clipped } from "../src/dashboard/videos.ts"
import { toasts } from "../src/kit/panel.ts"
import { activeTab, focused, until, window, type Headless, closeAll } from "./helpers.ts"

afterEach(closeAll)

/** How far down the table the highlighted row is: the one with the lit edge (-1: none). */
function highlighted(h: Headless): number {
  const lines = h.screen()
  const head = lines.findIndex((r) => r.includes("Views 12h"))
  return lines.slice(head + 1).findIndex((r) => r.includes("▌●"))
}

/** The highlighted row as drawn: its platform and the start of its title. */
const litRow = (h: Headless) => (h.screen().find((r) => r.includes("▌●")) ?? "").replace(/\s+/g, " ").slice(0, 30)

/** Tab until the table has the keyboard. */
async function tabToTable(h: Headless) {
  for (let i = 0; i < 20 && focused(h) !== "videos-table"; i++) await h.press("tab")
  expect(focused(h)).toBe("videos-table")
}

/** Put the highlight on the newest video: sorted by Age the oldest come first, so End lands on it. Fix episode lists
 * the videos newest first under "Not one of my videos", so its dialog then opens on its second row at any hour. Left
 * alone, the highlight is on the demo's top video by score, and which one that is follows the clock (dashboard/demo.py
 * posts at 11 am and 7 pm). */
async function highlightNewestVideo(h: Headless) {
  await h.click("Age", 1) // its header: the table is sorted by it
  expect(await until(h, "Age ▼")).toBe(true)
  await tabToTable(h)
  await h.press("end", 500)
}

describe("the Videos tab", () => {
  test("the table, the chips over it, and the highlighted video's views since posting under it", async () => {
    const h = await window("videos")
    const text = h.text()
    for (const word of ["SHOW", "All", "TikTok", "Open post", "Fix episode", "Export CSV", "Title", "Views 12h", "Score", "VIEWS SINCE POSTING", "this video", "typical"])
      expect(text).toContain(word)
    expect(text).toMatch(/\d+h {2,}/) // the hours since posting along the chart's foot
    expect(highlighted(h)).toBe(0)
  })

  test("in an 80-column window it keeps Open post, Fix episode and Export CSV, on a row under Show", async () => {
    const h = await window("videos", [80, 24])
    toasts.clear() // (a pop-up from the demo, at the top right, covers most of a window this narrow)
    await h.settle(100)
    const lines = h.screen()
    const show = lines.findIndex((r) => r.includes("SHOW"))
    expect(lines[show + 1]).toContain("Open post   Fix episode   Export CSV") // (they were left out: no room on Show's row)
    await h.click(" Fix episode ", 2)
    expect(await until(h, "WHICH VIDEO IS THIS?")).toBe(true)
  })

  test("the wheel scrolls the table, and it stays where the wheel put it", async () => {
    const h = await window("videos", [140, 30])
    const head = h.screen().findIndex((r) => r.includes("Views 12h"))
    const first = () => (h.screen()[head + 1] ?? "").replace(/\s+/g, " ").slice(0, 40)
    const before = first()
    for (let i = 0; i < 3; i++) h.app.wheel(30, head + 3, "down")
    await h.settle(400)
    const after = first()
    expect(after).not.toBe(before) // it scrolled: the highlighted first row is out of view now
    await h.settle(600)
    expect(first()).toBe(after) // ... and nothing pulled it back to the highlighted row
  })

  test("a header sorts, and again flips the order", async () => {
    const h = await window("videos")
    expect(h.text()).not.toContain("Views 12h ▼")
    await h.click("Views 12h", 2)
    expect(await until(h, "Views 12h ▼")).toBe(true)
    await h.click("Views 12h ▼", 2)
    expect(await until(h, "Views 12h ▲")).toBe(true)
  })

  test("a chip on Show filters the table to one platform", async () => {
    const h = await window("videos")
    await h.click(" YouTube ", 2)
    expect(await until(h, /▌● YT/)).toBe(true)
    const rows = h.screen().filter((r) => /● (TT|YT|IG|X )/.test(r))
    expect(rows.length).toBeGreaterThan(2)
    expect(rows.every((r) => r.includes("● YT"))).toBe(true)
  })

  test("the highlighted video stays highlighted when you leave the tab and come back", async () => {
    const h = await window("videos")
    const keys = h.bridge.view<{ rows: { key: string }[] }>("videos")!.rows.map((r) => r.key)
    const charted = () => h.bridge.view<{ key: string | null }>("detail")?.key
    expect(highlighted(h)).toBe(0)
    await tabToTable(h)
    await h.press("down", 200)
    await h.press("down", 200)
    for (let i = 0; i < 25 && charted() !== keys[2]; i++) await h.settle(200)
    expect(highlighted(h)).toBe(2)
    expect(charted()).toBe(keys[2]!) // the chart under the table is the third video's
    await h.press("1")
    await h.press("2", 500)
    expect(activeTab(h)).toBe("Videos")
    expect(highlighted(h)).toBe(2) // (it went back to the first row, over the third video's chart)
    expect(charted()).toBe(keys[2]!)
  })

  test("pointing at the chart reads that hour's views, against the typical video's", async () => {
    const h = await window("videos")
    const title = h.find("VIEWS SINCE POSTING")!
    const before = h.screen()[title.y]
    h.app.input(`\x1b[<35;${title.x + 41};${title.y + 6}M`) // the pointer moves over the chart (no button held)
    await h.settle(300)
    const line = h.screen()[title.y]!
    expect(line).not.toBe(before)
    expect(line).toMatch(/VIEWS SINCE POSTING\s+at \d+[hd]/)
    expect(line).toMatch(/× typical/)
  })

  test("pointing at the badges shows what they are, over the chart", async () => {
    const h = await window("videos")
    const badge = "Your best TikTok video yet for views"
    h.bridge.emit("video_badges", { line: [[[[`★ ${badge}`, "bold #ffcc33"], ["  +1.2K so far · #1 of 30   ", "#8b93a1"]], 0]] })
    expect(await until(h, badge)).toBe(true)
    const at = h.find(badge)!
    h.app.input(`\x1b[<35;${at.x + 3};${at.y + 1}M`)
    await h.settle(300)
    expect(h.text()).toContain("Badges compare you with yourself")
    h.app.input(`\x1b[<35;2;${h.screen().length}M`)
    await h.settle(300)
    expect(h.text()).not.toContain("Badges compare you with yourself")
  })
})

describe("its table and the keyboard", () => {
  test("Page Up and Page Down move through its rows while it has the keyboard", async () => {
    const h = await window("videos", [140, 30])
    await tabToTable(h)
    const first = litRow(h)
    await h.press("pagedown", 300)
    expect(litRow(h)).toContain("▌●")
    expect(litRow(h)).not.toBe(first) // the highlight moved down a page of rows
    expect(highlighted(h)).toBeGreaterThan(2)
  })

  test("a table that gets shorter keeps its highlighted row in view", async () => {
    const h = await window("videos", [140, 34])
    await tabToTable(h)
    await h.press("pagedown", 400)
    const row = litRow(h)
    expect(row).toContain("▌●")
    for (const rows of [30, 26, 24]) {
      h.app.resize(140, rows)
      await h.settle(400)
      expect(litRow(h)).toBe(row)
    }
  })
})

describe("Fix episode", () => {
  test("lists the videos to file a post under; Esc closes it", async () => {
    const h = await window("videos")
    await h.click(" Fix episode ", 2)
    expect(await until(h, "WHICH VIDEO IS THIS?")).toBe(true)
    expect(h.text()).toContain("Not one of my videos")
    await h.press("escape", 300)
    expect(h.text()).not.toContain("WHICH VIDEO IS THIS?")
  })

  test("opens with its list holding the keyboard: the arrows move, Enter picks", async () => {
    const h = await window("videos")
    await highlightNewestVideo(h)
    await h.click(" Fix episode ", 2)
    expect(await until(h, "WHICH VIDEO IS THIS?")).toBe(true)
    /** The option the list's lit edge is on, inside the dialog. */
    const lit = () => {
      const lines = h.screen()
      const top = lines.findIndex((r) => r.includes("WHICH VIDEO IS THIS?"))
      return lines.slice(top).find((r) => r.includes("▌ "))?.trim() ?? ""
    }
    const first = lit()
    expect(first).not.toBe("")
    await h.press("down", 300) // no click and no Tab first
    expect(lit()).not.toBe(first)
    await h.press("enter", 500)
    expect(h.text()).not.toContain("WHICH VIDEO IS THIS?")
  })

  test("in a window 24 rows tall it keeps its words whole and its buttons in view: the list gives way", async () => {
    const h = await window("videos", [80, 24])
    await highlightNewestVideo(h)
    await h.click(" Fix episode ", 2)
    expect(await until(h, "WHICH VIDEO IS THIS?")).toBe(true)
    const flat = h.text().replace(/[│┃▀▁▂▃▄▅▆▇█]/g, " ").replace(/\s+/g, " ") // (the window behind it is pixels)
    expect(flat).toContain("ReelForge matches posts to videos by their caption. If it got this one wrong, pick the right video")
    expect(h.text()).toContain("Not one of my videos")
    expect(h.text()).toMatch(/Cancel .*This one/)
  })
})

describe("its pieces", () => {
  test("the chips that always show go on a second row before any of them is left out", () => {
    const parts: Parts = [
      [[["SHOW  All   TikTok   YouTube   Instagram   X    ", ""]], 0],
      [[["Open post   Fix episode   Export CSV", ""]], 0],
      [[["    36 videos · click a header to sort", ""]], 1],
    ]
    expect(fitRows(parts, 130).map(plain)).toEqual(["SHOW  All   TikTok   YouTube   Instagram   X    Open post   Fix episode   Export CSV    36 videos · click a header to sort"])
    expect(fitRows(parts, 100).map(plain)).toEqual(["SHOW  All   TikTok   YouTube   Instagram   X    Open post   Fix episode   Export CSV"]) // the hint goes first
    expect(fitRows(parts, 76).map(plain)).toEqual(["SHOW  All   TikTok   YouTube   Instagram   X    ", "Open post   Fix episode   Export CSV"])
    expect(plain(fit(parts, 76))).not.toContain("Export CSV") // (one row left them out)
  })

  test("a chart's title is cut the way a reader expects: the aside at its end first, then after a whole word", () => {
    const title: [string, string?][] = [["VIEWS SINCE POSTING  ", "bold"], ["━ this video", "#25f4ee"], [" What if your coffee doubled in size?", ""], [" · 392.5K views", ""]]
    expect(plain(clipped(title, 200))).toBe("VIEWS SINCE POSTING  ━ this video What if your coffee doubled in size? · 392.5K views")
    expect(plain(clipped(title, 70))).toBe("VIEWS SINCE POSTING  ━ this video What if your coffee doubled in size?")
    expect(plain(clipped(title, 55))).toBe("VIEWS SINCE POSTING  ━ this video What if your coffee…")
  })
})
