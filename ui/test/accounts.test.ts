// The Accounts tab, drawn without a terminal with its real Python side: on the demo (a platform left unconnected, or
// all of them) and on a channel of its own in a scratch folder (posting_preload.py). Connecting with an @handle (a typo
// says why), Sign up's steps, Open profile, logging ReelForge's browser out of a platform, Disconnect and log out,
// typing in stats, the stats from before a handle changed (keep or forget, with Cancel first), and what fits in a
// window 80 columns by 24 rows. ReelForge's own browser is a stand-in that only remembers whether it is logged in: no
// browser opens, and each page that would is listed in a file.

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { headless } from "../scripts/headless.ts"
import { ROOT } from "../src/bridge.ts"
import type { AccountsView } from "../src/dashboard/types.ts"
import { placed } from "../src/kit/control.ts"
import { toasts } from "../src/kit/panel.ts"
import { DASH, mix } from "../src/theme.ts"
import { activeTab, focused, until, window, type Headless, closeAll } from "./helpers.ts"
import { ownData } from "./scratch.ts"

afterEach(closeAll)

let open: Headless[] = []
let tmp = ""

afterEach(async () => {
  for (const h of open) await h.close().catch(() => {})
  open = []
  toasts.clear()
  if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  tmp = ""
})

/** The Accounts tab of a scratch channel (posting_preload.py), tall enough for all four platforms' panels. */
async function kit(ask: object = {}, size: [number, number] = [160, 60], preload = "posting_preload.py", env: Record<string, string> = {}): Promise<Headless> {
  tmp = mkdtempSync(join(tmpdir(), "reelforge-accounts-"))
  const h = await headless("dashboard", { tab: "accounts" }, size[0], size[1], {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", preload),
    REELFORGE_TEST_ROOT: tmp,
    REELFORGE_TEST_POSTING: JSON.stringify(ask),
    ...env,
  })
  open.push(h)
  await h.settle(2500)
  return h
}

/** The screen's rows, a panel's ground (the half-block pixels where nothing is written) as spaces. */
const rows = (h: Headless) => h.screen().map((r) => r.replace(/[▀▄█▁▂▃▅▆▇]/g, " "))
const frame = (h: Headless) => rows(h).join("\n")
/** What's on screen as one line of words, whatever line each wrapped at (a scrollbar beside them left out). */
const flat = (h: Headless) => frame(h).replace(/[│┃]/g, " ").replace(/\s+/g, " ")
const panel = (h: Headless, key: string) => h.bridge.view<AccountsView>("accounts")!.panels.find((p) => p.key === key)!
const SAID = "Something went wrong"

/** Wait (up to 6 s) for something to be so. */
async function wait(h: Headless, ok: () => boolean) {
  for (let i = 0; i < 30 && !ok(); i++) await h.settle(200)
}

/** Where some text is on screen at or below a row (a dialog's button whose label is also on the tab above it). */
function findBelow(h: Headless, text: string, from: number): { x: number; y: number } | null {
  const lines = h.screen()
  for (let y = from; y < lines.length; y++) {
    const x = [...lines[y]!].join("").indexOf(text)
    if (x >= 0) return { x: [...lines[y]!.slice(0, x)].length, y }
  }
  return null
}

async function clickAt(h: Headless, at: { x: number; y: number } | null, dx = 2) {
  if (!at) throw new Error("not on screen")
  h.app.click(at.x + dx, at.y)
  await h.settle(500)
}

/** The colour a button is filled with: the background under the first letter of its label. */
function fill(h: Headless, label: string): string {
  const at = h.find(label)!
  return String(h.app.cell(at.x, at.y).bg)
}

describe("connecting a platform", () => {
  test("a platform that isn't connected has a box for its @handle: a typo says why, Sign up shows the steps", async () => {
    const h = await window("accounts", [180, 50], false, { unconnected: ["x"] }, ownData())
    expect(frame(h)).toContain("○ not connected")
    expect(frame(h)).toContain("Only connected platforms show up in ReelForge. Connect X here any time.")
    h.app.resize(60, 50) // too narrow for its second sentence: left out whole, not cut off in the middle
    await h.settle(400)
    expect(frame(h)).toMatch(/Only connected platforms show up in ReelForge\. *$/m)
    // The followers chart's heading ends in numbers. Where the panel is too narrow for all of it, it loses whole
    // pieces from its end: cut at the panel's edge, "+7.94K" read "+7.".
    h.app.resize(80, 50)
    await h.settle(400)
    const headings = h.screen().flatMap((r) => r.match(/FOLLOWERS {2}[^▀]*/g) ?? [])
    expect(headings.length).toBeGreaterThan(0)
    for (const cell of headings) expect(cell.trim()).toMatch(/^FOLLOWERS {2}(since \w+ \d+|last 30 days)( {2}\d[\d,]*(\.\d+)?[KM]?( {2}[+−-]\d[\d,]*(\.\d+)?[KM]?)?)?$/)
    h.app.resize(180, 50)
    await h.settle(400)
    expect(frame(h)).toContain("Disconnect") // on the connected ones
    await h.click("@yourname", 2)
    await h.type("two words")
    await h.press("enter") // Enter connects
    expect(await until(h, "That isn't a handle")).toBe(true)
    await h.click(" Sign up → ", 2)
    expect(await until(h, "MAKE YOUR X ACCOUNT")).toBe(true)
    expect(flat(h)).toContain("Pick a username that matches your channel")
    await h.press("escape")
    expect(frame(h)).not.toContain("MAKE YOUR X ACCOUNT")
  })

  test("X's Connect button connects the @handle typed in its box (the demo saves nothing, and says so)", async () => {
    const h = await window("accounts", [180, 50], false, { unconnected: ["x"] }, ownData())
    await h.click("@yourname", 2)
    await h.type("@mychannel")
    await clickAt(h, findBelow(h, " Connect ", h.find("@mychannel")!.y)) // on the box's row (the hint above says Connect too)
    expect(await until(h, "Demo mode: nothing is saved.")).toBe(true)
    expect(frame(h)).not.toContain(SAID)
  })

  test("Open profile opens the platform's page (from a test, nothing opens: the page is listed)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "reelforge-opened-"))
    const list = join(dir, "opened.txt")
    try {
      const h = await window("accounts", [180, 50], false, {}, { ...ownData(), REELFORGE_OPENED: list })
      await h.click("Open profile", 2) // TikTok's, the first panel
      for (let i = 0; i < 25 && !existsSync(list); i++) await h.settle(200)
      expect(readFileSync(list, "utf-8")).toBe("https://www.tiktok.com/@yourchannel\n")
      expect(frame(h)).not.toContain(SAID)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("with nothing connected, ReelForge opens on Accounts and offers a Gmail first", async () => {
    const h = await window("", [180, 50], false, { unconnected: ["tiktok", "youtube", "instagram", "x"] }, ownData())
    expect(activeTab(h)).toBe("Accounts")
    expect(frame(h)).toContain("No accounts connected yet")
    await h.click(" Make a Gmail first ", 2)
    expect(await until(h, "MAKE A GMAIL FOR YOUR CHANNEL")).toBe(true)
    expect(frame(h)).not.toContain("Your @handle")
  })

  test("in a window 80 columns wide the box for a @handle shows what is typed in it, with its buttons under it", async () => {
    // Two panels side by side there: beside Connect and Sign up the box would be too narrow to read the handle in.
    // The first thing a new channel does, at the smallest size ReelForge is made for.
    const h = await window("accounts", [80, 24], false, { unconnected: ["tiktok", "youtube", "instagram", "x"] }, ownData())
    await h.click("@yourname", 2) // the whole placeholder shows
    await h.type("@nightphysics")
    const at = rows(h).findIndex((r) => r.includes("@nightphysics"))
    expect(at).toBeGreaterThan(0)
    expect(rows(h)[at + 2]).toMatch(/▐ Connect ▌ +▐ Sign up → ▌/)
    h.app.resize(140, 30) // with room for all three in a row, they are in one
    await h.settle(500)
    expect(frame(h)).toMatch(/@nightphysics +▐ Connect ▌ +▐ Sign up → ▌/)
  })

  test("in a window 24 rows tall a sign-up dialog keeps its handle box and its buttons inside it: the steps scroll", async () => {
    const h = await window("accounts", [180, 50], false, { unconnected: ["tiktok", "youtube", "instagram", "x"] }, ownData())
    await h.click(" Sign up → ", 2) // TikTok's
    expect(await until(h, "MAKE YOUR TIKTOK ACCOUNT")).toBe(true)
    expect(frame(h)).toContain("4. Type your @handle below and press Connect.") // all of it, where there is room
    for (const [w, tall] of [[80, 24], [100, 24], [120, 24], [80, 26]] as const) {
      h.app.resize(w, tall)
      await h.settle(500)
      for (const text of ["MAKE YOUR TIKTOK ACCOUNT", "Sign up on TikTok", "▐ Open TikTok sign-up → ▌", "Your @handle", "@yourname"]) expect(frame(h)).toContain(text)
      const lines = rows(h)
      const left = h.find("MAKE YOUR TIKTOK ACCOUNT")!.x // the dialog's words start under its title
      const foot = lines.findIndex((r) => r.includes("▐ Cancel ▌"))
      expect(lines[foot]).toMatch(/▐ Cancel ▌ +▐ Connect ▌/)
      expect(String(h.app.cell(left, foot + 1).bg)).toBe(DASH.overlay) // inside the dialog, a row above its foot
      const handle = lines.findIndex((r) => r.includes("Your @handle"))
      expect([...lines[handle - 1]!].slice(left, left + 40).join("").trim()).toBe("") // its own row, with the empty one above it
      expect(lines[handle - 2]).toContain("▐ Open TikTok sign-up → ▌")
    }
  })

  test("a second channel's Sign up opens its page in a private window, so the other channel stays logged in", async () => {
    const h = await kit({}, [160, 44], "profiles_preload.py", { REELFORGE_PROFILE: "profiles/alpha" })
    expect(activeTab(h)).toBe("Accounts") // nothing connected yet
    expect(frame(h)).toContain("New channel?")
    await h.click(" Sign up → ", 2) // TikTok's
    expect(await until(h, "MAKE YOUR TIKTOK ACCOUNT")).toBe(true)
    expect(flat(h)).toContain("like @alpha")
    await h.click("Open TikTok sign-up →", 2)
    expect(await until(h, "Opened in a private Chrome window.")).toBe(true) // a stand-in: nothing opens
  })
})

describe("logging ReelForge's browser out", () => {
  test("Log out is there only where ReelForge's own browser is logged in, asks first, and Cancel has the keyboard", async () => {
    const h = await kit({ logged_in: ["instagram"] })
    expect(frame(h).split("▐ Log out ▌").length).toBe(2) // Instagram's, and nobody else's
    expect(panel(h, "instagram").logs_out).toBe(true)
    await h.click("▐ Log out ▌", 3)
    expect(await until(h, "LOG OUT OF INSTAGRAM?")).toBe(true)
    expect(flat(h)).toContain("Your normal browser and your phone stay logged in.")
    expect(flat(h)).toContain("Instagram stays connected, with everything read so far.")
    await h.press("enter", 500) // Cancel has the keyboard: nothing happens
    expect(frame(h)).not.toContain("LOG OUT OF INSTAGRAM?")
    expect(panel(h, "instagram").logs_out).toBe(true)
    await h.click("▐ Log out ▌", 3)
    expect(await until(h, "LOG OUT OF INSTAGRAM?")).toBe(true)
    await clickAt(h, findBelow(h, "▐ Log out ▌", h.find("▐ Cancel ▌")!.y), 3) // the dialog's own
    await wait(h, () => panel(h, "instagram").logs_out === false)
    expect(panel(h, "instagram").logs_out).toBe(false)
    await wait(h, () => flat(h).includes("ReelForge's browser is logged out of Instagram."))
    expect(flat(h)).toContain("ReelForge's browser is logged out of Instagram.")
    expect(frame(h)).not.toContain("▐ Log out ▌")
    expect(frame(h)).not.toContain(SAID)
  })

  test("Disconnect is on every connected panel in a window 80 columns wide too, where its line is cut short to make room", async () => {
    // Disconnect is nowhere else: at the smallest window ReelForge says it fits, a platform has to be disconnectable.
    const h = await kit({ logged_in: ["x"] }, [80, 24])
    expect(frame(h)).toMatch(/● public stats for… +Disconnect +.*● public stats for… +Disconnect /) // TikTok and YouTube
    await h.click(" Disconnect ", 2)
    expect(await until(h, "DISCONNECT TIKTOK?")).toBe(true)
    await h.press("escape", 400)
    // A line with a shorter form takes that one whole (X's, read through ReelForge's browser), and wider panels have
    // room for all of it.
    h.app.resize(100, 60)
    await h.settle(600)
    expect(frame(h)).toMatch(/● public stats for @me +Disconnect +.*● reading @me +Disconnect /) // Instagram and X
    h.app.resize(160, 60)
    await h.settle(600)
    expect(frame(h)).toMatch(/● reading @me through ReelForge's browser +Disconnect /)
  })

  test("Disconnect offers Disconnect and log out while ReelForge's browser is logged in there, and only then", async () => {
    const h = await kit({ logged_in: ["x"] })
    await h.click(" Disconnect ", 2) // TikTok's, the first panel
    expect(await until(h, "DISCONNECT TIKTOK?")).toBe(true)
    expect(frame(h)).not.toContain("Disconnect and log out")
    await h.press("escape", 400)
    const y = rows(h).findIndex((r) => r.includes("reading @me through ReelForge's browser")) // X's panel, the last one
    await clickAt(h, { x: [...h.screen()[y]!].join("").lastIndexOf(" Disconnect "), y })
    expect(await until(h, "DISCONNECT X?")).toBe(true)
    expect(flat(h)).toContain("ReelForge's own browser stays logged in to X")
    expect(frame(h)).toMatch(/▐ Cancel ▌ +▐ Disconnect and log out ▌ +▐ Disconnect ▌/)
    await h.click("Disconnect and log out", 2)
    await wait(h, () => panel(h, "x").state === "off")
    expect(panel(h, "x").state).toBe("off") // disconnected: its @handle box is back
    expect(readFileSync(join(tmp, "dashboard", "config.toml"), "utf-8")).toMatch(/\[x\][^[]*handle = ""/)
    await wait(h, () => flat(h).includes("ReelForge's browser is logged out of X."))
    expect(flat(h)).toContain("ReelForge's browser is logged out of X.") // and logged out
    expect(frame(h)).not.toContain(SAID)
  })

  test("at 120x30, with two panels scrolled away, whatever Tab lands on is on screen", async () => {
    const h = await window("accounts", [120, 30], false, {}, ownData())
    const seen = new Set<string>()
    for (let i = 0; i < 12; i++) {
      await h.press("tab", 90)
      const at = placed.get(h.app.focused())
      expect(at).toBeDefined()
      expect(at!.y).toBeGreaterThanOrEqual(0) // never a control out of sight
      expect(at!.y + at!.rows).toBeLessThanOrEqual(29)
      seen.add(focused(h))
    }
    expect([...seen].filter((id) => /^(disconnect|profile|refresh)-/.test(id)).length).toBeGreaterThanOrEqual(3)
  })

  test("a control the Python side gives the keyboard to is brought into view: Log in, in a panel scrolled away", async () => {
    const h = await kit({ needs_login: ["x"] }, [120, 30])
    expect(frame(h)).not.toContain("▐ Log in ▌") // X's panel is in the second row, below the fold
    h.bridge.emit("focus", { id: "login-x" }) // as after a click on "X needs you to log in again"
    await h.settle(500)
    expect(frame(h)).toContain("▐ Log in ▌")
    expect(focused(h)).toBe("login-x")
  })
})

describe("typing in stats", () => {
  test("in a window 80 columns by 24 rows a number that isn't one is said without pushing its box out of sight", async () => {
    // Said under the list, the sentence took a row from the list: with one video its box was gone, and the wrong
    // number with it. It is said where the hint was.
    const h = await kit({ needs_login: ["x"], spotted: { tiktok: 2100 } }) // (one video: a post of it was found)
    await h.click("Type in stats", 2)
    expect(await until(h, "TYPE IN STATS")).toBe(true)
    h.app.resize(80, 24)
    await h.settle(500)
    expect(flat(h)).toContain("Blank fields are skipped; 3400 and 12K both work. Enter saves.")
    const list = rows(h).findIndex((r) => r.includes("VIEWS PER VIDEO"))
    expect(list).toBeGreaterThan(0)
    const boxed = (text: string) => rows(h).slice(list).some((r) => r.includes(text))
    await h.press("tab") // from the followers box to the video's
    await h.type("abc")
    expect(boxed("abc")).toBe(true)
    await h.press("enter")
    expect(await until(h, "Whole numbers only")).toBe(true)
    expect(flat(h)).toContain("Whole numbers only, please (like 1234, 3,400 or 1.2K).")
    expect(frame(h)).not.toContain("Blank fields are skipped") // in the hint's place, not as one more row
    expect(boxed("abc")).toBe(true) // the box it is about is still there to correct
    expect(frame(h)).toMatch(/▐ Cancel ▌ +▐ Save ▌/)
  })

  test("numbers ReelForge can't take are said in red under the boxes, as under an @handle; good ones are saved", async () => {
    const h = await kit({ needs_login: ["x"] })
    await h.click("Type in stats", 2)
    expect(await until(h, "TYPE IN STATS")).toBe(true)
    await h.type("lots") // the followers box has the keyboard
    await h.press("enter")
    const problem = "Whole numbers only, please"
    expect(await until(h, problem)).toBe(true)
    const at = h.find(problem)!
    expect(String(h.app.cell(at.x, at.y).fg)).toBe(DASH.bad)
    for (let i = 0; i < 4; i++) await h.press("backspace", 50)
    await h.type("1,234")
    expect(h.find("Cancel")!.y - h.find("Followers")!.y).toBeLessThan(10) // no rows of nothing where videos would be
    await h.press("enter")
    await wait(h, () => !frame(h).includes("TYPE IN STATS"))
    expect(frame(h)).not.toContain("TYPE IN STATS")
    expect(frame(h)).not.toContain(SAID)
  })

  test("a number lower than the one saved is asked about in amber, not said in red as a mistake, and Save again stores it", async () => {
    const h = await kit({ needs_login: ["x"], spotted: { tiktok: 1200 } })
    const typeViews = async (views: string, clear = 0) => {
      await h.click("Type in stats", 2)
      expect(await until(h, "VIEWS PER VIDEO")).toBe(true)
      await h.press("tab") // from the followers box to the video's
      for (let i = 0; i < clear; i++) await h.press("backspace", 50)
      await h.type(views)
      await h.press("enter")
    }
    await typeViews("32000")
    await wait(h, () => !frame(h).includes("TYPE IN STATS"))
    await typeViews("3400", 5) // the box opens with the 32000 saved a moment ago
    const asks = "3,400 is lower than the 32,000 saved before."
    await wait(h, () => flat(h).includes(asks))
    expect(flat(h)).toContain(asks)
    expect(flat(h)).toContain("Press Save again if 3,400 is right")
    const at = h.find("3,400 is lower")!
    expect(String(h.app.cell(at.x, at.y).fg)).toBe(DASH.warn)
    await h.press("enter") // Save again
    await wait(h, () => !frame(h).includes("TYPE IN STATS"))
    expect(frame(h)).not.toContain("TYPE IN STATS")
    expect(frame(h)).not.toContain(SAID)
  })
})

describe("stats from before a handle changed", () => {
  const ASK = { was: { tiktok: "@oldname" } }

  test("the panel says they're there, and its button asks: Cancel first, forget in red", async () => {
    const h = await kit(ASK)
    expect(flat(h)).toContain("Also holds stats read as @oldname, from before the handle changed.")
    await h.click("Stats from @oldname…", 2)
    expect(await until(h, "TIKTOK WAS @OLDNAME BEFORE")).toBe(true)
    expect(flat(h)).toContain("If you renamed the account, keep them")
    expect(flat(h)).toContain("after ReelForge saves a copy of the whole stats database beside it")
    expect(frame(h)).toMatch(/▐ Cancel ▌ +▐ Keep them ▌ +▐ Forget @oldname's stats ▌/)
    expect(fill(h, "Forget @oldname's stats")).toBe(mix(DASH.bad, "#000000", 0.3)) // the red that does it
    expect(fill(h, "Keep them")).toBe(DASH.button)
    await h.press("enter", 500) // Cancel has the keyboard
    expect(frame(h)).not.toContain("TIKTOK WAS @OLDNAME BEFORE")
    expect(panel(h, "tiktok").old_handles).toEqual(["@oldname"]) // nothing was decided
    // Forget: the other account's readings and videos go, after a copy of the stats is saved.
    await h.click("Stats from @oldname…", 2)
    expect(await until(h, "TIKTOK WAS @OLDNAME BEFORE")).toBe(true)
    await h.click("Forget @oldname's stats", 2)
    await wait(h, () => (panel(h, "tiktok").old_handles ?? []).length === 0)
    expect(panel(h, "tiktok").old_handles).toEqual([])
    await wait(h, () => flat(h).includes("Forgot @oldname's TikTok stats"))
    expect(flat(h)).toContain("Forgot @oldname's TikTok stats")
    expect(frame(h)).not.toContain("Stats from @oldname…")
    expect(frame(h)).not.toContain(SAID)
  })

  test("Keep them files them under the handle the account has now", async () => {
    const h = await kit(ASK)
    await h.click("Stats from @oldname…", 2)
    expect(await until(h, "TIKTOK WAS @OLDNAME BEFORE")).toBe(true)
    await h.click("Keep them", 2)
    await wait(h, () => (panel(h, "tiktok").old_handles ?? []).length === 0)
    await wait(h, () => flat(h).includes("Kept: they count as @me's from now on."))
    expect(flat(h)).toContain("Kept: they count as @me's from now on.")
    expect(frame(h)).not.toContain("Stats from @oldname…")
    expect(flat(h)).not.toContain("Also holds stats read as @oldname")
  })
})
