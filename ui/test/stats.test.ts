// The Stats tab, drawn without a terminal on demo data with its real Python side: the pills that put a platform
// in or out of the totals, the ranges, the hover read-out, the breakdowns, and how it fits windows big and small.
// (What the Python side adds up is tested in dashboard/tests/test_totals.py.)

import { afterEach, describe, expect, test } from "bun:test"
import { columns, exact, hoverTitle, shareHeight, signed, timeLabels, trimmed } from "../src/dashboard/stats.ts"
import type { TotalsMetric, TotalsRow, TotalsView } from "../src/dashboard/types.ts"
import type { Slot } from "../src/lib/chart.ts"
import { cellLen, type Parts } from "../src/lib/styled.ts"
import { activeTab, until, window, type Headless, closeAll } from "./helpers.ts"

afterEach(closeAll)

const view = (h: Headless) => h.bridge.view<TotalsView>("totals")!
const count = (h: Headless, text: string) => h.text().split(text).length - 1

describe("the Stats tab", () => {
  test("4 opens it: views, followers and likes with their numbers, a breakdown beside each, the pills and the ranges", async () => {
    const h = await window("overview", [180, 50])
    await h.press("4") // Stats is 4th by default
    expect(await until(h, "BY PLATFORM")).toBe(true)
    expect(activeTab(h)).toBe("Stats")
    const f = h.text()
    for (const text of ["VIEWS", "FOLLOWERS", "LIKES", "Add up", "✓ TikTok", "✓ YouTube", "✓ Instagram", "✓ X", "24H", "ALL", "Added up", "gained", "share"])
      expect(f).toContain(text)
    expect(count(h, "BY PLATFORM")).toBe(3)
    expect(f.indexOf("VIEWS")).toBeLessThan(f.indexOf("FOLLOWERS")) // the Overview's order
    for (const metric of ["views", "followers"]) {
      const m = view(h).metrics[metric]!
      expect(f).toContain(exact(m.total!.value))
      expect(f).toContain(signed(m.total!.gained))
    }
    expect(f).toMatch(/since \w+ \d+/) // ALL: since the first reading
  })

  test("a window too short for the three charts scrolls, each with its breakdown beside it", async () => {
    expect([shareHeight(44), shareHeight(36), shareHeight(28)]).toEqual([true, true, false])
    const h = await window("totals", [140, 34])
    const rows = h.screen()
    const views = rows.findIndex((r) => r.includes("VIEWS"))
    expect(rows[views]).toContain("BY PLATFORM") // beside it, not under
    expect(h.text()).not.toContain("LIKES  ") // below the fold, a scroll away
    await h.press("pagedown")
    await h.press("pagedown")
    expect(await until(h, "LIKES  ")).toBe(true)
  })

  test("a pill leaves its platform out of the totals, and back in", async () => {
    const h = await window("totals")
    const before = view(h).metrics.followers!.total!.value!
    await h.click("✓ X", 1)
    expect(await until(h, "○ X")).toBe(true)
    expect(await until(h, "left out")).toBe(true)
    const after = view(h).metrics.followers!.total!.value!
    expect(after).toBeLessThan(before)
    expect(h.text()).toContain(exact(after))
    await h.click("○ X", 1)
    expect(await until(h, "✓ X")).toBe(true)
    for (let i = 0; i < 25 && h.text().includes("left out"); i++) await h.settle(200)
    expect(view(h).metrics.followers!.total!.value).toBe(before)
    expect(h.text()).not.toContain("left out")
  })

  test("the ranges change every chart", async () => {
    const h = await window("totals")
    await h.click(" 24H ", 1)
    expect(await until(h, "in 24h")).toBe(true)
    expect(count(h, "in 24h")).toBe(3)
    expect(view(h).metrics.views!.n).toBe(24)
    expect(view(h).metrics.likes!.n).toBe(24)
    await h.click(" 7D ", 1)
    expect(await until(h, "in 7d")).toBe(true)
    expect(view(h).metrics.followers!.n).toBe(168)
  })

  test("pointing at a chart reads the totals then, with each platform's part", async () => {
    const h = await window("totals")
    const title = h.find("FOLLOWERS")!
    const before = h.screen()[title.y]
    h.app.input(`\x1b[<35;${title.x + 61};${title.y + 9}M`) // the pointer moves over the chart (no button held)
    await h.settle(300)
    const line = h.screen()[title.y]!
    expect(line).not.toBe(before)
    expect(line).toMatch(/FOLLOWERS\s+\S+.*\d/)
    expect(line).toContain("TT ")
    expect(h.text()).toMatch(/● TikTok\s+[\d,]+/) // the read-out beside the hairline
  })

  test("the keyboard reaches the pills and the ranges, and Enter presses them", async () => {
    const h = await window("totals", [100, 24])
    for (let i = 0; i < 12 && !h.app.focused().startsWith("count-x"); i++) await h.press("tab")
    expect(h.app.focused()).toBe("count-x/face")
    await h.press("enter")
    expect(await until(h, "○ X")).toBe(true)
  })

  for (const [w, hh] of [
    [212, 52],
    [180, 50],
    [130, 34],
    [120, 34],
    [110, 40],
    [100, 40],
    [80, 24],
  ] as const) {
    test(`at ${w}x${hh}: nothing runs off the window, and the charts, their breakdowns and the pills show`, async () => {
      const h = await window("totals", [w, hh])
      for (const r of h.screen()) expect(cellLen(r)).toBeLessThanOrEqual(w)
      expect(h.text()).toContain("VIEWS")
      expect(h.text()).toContain("Add up")
      if (hh >= 34) expect(h.text()).toContain("BY PLATFORM")
    })
  }
})

describe("its pieces", () => {
  const row = (name: string, value: number, gained: number, gains: (number | null)[]): TotalsRow => ({
    key: name.toLowerCase(),
    name,
    short: name.slice(0, 2),
    color: "#25f4ee",
    counted: true,
    left_out: false,
    value,
    gained,
    share: 0.5,
    gains,
    stale: null,
  })

  test("the breakdown's columns fit the width they get, numbers in full", () => {
    const rs = [row("TikTok", 127_812, 124_539, [1, 2]), row("Instagram", 39_380, 37_595, [3])]
    for (const w of [30, 46, 56, 90]) {
      const c = columns(rs, { value: 167_192, gained: 162_134 }, w)
      expect(c.name + c.now + 2 + c.gain + c.rest).toBe(w)
      expect(c.now).toBe("167,192".length)
      expect(c.gain).toBe("+162,134".length)
    }
    expect(columns(rs, null as never, 30).spark).toBe(0) // no room: no sparkline
    expect(columns(rs, null as never, 56).spark).toBeGreaterThan(6)
  })

  test("every platform's sparkline starts where the first one has a gain, so they line up", () => {
    const g = trimmed([row("A", 1, 1, [null, null, 1, 2]), row("B", 1, 1, [null, 4, 5, 6])])
    expect(g).toEqual([
      [null, 1, 2],
      [4, 5, 6],
    ])
  })

  test("a long chart's time axis shows dates, a week or less the hours and weekdays", () => {
    const slots = (n: number, stepH: number): Slot[] =>
      Array.from({ length: n }, (_, i) => {
        const hour = (i * stepH) % 24
        const day = 1 + Math.floor((i * stepH) / 24)
        return { label: "", when: "", hour, day, weekday: "Mon", clock: `${hour}`, date: `Oct ${day}` }
      })
    const long = timeLabels(slots(132, 2), 110, 2)
    expect(long.every(([, l]) => l.startsWith("Oct "))).toBe(true)
    expect(long[long.length - 1]![1]).toBe("Oct 11") // today always has its date
    const week = timeLabels(slots(168, 1), 110, 1)
    expect(week.some(([, l]) => l === "Mon")).toBe(true)
  })

  test("pointing at an estimate says so, and at a platform estimated in a measured hour, marks its number", () => {
    const slot = (label: string): Slot => ({ label, when: "", hour: 0, day: 1, weekday: "Fri", clock: "", date: "" })
    const view: TotalsMetric = {
      name: "FOLLOWERS",
      n: 4,
      slots: [slot("Fri 9 PM"), slot("Sat 3 AM"), slot("Sat 11 AM"), slot("Sat 2 PM")],
      rows: [row("TikTok", 80, 20, []), row("YouTube", 50, 10, [])],
      hover: [
        { total: 100, gain: 5, each: { tiktok: 60, youtube: 40 }, est: [], estimated: false, share: 0 },
        { total: 120, gain: 20, each: { tiktok: 75, youtube: 45 }, est: ["tiktok", "youtube"], estimated: true, share: 1 },
        { total: 125, gain: 5, each: { tiktok: 78, youtube: 47 }, est: [], estimated: false, share: 0.4 },
        { total: 130, gain: 5, each: { tiktok: 80, youtube: 50 }, est: ["youtube"], estimated: false, share: 0 },
      ],
    }
    const words = (p: Parts) => p.flatMap(([segs]) => segs.map((s) => s[0])).join("")
    expect(words(hoverTitle(view, 0))).not.toMatch(/≈|estimated/)
    const off = words(hoverTitle(view, 1)) // the computer was off
    for (const text of ["≈120", "≈+20", "estimated", "Ti 75", "Yo 45"]) expect(off).toContain(text)
    expect(off).not.toContain("partly")
    const back = words(hoverTitle(view, 2)) // read again from 11:24: the total at its end is a reading
    for (const text of [" 125", "≈+5", "partly estimated"]) expect(back).toContain(text)
    const lapsed = words(hoverTitle(view, 3)) // YouTube's log-in ran out for a while
    for (const text of [" 130", "+5", "Ti 80", "Yo ≈50"]) expect(lapsed).toContain(text)
    expect(lapsed).not.toMatch(/≈1|≈\+|estimated/)
  })

  test("numbers in full: 21,034, +1,203 and −40", () => {
    expect(exact(21_034.4)).toBe("21,034")
    expect(exact(null)).toBe("—")
    expect(signed(1_203)).toBe("+1,203")
    expect(signed(-40)).toBe("−40")
    expect(signed(null)).toBe("")
  })
})
