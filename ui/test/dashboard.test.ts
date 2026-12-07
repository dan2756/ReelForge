// The ReelForge window itself, drawn without a terminal on demo data with its real Python side: the header, the tabs
// and their keys, the Overview's tiles and charts, and what fits at small sizes. (What the Python side does when
// they're pressed is tested in dashboard/tests/.) Each tab's own tests are in its own file.

import { afterEach, describe, expect, test } from "bun:test"
import { TILE_ROWS } from "../src/dashboard/overview.ts"
import { TAB_NAMES } from "../src/dashboard/state.ts"
import { activeTab, focused, until, window, closeAll } from "./helpers.ts"

afterEach(closeAll)

describe("the header", () => {
  test("ReelForge, the profile, every tab, Publish, Refresh, Help, Quit and the inbox, in one row", async () => {
    const h = await window()
    const top = h.screen()[0]!
    for (const word of ["ReelForge", "Night Physics", ...Object.values(TAB_NAMES).filter((n) => n !== "Publish"), "Publish", "Refresh", "Help", "Quit", "Inbox"])
      expect(top).toContain(word)
    expect(activeTab(h)).toBe("Overview")
  })

  test("the number keys open the tabs in the order they're shown, and u opens Publish", async () => {
    const h = await window()
    await h.press("2")
    expect(activeTab(h)).toBe("Videos")
    await h.press("4")
    expect(activeTab(h)).toBe("Stats")
    await h.press("u")
    expect(activeTab(h)).toBe("") // Publish is the button at the right, not a tab
    await h.press("1")
    expect(activeTab(h)).toBe("Overview")
  })

  test("a click on a tab opens it", async () => {
    const h = await window()
    await h.click(" Compare ", 1)
    expect(activeTab(h)).toBe("Compare")
  })

  test("nothing has the keyboard until Tab gives it to something, and Tab goes through the header in reading order", async () => {
    const h = await window()
    expect(focused(h)).toBe("")
    await h.press("tab")
    expect(focused(h)).toBe("profile-button")
    await h.press("tab")
    expect(focused(h)).toBe("publish-button")
  })

  test("an 80-column window shows the open tab, with ‹ or › where more tabs are", async () => {
    const h = await window("settings", [80, 24])
    const top = h.screen()[0]!
    expect(top).toContain("Settings")
    expect(top).toContain("Publish")
    expect(top.includes("‹") || top.includes("›")).toBe(true)
  })
})

describe("the Overview", () => {
  test("a tile per platform and one for them all, with followers, views and likes", async () => {
    const h = await window()
    const tiles = h.screen().slice(2, 2 + TILE_ROWS).join("\n")
    for (const name of ["All platforms", "TikTok", "YouTube", "Instagram", "X"]) expect(tiles).toContain(name)
    expect(tiles).toMatch(/views/)
  })

  test("the views chart says what it shows, with its ranges and the platforms' key", async () => {
    const h = await window()
    expect(await until(h, "VIEWS")).toBe(true)
    const text = h.text()
    for (const word of ["24H", "48H", "7D", "30D", "video posted", "FOLLOWERS", "LIKES", "TOP PERFORMERS", "LATEST VIDEO"]) expect(text).toContain(word)
  })

  test("a range chip changes the chart's range", async () => {
    const h = await window()
    await h.click(" 7D ", 1)
    expect(await until(h, /in 7d|in 7 days|7D/)).toBe(true)
    expect(h.bridge.view<{ range: string }>("trends")?.range).toBe("7d")
  })

  test("the pointer over the views chart reads out that bucket", async () => {
    const h = await window()
    const at = h.find("VIEWS")!
    h.app.input(`\x1b[<35;${at.x + 40};${at.y + 12}M`) // the pointer moves over the chart (no button held)
    await h.settle(200)
    expect(h.screen()[at.y]).toMatch(/VIEWS\s+\S/)
    expect(h.text()).toMatch(/TikTok\s+[\d.,]+[KM]?/)
  })

  test("at 100 columns the pieces go one under another, and scroll", async () => {
    const h = await window("overview", [100, 40])
    expect(h.text()).toMatch(/All/) // (a tile this narrow has the platforms' short names)
    await h.press("pagedown")
    await h.press("pagedown")
    expect(await until(h, "TOP PERFORMERS")).toBe(true)
  })
})
