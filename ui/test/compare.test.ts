// The Compare tab, drawn without a terminal on demo data with its real Python side: the episodes and how they're
// sorted, the platform scoreboard, a chart for each platform with headings that fit, an episode picked, and the
// keyboard in a window too short for all of it.

import { afterEach, describe, expect, test } from "bun:test"
import { placed } from "../src/kit/control.ts"
import { until, window, type Headless, closeAll } from "./helpers.ts"

afterEach(closeAll)

/** The screen's rows with its pixels (the half and eighth blocks panels and charts are drawn in) as spaces. */
const words = (h: Headless) => h.screen().map((r) => r.replace(/[▀▁▂▃▄▅▆▇█]/g, " "))
const at = (h: Headless, text: string) => words(h).findIndex((r) => r.includes(text))
const listed = (h: Headless) => h.bridge.view<{ items: { id: string }[] }>("episodes")!.items.map((i) => i.id).join()

/** The platform charts' headings on screen: each row cut where one panel ends and the next starts. */
function headings(h: Headless): string[] {
  return words(h)
    .flatMap((r) => r.split(/ {4,}/))
    .map((cell) => cell.trim())
    .filter((cell) => /^(TikTok|YouTube|Instagram|X) {2}\S/.test(cell))
}

describe("the Compare tab", () => {
  test("the episodes beside the platform scoreboard, its bars, a chart for each platform, and the table", async () => {
    const h = await window("compare")
    const text = h.text()
    for (const word of ["EPISODES", "◆ Platform scoreboard", "PLATFORM SCOREBOARD", "MEDIAN VIEWS PER VIDEO", "LIKE RATE", "FOLLOWERS GAINED", "typical video, first"])
      expect(text).toContain(word)
    expect(text).toMatch(/\d[\d.]*K/) // the scoreboard's numbers (the demo's move with the clock)
    expect(at(h, "EPISODES")).toBe(at(h, "PLATFORM SCOREBOARD")) // side by side
    expect(words(h)[at(h, "MEDIAN VIEWS") + 1]).toMatch(/TikTok\s+.*\d/)
  })

  test("in an 80-column window the episodes go above the scoreboard, whose headings are no longer cut off", async () => {
    const h = await window("compare", [80, 24])
    expect(words(h)[at(h, "EPISODES")]).toContain("Newest   Oldest   Most views")
    expect(at(h, "EPISODES")).toBeLessThan(at(h, "PLATFORM SCOREBOARD  which platform is working"))
    expect(h.text()).toMatch(/MEDIAN VIEWS PER VIDEO · AT \d+ HOURS/) // (it ended "· AT 2" beside the list)
    expect(h.text()).toContain("◆ Platform scoreboard")
  })

  test("with nothing connected, it says so in words, as the other tabs do", async () => {
    // Its scoreboard was three headings with nothing under them.
    const h = await window("compare", [120, 30], false, { unconnected: ["tiktok", "youtube", "instagram", "x"] })
    expect(await until(h, "PLATFORM SCOREBOARD")).toBe(true)
    expect(h.text()).toContain("Connect an account on the Accounts tab to see your stats here.")
    for (const heading of ["MEDIAN VIEWS PER VIDEO", "LIKE RATE", "FOLLOWERS GAINED"]) expect(h.text()).not.toContain(heading)
  })

  test("Newest, Oldest and Most views beside Episodes sort the list, under the platform scoreboard", async () => {
    const h = await window("compare")
    const settled = async (ok: () => boolean) => {
      for (let i = 0; i < 25 && !ok(); i++) await h.settle(200)
    }
    expect(words(h)[at(h, "EPISODES")]).toContain("Newest   Oldest   Most views")
    const newest = listed(h).split(",")
    const oldest = [newest[0]!, ...newest.slice(1).reverse()].join()
    await h.click(" Oldest ", 2)
    await settled(() => listed(h) === oldest)
    expect(listed(h)).toBe(oldest)
    await h.click(" Most views ", 2)
    expect(await until(h, /\d\.\dK 4\/4/)).toBe(true) // each episode's views beside it
    expect(h.text()).toContain("◆ Platform scoreboard")
    await h.click(" Newest ", 2)
    await settled(() => listed(h) === newest.join())
    expect(listed(h)).toBe(newest.join())
  })

  test("a click on an episode shows it on every platform; the scoreboard comes back from the top of the list", async () => {
    const h = await window("compare")
    const second = words(h)[at(h, "◆ Platform scoreboard") + 1]!.trim().slice(0, 16)
    await h.click(second, 1)
    expect(await until(h, "EPISODE  ")).toBe(true)
    expect(h.text()).not.toContain("MEDIAN VIEWS PER VIDEO")
    await h.click("◆ Platform scoreboard", 2)
    expect(await until(h, "MEDIAN VIEWS PER VIDEO")).toBe(true)
  })

  test("a platform chart's heading loses whole pieces where it doesn't fit, and never ends in a loose ·", async () => {
    // " · 249 likes · " was one piece: in a window 120 columns wide X's heading read "X  12.9K views · 249 likes ·",
    // and at 80 "… · 249 likes · 0.7×", without the "typical" that says what the 0.7× is of.
    const h = await window("compare", [180, 50])
    const looked: string[] = []
    const check = async (size: [number, number]) => {
      h.app.resize(...size)
      await h.settle(600)
      expect(headings(h).length).toBeGreaterThan(1) // (the second row of charts may be further down)
      for (const cell of headings(h)) {
        looked.push(cell)
        expect(cell).not.toMatch(/·$/)
        if (cell.includes("×")) expect(cell).toMatch(/ · (\d+(\.\d+)?|—)× typical$/)
      }
    }
    for (const size of [[180, 50], [120, 50], [80, 50]] as [number, number][]) await check(size) // the typical video's
    expect(looked.some((c) => /typical video, first \w+ · \S+ views by/.test(c))).toBe(true)
    const episode = h.bridge.view<{ items: { id: string }[] }>("episodes")!.items.find((i) => String(i.id).startsWith("ep-"))!
    await h.bridge.call("show_episode", Number(String(episode.id).slice(3))) // as a click on it in the list does
    expect(await until(h, "EPISODE  ")).toBe(true)
    looked.length = 0
    for (const size of [[180, 50], [120, 50], [80, 50]] as [number, number][]) await check(size)
    expect(looked.some((c) => /\d× typical$/.test(c))).toBe(true) // where there is room, the score shows, whole
    expect(looked.some((c) => /^X {2}\S+ views · \S+ likes$/.test(c))).toBe(true) // and where there isn't, it goes
  })

  test("pointing at a platform's chart reads that hour's views", async () => {
    const h = await window("compare")
    const title = h.find("TikTok  typical")!
    h.app.input(`\x1b[<35;${title.x + 31};${title.y + 6}M`) // the pointer moves over the chart (no button held)
    await h.settle(300)
    expect(words(h)[title.y]).toMatch(/^.*at \d+h\s+TikTok [\d.]+K?/)
  })

  test("in a window too short for all of it, whatever Tab lands on is brought into view", async () => {
    const h = await window("compare", [120, 30])
    const rows = h.screen().length
    const seen = new Set<string>()
    for (let i = 0; i < 16; i++) {
      await h.press("tab", 120)
      const id = h.app.focused()
      const rect = placed.get(id)
      if (!rect || id.startsWith("nowhere") || id.startsWith("profile") || id.endsWith("-button/face") || id.startsWith("inbox")) continue
      seen.add(id)
      expect(rect.y).toBeGreaterThanOrEqual(2)
      expect(rect.y).toBeLessThan(rows - 1)
    }
    for (const id of ["episode-sort/face", "episode-list/face", "compare-table/face"]) expect(seen).toContain(id)
  })
})
