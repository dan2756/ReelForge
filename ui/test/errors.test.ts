// What the window makes of a call its Python side fails: a pop-up that says so, and the screen as it was, on the demo's
// window and the first-run screens (failing_preload.py) and on a channel in a scratch folder (posting_preload.py), each
// with the calls a test names raising. Never a silent nothing, and never a promise nobody caught: bun fails a test for
// one of those by itself, so every test here would fail without the catch it is about. (A failing Post… is in
// posting.test.ts.)

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { headless, type Headless } from "../scripts/headless.ts"
import { ROOT } from "../src/bridge.ts"
import { toasts } from "../src/kit/panel.ts"
import { setup, until, window, closeAll } from "./helpers.ts"
import { ownData } from "./scratch.ts"

afterEach(closeAll)

let open: Headless | null = null
let tmp = ""

afterEach(async () => {
  await open?.close()
  open = null
  toasts.clear()
  if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  tmp = ""
})

const frame = (h: Headless) => h.screen().map((r) => r.replace(/▀/g, " ")).join("\n")
const SAID = "Something went wrong"
const FAILING = (fail: string) => ({ REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", "failing_preload.py"), REELFORGE_TEST_FAIL: fail })

/** A channel in a scratch folder, with what the test asks its preload for. */
async function kit(ask: object, tab: string, size: [number, number] = [150, 68]): Promise<Headless> {
  tmp = mkdtempSync(join(tmpdir(), "reelforge-errors-"))
  open = await headless("dashboard", { tab }, size[0], size[1], {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", "posting_preload.py"),
    REELFORGE_TEST_ROOT: tmp,
    REELFORGE_TEST_POSTING: JSON.stringify(ask),
  })
  await open.settle(3000)
  return open
}

describe("a call that fails in the ReelForge window", () => {
  test("Type in stats: Save says so, and the dialog stays with what was typed", async () => {
    const h = await kit({ needs_login: ["x"], fail: "save_logged_stats" }, "accounts")
    await h.click("Type in stats", 2)
    expect(await until(h, "TYPE IN STATS")).toBe(true)
    await h.type("1234")
    await h.click("▐ Save ▌", 3)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h).replace(/\s+/g, " ")).toContain("RuntimeError: boom")
    expect(frame(h)).toContain("TYPE IN STATS") // nothing was saved, so it didn't close as if it had
    expect(frame(h)).toContain("1234")
  })

  test("a sign-up page that doesn't open isn't said to have opened", async () => {
    const h = await window("accounts", [180, 50], false, { unconnected: ["x"] }, { ...ownData("failing_preload.py"), REELFORGE_TEST_FAIL: "open_signup" })
    await h.click(" Sign up → ", 2)
    expect(await until(h, "MAKE YOUR X ACCOUNT")).toBe(true)
    await h.click("Open X sign-up →", 2)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h)).not.toContain("✓ Opened")
    expect(frame(h)).toContain("MAKE YOUR X ACCOUNT") // still there, to try again
  })

  test("the Settings tab's typed-name dialogs: the pop-up says it didn't happen", async () => {
    const h = await kit({ fail: ["factory_reset", "uninstall"] }, "settings", [150, 72]) // tall enough for the danger zone
    for (const [button, title, go] of [
      ["Factory reset…", "FACTORY RESET", "Reset ReelForge"],
      ["Uninstall…", "UNINSTALL REELFORGE", "Uninstall ReelForge"],
    ] as const) {
      await h.click(button, 2)
      expect(await until(h, title)).toBe(true)
      await h.type("Night Physics", 300)
      await h.click(`▐ ${go} ▌`, 3)
      expect(await until(h, SAID)).toBe(true)
      expect(frame(h).replace(/\s+/g, " ")).toContain("RuntimeError: boom")
      expect(h.exits).toEqual([]) // and ReelForge stays open
      toasts.clear()
      await h.press("escape", 300)
    }
  })
})

describe("a call that fails on the first-run screens", () => {
  test("the channel's questions that can't be read say so, and Esc still leaves", async () => {
    const h = await setup("onboard", [140, 46], { preview: true }, FAILING("onboard_start"))
    expect(await until(h, SAID)).toBe(true)
    await h.press("escape", 300)
    expect(frame(h)).toContain("Leave without saving?")
  })

  test("Next that fails keeps the step and its answers", async () => {
    const h = await setup("onboard", [140, 46], { preview: true }, FAILING("onboard_next"))
    expect(frame(h)).toContain("1/8  You")
    await h.click("Next", 1)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h)).toContain("1/8  You")
  })

  test("Create my studio that fails stops saying it is writing", async () => {
    const h = await setup("onboard", [140, 46], { preview: true }, FAILING("onboard_create"))
    for (let step = 0; step < 7; step++) await h.click("Next", 1)
    expect(frame(h)).toContain("8/8")
    const at = frame(h).split("\n").findLastIndex((r) => r.includes("Create my studio")) // the button (the words above it name it too)
    h.app.click([...h.screen()[at]!].join("").lastIndexOf("Create my studio") + 2, at)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h)).not.toContain("Writing your studio…")
    expect(h.exits).toEqual([])
  })

  test("a sign-up guide that can't be read opens no empty dialog", async () => {
    const h = await setup("onboard", [140, 46], { preview: true }, FAILING("signup_guide"))
    for (let step = 0; step < 4; step++) await h.click("Next", 1)
    await h.click("No account? Sign up", 2)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h)).toContain("5/8  Your accounts")
    expect(h.find("Your @handle")).toBeNull()
  })

  test("inside a sign-up guide: a page that doesn't open isn't said to have opened, and Done that fails keeps the guide", async () => {
    const h = await setup("onboard", [140, 46], { preview: true }, FAILING("open_signup,signup_handle"))
    for (let step = 0; step < 4; step++) await h.click("Next", 1)
    await h.click("No account? Sign up", 2)
    expect(await until(h, /Make your TikTok account/i)).toBe(true)
    await h.click("Open TikTok sign-up →", 2)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h)).not.toContain("Opened")
    toasts.clear()
    await h.settle(200)
    await h.click("▐ Done ▌", 3)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h)).toMatch(/Make your TikTok account/i)
  })

  test("the step after the tools: the screen stays, with its button to press again", async () => {
    const h = await setup("tools", [120, 40], { preview: true }, FAILING("after_tools"))
    for (let i = 0; i < 40 && !h.find("Desktop shortcut"); i++) await h.settle(100)
    await h.click("Skip for now", 2)
    expect(await until(h, "Health check")).toBe(true)
    const next = /▐ +(Next: your channel|Continue) +▌/
    expect(frame(h)).toMatch(next)
    await h.click(frame(h).match(next)![1]!, 2)
    expect(await until(h, SAID)).toBe(true)
    expect(frame(h)).toContain("Health check")
    expect(frame(h)).toMatch(next)
  })

  test("the last screen keeps its buttons when what it says can't be read", async () => {
    const h = await setup("done", [130, 40], { preview: true }, FAILING("done_info"))
    expect(await until(h, SAID)).toBe(true)
    await h.click("Close", 2)
    expect(h.exits).toEqual([{ code: 0, result: undefined }])
  })
})
