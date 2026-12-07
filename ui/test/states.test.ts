// What each tab shows when it has nothing to show yet. Before its view has arrived from the Python side: one line
// that says what is being read (a Python side that never answers, so nothing arrives), which turns into what to do
// when it takes too long. On a channel with its platforms connected and nothing read yet (posting_preload.py, with the
// real Python side): what goes in each empty table, and what to do to get it there.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createTestApp } from "tui"
import { headless, type Headless } from "../scripts/headless.ts"
import { Bridge, ROOT } from "../src/bridge.ts"
import type { Init } from "../src/dashboard/types.ts"
import { READING, toasts } from "../src/kit/panel.ts"
import { Root, Sides } from "../src/root.ts"

const LATE = READING.lateMs
let open: Headless | null = null
let tmp = ""
let drawn: Root | null = null

afterEach(async () => {
  drawn?.close()
  drawn = null
  READING.lateMs = LATE
  await open?.close()
  open = null
  toasts.clear()
  if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  tmp = ""
})

/** A Python side that never answers: what the window draws before any view has arrived. */
class Silent extends Bridge {
  call<T = unknown>(): Promise<T> {
    return new Promise<T>(() => {})
  }
}

const ORDER = ["overview", "videos", "compare", "totals", "accounts", "settings", "updates"]

/** The window on a tab, 120 by 30, with nothing sent to it. */
function silent(tab: string, more: Partial<Init> = {}) {
  const init = {
    platforms: [], tab, order: ORDER, default_order: ORDER, drawer: false, demo: false, anvil: [], quadrants: false, help: [], keys: [],
    default_tags: "", caption_placeholder: "", tags_placeholder: "", copies: {}, badges_how: "",
    profile: { key: ".", name: "Night Physics", main: true, several: false, elsewhere: 0 }, ...more,
  } as unknown as Init
  let redraw = () => {}
  const root = (drawn = new Root(new Sides(), { kind: "dashboard", bridge: new Silent(), init }, () => {}, () => redraw()))
  const app = createTestApp({ columns: 120, rows: 30, mouse: true, view: root.view, keys: root.keys })
  redraw = () => app.frame.redraw()
  app.settle()
  app.advance(300)
  return { app, text: () => app.screen().join("\n").replace(/▀/g, " "), close: () => root.close() }
}

describe("before a tab's view has arrived", () => {
  test("every tab says what it is reading, and none looks like a channel with nothing in it", () => {
    for (const [tab, reading] of [
      ["overview", "Reading your stats…"],
      ["videos", "Reading your videos…"],
      ["compare", "Reading your episodes…"],
      ["totals", "Reading your stats…"],
      ["accounts", "Reading your accounts…"],
      ["settings", "Reading your settings…"],
      ["updates", "Reading which version you have…"],
      ["publish", "Reading your videos…"],
    ] as const) {
      const w = silent(tab)
      const f = w.text()
      expect(f).toContain(reading)
      // (what an empty chart, an empty list and an empty table said while their numbers were still on the way)
      for (const wrong of ["Not enough history yet", "No videos yet", "Pick a video above", "EPISODES", "BY PLATFORM"]) expect(f).not.toContain(wrong)
      expect(f).toContain("Night Physics ▾") // the header is there from the start
      w.close()
    }
  })

  test("the drawer says it is reading the notifications", () => {
    const w = silent("overview", { drawer: true })
    expect(w.text()).toContain("Reading your notifications…")
  })

  // (the window asks for one redraw when "Reading…" is late, on a real timer: the test's clock moves on, then the
  // timer fires and the window draws)
  const late = async (w: ReturnType<typeof silent>) => {
    w.app.advance(1000)
    await Bun.sleep(READING.lateMs + 100)
    w.app.settle()
  }

  test("a view that doesn't come says so after a while, with what to do", async () => {
    READING.lateMs = 900
    for (const [tab, again] of [
      ["accounts", "If nothing comes, press r to read again, or close ReelForge and run reelforge doctor."],
      ["updates", "If nothing comes, open another tab and come back, or close ReelForge and run reelforge doctor."],
    ] as const) {
      const w = silent(tab)
      expect(w.text()).not.toContain("This is taking a while")
      await late(w)
      const f = w.text().replace(/\s+/g, " ")
      expect(f).toContain(tab === "accounts" ? "Reading your accounts…" : "Reading which version you have…")
      expect(f).toContain(`This is taking a while. ${again}`)
      w.close()
    }
  })

  test("... and in the drawer, which reads them again when it opens again", async () => {
    READING.lateMs = 900
    const w = silent("overview", { drawer: true })
    await late(w)
    expect(w.text().replace(/\s+/g, " ")).toContain("press n twice (closing the notifications and opening them again reads them again)")
  })
})

describe("a channel with nothing read yet", () => {
  async function kit(tab: string, size: [number, number] = [150, 45]): Promise<Headless> {
    tmp = mkdtempSync(join(tmpdir(), "reelforge-states-"))
    open = await headless("dashboard", { tab }, size[0], size[1], {
      REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", "posting_preload.py"),
      REELFORGE_TEST_ROOT: tmp,
      REELFORGE_TEST_POSTING: "{}",
    })
    await open.settle(3000)
    return open
  }
  const flat = (h: Headless) => h.text().replace(/[┃│█▀▄]/g, " ").replace(/\s+/g, " ")

  test("the Videos tab says how a video gets there, and its chart doesn't ask for one to be picked", async () => {
    const h = await kit("videos", [120, 30])
    expect(flat(h)).toContain("No videos read yet. Post one from the Publish tab (u), and it shows up here at the next refresh (r).")
    expect(flat(h)).toContain("A video's views since it went up show here, against your typical video's, once there is one above.")
    expect(flat(h)).not.toContain("Pick a video above")
    await h.press("tab") // nothing in the table to move through: Tab doesn't stop on it
    await h.press("u", 600) // so the keys still work (the hint's own way to Publish)
    expect(h.text()).toContain("BY HAND")
  })

  test("Top performers and Recent uploads say what goes in them", async () => {
    const h = await kit("overview", [150, 56]) // (tall enough for the uploads, at the foot of the Publish tab)
    expect(flat(h)).toContain("No video is ranked yet. One shows up here once it has 50 views")
    await h.press("u", 800)
    for (let i = 0; i < 20 && !flat(h).includes("RECENT UPLOADS"); i++) await h.settle(200)
    expect(flat(h)).toContain("RECENT UPLOADS")
    expect(flat(h)).toContain("Nothing yet. A post you start, with Post… or a platform's button under BY HAND, is listed here")
  })
})
