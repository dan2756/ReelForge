// The window drawn without a terminal, on tui's test app, with the real Python side: what the screenshots
// (scripts/shots.ts) and the window's tests (test/) use.
//
//   bun scripts/headless.ts dashboard '{"demo": true, "tab": "videos"}' 180 50      prints the screen

import { createTestApp } from "tui"
import type { Bridge } from "../src/bridge.ts"
import type { Init } from "../src/dashboard/types.ts"
import { Root, Sides } from "../src/root.ts"
import type { SetupInit } from "../src/setup/app.ts"

export type TestApp = ReturnType<typeof createTestApp>

export interface Headless {
  app: TestApp
  root: Root
  /** The Python side the window started with (after switching profiles: sides.active). */
  bridge: Bridge
  sides: Sides
  /** Let the window take in what the Python side sent: a pause, then the frames that brought (and its motion). */
  settle: (ms?: number) => Promise<void>
  /** The screen as lines of text. */
  screen: () => string[]
  /** The screen as one string. */
  text: () => string
  /** Where some text first is on screen, or null. */
  find: (text: string) => { x: number; y: number } | null
  /** Click on some text (dx columns into it); throws when it isn't on screen. */
  click: (text: string, dx?: number) => Promise<void>
  /** Press a key ("tab", "enter", "x", "ctrl+q") and let the window take it in. */
  press: (key: string, ms?: number) => Promise<void>
  /** Type text and let the window take it in. */
  type: (text: string, ms?: number) => Promise<void>
  exits: { code: number; result?: object }[]
  close: () => Promise<void>
}

export async function headless(
  screen: "dashboard" | "setup",
  options: Record<string, unknown>,
  width: number,
  height: number,
  env: Record<string, string> = {},
): Promise<Headless> {
  // Nothing on this computer changes, and the window doesn't listen for the browser extension unless `env` asks
  // (REELFORGE_EXTENSION_PORT: "0", any free port).
  const sides = new Sides({ STUDIO_DRY_SYSTEM: "1", REELFORGE_EXTENSION_PORT: "off", ...env }, "")
  const opened = await sides.open<Init | SetupInit>(screen, options)
  const bridge = opened.bridge
  sides.adopt(bridge)
  const exits: { code: number; result?: object }[] = []
  const quit = (code = 0, result?: object) => void exits.push({ code, result })
  let redraw = () => {}
  const first =
    screen === "setup"
      ? { kind: "setup" as const, bridge, init: opened.init as SetupInit, options }
      : { kind: "dashboard" as const, bridge, init: opened.init as Init }
  const root = new Root(sides, first, quit, () => redraw(), screen === "setup")
  const app = createTestApp({ columns: width, rows: height, mouse: true, view: root.view, keys: root.keys })
  redraw = () => app.frame.redraw()
  app.settle()
  const settle = async (ms = 400) => {
    await Bun.sleep(ms)
    app.settle()
    // what's moving gets where it's going
    for (let i = 0; i < 8; i++) app.advance(150)
    app.settle()
  }
  const find = (text: string) => app.find(text)
  return {
    app,
    root,
    bridge,
    sides,
    settle,
    screen: () => app.screen(),
    text: () => app.screen().join("\n"),
    find,
    click: async (text: string, dx = 1) => {
      const at = find(text)
      if (!at) throw new Error(`"${text}" isn't on screen`)
      app.click(at.x + dx, at.y)
      await settle(300)
    },
    press: async (key: string, ms = 150) => {
      app.press(key)
      await settle(ms)
    },
    type: async (text: string, ms = 150) => {
      app.type(text)
      await settle(ms)
    },
    exits,
    close: async () => {
      const { done } = await sides.stop()
      await Promise.race([done, Bun.sleep(5000)])
      sides.active?.kill()
      bridge.kill()
      root.close()
    },
  }
}

if (import.meta.main) {
  const [screen = "dashboard", raw = "{}", w = "180", h = "50"] = process.argv.slice(2)
  const h1 = await headless(screen as "dashboard", JSON.parse(raw), Number(w), Number(h))
  await h1.settle(2500)
  console.log(h1.text())
  await h1.close()
  process.exit(0)
}
