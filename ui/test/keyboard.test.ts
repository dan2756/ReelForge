// The keyboard across the window: Tab never lands on a control out of sight (a tab that scrolls brings it into view),
// and a control the Python side gives the keyboard to is brought into view too.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { headless } from "../scripts/headless.ts"
import { ROOT } from "../src/bridge.ts"
import { placed } from "../src/kit/control.ts"
import { closeAll, window, type Headless } from "./helpers.ts"
import type { DashboardWindow } from "../src/dashboard/app.ts"

afterEach(closeAll)

/** Where the control with the keyboard is drawn, or null when nothing has it. */
function lit(h: Headless): { x: number; y: number; columns: number; rows: number } | null {
  const id = h.app.focused()
  return id === "nowhere/face" ? null : (placed.get(id) ?? null)
}

describe("Tab", () => {
  // Each tab in a window where part of it is below the fold, how many times Tab is pressed there (round its stops at
  // least once), and the least number of different stops that should show.
  for (const [tab, w, hh, presses, least] of [
    ["settings", 100, 30, 34, 12], // the channel, the FAQ, the tab order, this computer, the profiles, the danger zone
    ["accounts", 120, 30, 10, 3], // four panels, two of them scrolled away
    ["overview", 100, 30, 6, 3], // the charts one under another, then Top performers
    ["compare", 120, 30, 5, 2], // the episodes, and the table under the charts
    ["totals", 100, 24, 6, 3], // a pill for each platform
  ] as const)
    test(`on ${tab} at ${w}x${hh}: whatever it lands on is on screen`, async () => {
      const h = await window(tab, [w, hh])
      const seen = new Set<string>()
      for (let i = 0; i < presses; i++) {
        await h.press("tab", 90)
        const at = lit(h)
        expect(at).not.toBeNull()
        // on screen, and under the header: never a control scrolled out of sight
        expect(at!.y).toBeGreaterThanOrEqual(0)
        expect(at!.y + Math.max(1, at!.rows)).toBeLessThanOrEqual(hh)
        seen.add(h.app.focused())
      }
      expect(seen.size).toBeGreaterThanOrEqual(least)
    })
})

describe("a control the Python side gives the keyboard to", () => {
  let tmp = ""
  afterEach(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
    tmp = ""
  })

  test("is brought into view: Log in, in a panel scrolled away", async () => {
    tmp = mkdtempSync(join(tmpdir(), "reelforge-keyboard-"))
    const h = await headless("dashboard", { tab: "accounts" }, 120, 30, {
      REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", "posting_preload.py"),
      REELFORGE_TEST_ROOT: tmp,
      REELFORGE_TEST_POSTING: JSON.stringify({ needs_login: ["x"] }),
    })
    try {
      await h.settle(3000)
      expect(h.text()).not.toContain("Log in ▌") // X's panel is in the second row, below the fold
      h.bridge.emit("focus", { id: "login-x" }) // as after a click on "X needs you to log in again"
      await h.settle(500)
      expect(h.text()).toContain("Log in")
      expect(h.app.focused()).toBe("login-x/face")
      const at = lit(h)!
      expect(at.y).toBeGreaterThanOrEqual(2)
      expect(at.y).toBeLessThan(29)
    } finally {
      await h.close()
    }
  })
})

describe("a dialog that closes", () => {
  test("gives the keyboard back to what had it, unless something outside it has taken it meanwhile", async () => {
    const h = await window("overview", [140, 40])
    const state = (h.root.current as DashboardWindow).state
    await h.press("tab") // the keyboard on the header's first control
    const before = h.app.focused()
    await h.press("?") // the help
    expect(h.text()).toContain("HOW REELFORGE WORKS")
    await h.press("escape")
    expect(h.app.focused()).toBe(before) // back where it was
    await h.press("?")
    h.app.frame.focused = "inbox/face" // something outside the dialog takes the keyboard (as a post's row's Cancel does)
    state.set({ dialog: null })
    await h.settle(200)
    expect(h.app.focused()).toBe("inbox/face") // ... and keeps it
  })
})
