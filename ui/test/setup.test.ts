// The first-run screens, drawn without a terminal with their real Python side and a fresh computer's tools list
// (scripts/shots_preload.py): ticking what to set up, the channel's questions and their Leave dialog, the frame at any
// size, and the last screen's Copy prompt button (the prompt itself isn't shown), and its other buttons. (The Python
// side's steps are tested in tests/test_setup_service.py.) Every window is a preview: nothing is installed, downloaded
// or written (STUDIO_DRY_SYSTEM, which test/helpers.ts's windows have, and preview).

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ROOT } from "../src/bridge.ts"
import { focused, setup, until, type Headless, closeAll } from "./helpers.ts"

afterEach(closeAll)

const PREVIEW = { preview: true }
/** The screen's words in order as one line, without the pictures (the panels, the mascot) and the buttons' ends. */
const words = (h: Headless) => h.text().replace(/[█▀▄▌▐]/g, " ").replace(/\s+/g, " ")

describe("the tools", () => {
  test("one list, one button, and a tick turned off comes off the total", async () => {
    const h = await setup("tools", [120, 40], PREVIEW)
    expect(await until(h, "Desktop shortcut")).toBe(true)
    expect(h.text()).toContain("C:\\Users\\you\\ReelForge")
    expect(h.text()).toContain("Set up (about 570 MB)")
    const at = h.find("Sound effects")!
    h.app.click(at.x - 5, at.y) // its tick
    await h.settle(300)
    expect(h.text()).toContain("Set up (about 515 MB)")
    await h.click("Skip for now", 2)
    expect(await until(h, "Sound library")).toBe(true) // the downloads screen: with nothing to download, just the sounds
  })

  test("Space on a tick turns it off, and the main button has the keyboard once the list is in", async () => {
    const h = await setup("tools", [120, 40], PREVIEW)
    expect(await until(h, "Desktop shortcut")).toBe(true)
    expect(focused(h)).toBe("go")
    await h.press("shift+tab") // back up the list, from its last tick
    expect(focused(h)).toBe("cb-command")
    await h.press("shift+tab")
    expect(focused(h)).toBe("cb-sounds")
    await h.press("space")
    expect(h.text()).toContain("Set up (about 515 MB)")
  })

  test("Esc leaves", async () => {
    const h = await setup("tools", [120, 40], PREVIEW)
    await h.press("escape")
    expect(h.exits).toEqual([{ code: 0, result: undefined }])
  })

  test("while the downloads screen is working, Esc and Ctrl+C ask before stopping; once it's done, Esc leaves", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "reelforge-setup-"))
    try {
      const h = await setup("tools", [120, 40], PREVIEW, {
        REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", "slow_setup_preload.py"),
        REELFORGE_TEST_HOLD: join(tmp, "go"),
      })
      expect(await until(h, "Desktop shortcut")).toBe(true)
      await h.click("Skip for now", 2)
      expect(await until(h, "Checking everything")).toBe(true)
      expect(h.text()).toContain("Working…") // its one button, which can't be pressed yet
      await h.press("escape")
      expect(h.text()).toContain("Stop setting up?")
      expect(h.exits).toEqual([])
      await h.press("enter") // Keep going has the keyboard
      expect(h.text()).not.toContain("Stop setting up?")
      expect(h.exits).toEqual([])
      await h.press("ctrl+c")
      expect(h.text()).toContain("Stop setting up?")
      await h.click("▐ Stop ▌", 3)
      expect(h.exits).toEqual([{ code: 0, result: undefined }])
      // (a test's window stays open after it asks to close) Once everything is done there is nothing to ask about.
      await h.press("escape")
      writeFileSync(join(tmp, "go"), "")
      expect(await until(h, "Health check", 50)).toBe(true)
      expect(h.text()).not.toContain("Stop setting up?")
      await h.press("escape")
      expect(h.text()).not.toContain("Stop setting up?")
      expect(h.exits.length).toBe(2)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})

describe("onboarding", () => {
  test("Next and Back walk the steps, from the answers saved last time", async () => {
    const h = await setup("onboard", [140, 46], PREVIEW)
    expect(await until(h, "1/8  You")).toBe(true)
    await h.click("Next", 1)
    expect(await until(h, "2/8  Your channel")).toBe(true)
    expect(h.text()).toContain("Night Physics")
    await h.click("Next", 1)
    expect(await until(h, "3/8  Your format")).toBe(true)
    expect(h.text()).toContain("What if X doubled every 2 seconds?")
    await h.click("Back", 1)
    expect(await until(h, "2/8  Your channel")).toBe(true)
  })

  test("a double click on Next moves on one step, never two", async () => {
    const h = await setup("onboard", [140, 46], PREVIEW)
    expect(await until(h, "1/8  You")).toBe(true)
    const at = h.find("Next")!
    h.app.click(at.x + 1, at.y)
    h.app.click(at.x + 1, at.y) // the second, before the first one's answer is back
    expect(await until(h, "2/8  Your channel")).toBe(true)
    await h.settle(600)
    expect(h.text()).toContain("2/8  Your channel") // and not past it
  })

  test("Next pressed while a change's answer is still on its way moves on, and the window keeps up", async () => {
    const h = await setup("onboard", [140, 46], PREVIEW)
    expect(await until(h, "1/8  You")).toBe(true)
    // Next's answer is held back until the answer to a change typed after it has come in and been taken
    const ask = h.bridge.ask.bind(h.bridge)
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    h.bridge.ask = (async (method: string, ...args: unknown[]) => {
      const answer = await ask(method, ...args)
      if (method === "onboard_next") await held
      return answer
    }) as typeof h.bridge.ask
    const at = h.find("Next")!
    h.app.click(at.x + 1, at.y) // Next: the Python side moves on to step 2 as it answers
    await h.settle(300)
    const field = h.find("Sam")! // the step's first field, still on screen
    h.app.click(field.x + 3, field.y)
    h.app.type("x") // a change: its answer makes the step on screen a new object
    await h.settle(300)
    release()
    expect(await until(h, "2/8  Your channel")).toBe(true) // the window follows the Python side to step 2
  })

  test("a different format brings its own suggestions", async () => {
    const h = await setup("onboard", [140, 46], PREVIEW)
    expect(await until(h, "1/8  You")).toBe(true)
    await h.click("Next", 1)
    expect(await until(h, "2/8  Your channel")).toBe(true)
    await h.click("Next", 1)
    expect(await until(h, "3/8  Your format")).toBe(true)
    expect(h.text()).toContain("Doubling")
    await h.click("What if <disaster> hit your city?", 2)
    await h.settle(500)
    expect(await until(h, /^(?![\s\S]*Doubling)/)).toBe(true)
  })

  test("Your accounts: a platform's sign-up guide hands back the @handle you made", async () => {
    const h = await setup("onboard", [140, 46], PREVIEW)
    expect(await until(h, "1/8  You")).toBe(true)
    for (let step = 2; step <= 5; step++) {
      await h.click("Next", 1)
      expect(await until(h, `${step}/8`)).toBe(true)
    }
    expect(h.text()).toContain("5/8  Your accounts")
    expect(h.text()).toContain("Make a Gmail")
    await h.click("No account? Sign up", 2) // TikTok's, the first
    expect(await until(h, "Make your TikTok account")).toBe(true)
    expect(h.text()).toContain("Pick a username that matches your channel")
    // its buttons at the right of its foot: the way out first, Done last
    const row = h.screen().find((r) => r.includes("Done"))!
    expect(row.indexOf("Back")).toBeGreaterThan(0)
    expect(row.indexOf("Back")).toBeLessThan(row.indexOf("Done"))
    expect(focused(h)).toBe("guide-open")
    await h.press("tab") // from the button that opens the page to the box for the handle
    expect(focused(h)).toBe("guide-handle")
    await h.type("not a handle!")
    await h.press("enter")
    expect(await until(h, "isn't a handle")).toBe(true)
    for (let i = 0; i < 13; i++) h.app.press("backspace")
    await h.type("tiktok.com/@nightphysics")
    await h.press("enter")
    expect(await until(h, /^(?![\s\S]*Make your TikTok account)/)).toBe(true)
    expect(h.text()).toContain("@nightphysics")
    expect(h.exits).toEqual([])
  })

  test("a sign-up guide closed with Back while its answer is on its way does nothing with that answer", async () => {
    const h = await setup("onboard", [140, 46], PREVIEW)
    expect(await until(h, "1/8  You")).toBe(true)
    for (let step = 2; step <= 5; step++) {
      await h.click("Next", 1)
      expect(await until(h, `${step}/8`)).toBe(true)
    }
    await h.click("No account? Sign up", 2) // TikTok's
    expect(await until(h, "Make your TikTok account")).toBe(true)
    // the answer about the handle typed in the guide is held back until the guide has gone
    const ask = h.bridge.ask.bind(h.bridge)
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    h.bridge.ask = (async (method: string, ...args: unknown[]) => {
      const answer = await ask(method, ...args)
      if (method === "signup_handle") await held
      return answer
    }) as typeof h.bridge.ask
    await h.press("tab")
    await h.type("tiktok.com/@latecomer")
    await h.press("enter") // Done: its answer is on its way...
    await h.click("Back", 1) // ... and the guide is closed before it comes
    expect(await until(h, /^(?![\s\S]*Make your TikTok account)/)).toBe(true)
    release()
    await h.settle(600)
    expect(h.text()).not.toContain("@latecomer") // nothing written into the step after Back
    expect(h.text()).toContain("5/8  Your accounts")
  })

  test("a new profile's Your accounts: a Gmail for it first, and its sign-ups open in a private window", async () => {
    const h = await setup("onboard", [140, 46], { ...PREVIEW, new: true })
    expect(await until(h, "1/8  You")).toBe(true)
    await h.click("Next", 1)
    expect(await until(h, "2/8  Your channel")).toBe(true)
    await h.click("Night Physics", 2) // the empty name's example
    await h.type("Cool Epic Facts")
    await h.click("Mind-bending", 2)
    await h.type("Mind-blowing facts.")
    for (let step = 3; step <= 5; step++) {
      await h.click("Next", 1)
      expect(await until(h, `${step}/8`)).toBe(true)
    }
    expect(h.text()).toContain("5/8  Your accounts")
    expect(h.text()).toContain("make a Gmail for Cool Epic Facts first")
    await h.click("No account? Sign up", 2) // TikTok's
    expect(await until(h, "like @coolepicfacts")).toBe(true)
    await h.click("Open TikTok sign-up →", 2)
    expect(await until(h, "Opened in a private Chrome window.")).toBe(true) // a stand-in: nothing opens
    expect(h.exits).toEqual([])
  })

  test("Esc asks first; Keep going stays, Leave leaves", async () => {
    const h = await setup("onboard", [140, 46], PREVIEW)
    expect(await until(h, "1/8  You")).toBe(true)
    await h.press("escape")
    expect(h.text()).toContain("Leave without saving?")
    // its buttons as in every dialog: at the right of its foot, the way out first, what the dialog is for last
    const row = h.screen().find((r) => r.includes("Keep going"))!
    expect(row.indexOf("Keep going")).toBeLessThan(row.indexOf("Leave"))
    expect(focused(h)).toBe("stay")
    await h.click("Keep going", 2)
    expect(h.text()).not.toContain("Leave without saving?")
    expect(h.exits).toEqual([])
    await h.press("escape")
    await h.click("▐ Leave ▌", 3) // the button, not the title above it
    expect(h.exits).toEqual([{ code: 0, result: undefined }])
  })

  test("an answer that needs fixing says so, and Next stays on its step", async () => {
    const h = await setup("onboard", [140, 46], { ...PREVIEW, new: true })
    expect(await until(h, "1/8  You")).toBe(true)
    await h.click("Next", 1)
    expect(await until(h, "2/8  Your channel")).toBe(true)
    await h.click("Next", 1) // the channel's name is empty
    expect(await until(h, "Please answer this one.")).toBe(true)
    expect(h.text()).toContain("Fix the highlighted answers to continue.")
    expect(h.text()).toContain("2/8  Your channel")
    expect(focused(h)).toBe("w-channel_name") // the keyboard is on the answer to fix
  })
})

describe("the frame", () => {
  test("fits any size: the steps along the top, the step's title, and its buttons all in view", async () => {
    for (const [w, hh] of [[60, 18], [90, 24], [120, 30], [200, 60]] as const) {
      const h = await setup("onboard", [w, hh], PREVIEW)
      expect(await until(h, "1/8  You")).toBe(true)
      const lines = h.screen()
      expect(lines.length).toBeGreaterThanOrEqual(hh)
      expect(lines.slice(0, 3).join("")).toContain("Your channel") // the steps (or just this one, when narrow)
      const next = h.find("Next")
      expect(next).not.toBeNull()
      expect(next!.y).toBeLessThan(hh - 1) // above the last row, with a row of space under it
      await h.close()
    }
  })

  // Every first-run screen, resized while it's open the way a person drags a window: nothing pushes into the frame's
  // padding down each side, every button is there in full (they move onto another row when they don't fit side by
  // side), and the first words aren't cut off at the scrollbar. A button is "label|other label" when it can say
  // either, and ends in "?" when it's only there on some computers (Check again, while the health check finds
  // something to fix). "label^18" is a button inside the scroll area (Copy prompt, right under step 1): it's on screen
  // from 18 rows up, and a shorter window scrolls to it.
  const SIZES = [[40, 16], [40, 36], [46, 14], [56, 20], [66, 18], [80, 24], [100, 30], [160, 46], [120, 40]] as const
  const SCREENS: [string, string, string[], string, (h: Headless) => Promise<unknown>][] = [
    ["the tools", "tools", ["Set up (about 570 MB)", "Skip for now"], "Let's get ReelForge ready. Everything downloads into this folder", (h) => until(h, "Desktop shortcut")],
    ["the downloads", "tools", ["Next: your channel|Continue", "Check again?"], "Sound library", async (h) => {
      await until(h, "Desktop shortcut")
      await h.click("Skip for now", 2)
      await until(h, "Health check", 50)
      await h.settle(300)
    }],
    ["the questions", "onboard", ["Back", "Next"], "Welcome! Answer a few questions and your AI will know your channel inside out.", (h) => until(h, "1/8  You")],
    ["the last screen", "done", ["Copy prompt^18", "Open ReelForge to log in", "Close"], "You're all set! Night Physics is ready to make videos.", (h) => until(h, "You're all set")],
  ]
  for (const [name, start, buttons, phrase, ready] of SCREENS)
    test(`${name}: whole at every size while it's resized, with its buttons and words in full`, async () => {
      const h = await setup(start, [120, 40], PREVIEW)
      await ready(h)
      const wanted = buttons.filter((b) => !b.endsWith("?") || h.find(b.slice(0, -1))).map((b) => b.replace(/\?$/, ""))
      const wrong: string[] = []
      for (const [w, hh] of SIZES) {
        h.app.resize(w, hh)
        await h.settle(50)
        const rows = h.screen().slice(0, hh).map((r) => [...r])
        const at = `${w}x${hh}`
        // the frame keeps 4 columns clear down each side: nothing on the screen pushes into them
        if (rows.some((r) => r.slice(0, 4).join("").trim() || r.slice(w - 4).join("").trim())) wrong.push(`${at}: edges`)
        // from a column on (the words' own, past the list of steps), without the pictures, as one line of text
        const text = (from: number) =>
          rows.map((r) => r.slice(from).join("").replace(/[█▀▄┃│]/g, " ")).join(" ").replace(/\s+/g, " ")
        for (const b of wanted) {
          const [labels, minRows] = b.split("^")
          if (minRows && hh < Number(minRows)) continue
          if (!labels!.split("|").some((label) => text(0).includes(label))) wrong.push(`${at}: button "${labels}"`)
        }
        if (!text(h.find(phrase.split(" ")[0]!)?.x ?? 0).includes(phrase)) wrong.push(`${at}: "${phrase}"`)
      }
      expect(wrong).toEqual([])
    })
})

describe("ready", () => {
  test("the last screen has a Copy prompt button, not the prompt itself, and it copies the prompt with the folder in it", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "reelforge-copied-"))
    const copied = join(tmp, "copied.txt")
    try {
      const h = await setup("done", [130, 50], PREVIEW, { REELFORGE_COPIED: copied })
      expect(await until(h, "You're all set")).toBe(true)
      const text = words(h)
      expect(text).toContain(
        "1. Copy the prompt for your AI with the button below. It has your ReelForge folder's path in it, so there's " +
          "nothing to drag in. Copy prompt 2. Paste it into Claude Code",
      )
      expect(text).not.toContain("I make videos for my channel") // the button copies it; the screen doesn't show it
      expect(text).not.toContain("drag a file")
      expect(text).not.toContain("here's my channel")
      expect(text).not.toContain("Show this folder") // the prompt has the folder in it
      await h.click("Copy prompt", 2)
      for (let i = 0; i < 25 && !existsSync(copied); i++) await h.settle(200)
      expect(readFileSync(copied, "utf-8")).toBe(
        "I make videos for my channel, Night Physics, with ReelForge. My ReelForge folder is:\nC:\\Users\\you\\ReelForge\n\n" +
          "Work in that folder from now on. First read the notes it has for you, and follow them: CLAUDE.md if you're " +
          "Claude, AGENTS.md if you're another AI. Then make my first video.\n-- copied --\n",
      )
      expect(words(h)).toContain("Copied Now paste it into your AI.")
      expect(h.exits).toEqual([]) // copying leaves the screen open
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test("in a 120x30 window Copy prompt sits right under step 1, on screen, and has the keyboard", async () => {
    const h = await setup("done", [120, 30], PREVIEW)
    expect(await until(h, "You're all set")).toBe(true)
    const rows = h.screen().slice(0, 30)
    const step = rows.findIndex((r) => r.includes("1. Copy the prompt for your AI"))
    const copy = rows.findIndex((r) => r.includes("Copy prompt"))
    expect(step).toBeGreaterThan(0)
    expect(copy).toBeGreaterThan(step)
    expect(copy - step).toBeLessThanOrEqual(4) // straight under step 1 (two rows at this width), not in the button row
    expect(rows.findIndex((r) => r.includes("Open ReelForge to log in"))).toBeGreaterThan(copy)
    expect(focused(h)).toBe("copy")
    expect(h.text()).not.toContain("I make videos for my channel")
    expect(h.text()).not.toContain("Show this folder")
  })

  test("setup run again on a channel: Copy prompt copies the update prompt, still with the folder in it", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "reelforge-copied-"))
    const copied = join(tmp, "copied.txt")
    try {
      const h = await setup("done", [130, 50], { ...PREVIEW, again: true }, { REELFORGE_COPIED: copied })
      expect(await until(h, "You're all set")).toBe(true)
      const text = words(h)
      expect(text).toContain("You're all set! Night Physics's answers are updated.")
      expect(text).not.toContain("I make videos for my channel")
      expect(text).toContain("2. Paste it into Claude Code")
      expect(text).toContain("It reads the updated notes and tells you what changed")
      expect(text).not.toContain("Then make my first video")
      await h.click("Copy prompt", 2)
      for (let i = 0; i < 25 && !existsSync(copied); i++) await h.settle(200)
      const got = readFileSync(copied, "utf-8")
      expect(got).toContain("My ReelForge folder is:\nC:\\Users\\you\\ReelForge\n\nWork in that folder.")
      expect(got).toContain("Then tell me in a few lines what changed, and use it from my next video on.\n-- copied --\n")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  test("Open ReelForge opens it on the Accounts tab when Instagram or X needs a log-in", async () => {
    const h = await setup("done", [130, 50], PREVIEW) // tall enough for the background stats, under what's next
    expect(await until(h, "You're all set!")).toBe(true)
    expect(await until(h, "Background stats: Your stats will update every 60 minutes")).toBe(true)
    await h.click("Open ReelForge to log in", 2)
    expect(h.exits).toEqual([{ code: 0, result: { open: "dashboard", tab: "accounts" } }])
  })
})
