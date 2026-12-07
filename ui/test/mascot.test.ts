// The mascot (src/kit/mascot.ts): drawn in half-block pixels at his fixed size, moving by the frame's clock with one
// redraw asked for each time his picture changes (never 60 a second), playing an intro once before his loop, and
// holding his best frame for pictures. Then where he stands: beside first-time setup's screens when the window has
// room (and not when it hasn't), and under the channel questions' steps.

import { afterEach, describe, expect, test } from "bun:test"
import { createTestApp, type Frame } from "tui"
import { clip } from "../src/kit/clip.ts"
import { ANIMATIONS, MASCOT, MASCOT_BODY, mascot, mascotAt, POSE, type MascotOptions } from "../src/kit/mascot.ts"
import { picture } from "../src/kit/pixels.ts"
import type { SetupInit } from "../src/setup/app.ts"
import { frameLayout } from "../src/setup/frame.ts"
import { setup, until, type Headless, closeAll } from "./helpers.ts"

afterEach(closeAll)

/** A test app that draws only him, at the top left. */
function draw(o: MascotOptions) {
  const app = createTestApp({
    columns: 60,
    rows: 24,
    view: (frame: Frame) => {
      clip.reset(frame.rect, "#000000")
      picture.begin(frame.rect.columns, frame.rect.rows, 0)
      mascot(frame, "test", 0, 0, o)
    },
  })
  app.settle()
  return app
}

/** His picture: each of his cells' character and colours. */
function look(app: ReturnType<typeof createTestApp>): string {
  const out: string[] = []
  for (let y = 0; y < MASCOT.height; y++)
    for (let x = 0; x < MASCOT.width; x++) {
      const c = app.cell(x, y)
      out.push(`${c.text}${c.fg}${c.bg}`)
    }
  return out.join("|")
}

const total = (name: keyof typeof ANIMATIONS) => ANIMATIONS[name].durations.reduce((a, b) => a + b, 0)

afterEach(() => {
  delete process.env.REELFORGE_MASCOT_STILL
})

describe("mascot", () => {
  test("his size", () => {
    expect(MASCOT).toEqual({ width: 43, height: 18 })
    expect(MASCOT_BODY).toEqual({ width: 35, height: 11 })
  })

  test("drawn in half blocks, inside his 43 x 18 cells, leaving the cells he doesn't touch alone", () => {
    const app = draw({ animation: "idle" })
    const rows = app.screen()
    expect(rows.join("").split("").filter((c) => c === "▀").length).toBeGreaterThan(200)
    rows.forEach((row, y) => {
      const used = [...row].map((c, x) => (c === " " ? -1 : x)).filter((x) => x >= 0)
      if (y >= MASCOT.height) expect(used).toEqual([])
      else for (const x of used) expect(x).toBeLessThan(MASCOT.width)
    })
    // his idle pose leaves the top rows of his canvas (the hammer's room) empty
    expect(rows[0]!.trim()).toBe("")
  })

  test("moves by asking for one redraw when his picture changes, never keeping the frame loop running", async () => {
    const app = draw({ animation: "forge" })
    const first = look(app)
    expect(app.frame.animating).toBe(false)
    await Bun.sleep(400) // his timer asks for the next frame
    app.advance(400) // (the test app's clock moves only when told; it draws only what asked to be drawn)
    expect(look(app)).not.toBe(first)
    expect(app.frame.animating).toBe(false)
  })

  test("plays the intro once, then his loop", () => {
    expect(mascotAt({ once: "wink", animation: "idle" }, 0)).toMatchObject({ animation: "wink", index: 0 })
    expect(mascotAt({ once: "wink", animation: "idle" }, total("wink") - 1).animation).toBe("wink")
    expect(mascotAt({ once: "wink", animation: "idle" }, total("wink") + 10)).toMatchObject({ animation: "idle", index: 0 })
    expect(mascotAt({ animation: "idle" }, total("idle") + 10)).toMatchObject({ animation: "idle", index: 0 })
    expect(mascotAt({ animation: "forge" }, 10).next).toBe(ANIMATIONS.forge.durations[0]! - 10)

    const intro = draw({ once: "wink", animation: "idle" })
    intro.frame.redraw()
    intro.advance(total("wink") + 60)
    const idle = draw({ animation: "idle" })
    // back on the idle loop, at its first frame
    expect(look(intro)).toBe(look(idle))
  })

  test("holds a pose for pictures", async () => {
    process.env.REELFORGE_MASCOT_STILL = "1"
    const app = draw({ animation: "forge" })
    const held = look(app)
    await Bun.sleep(300)
    app.frame.redraw()
    app.advance(2000)
    expect(look(app)).toBe(held)
    expect(POSE.forge).toBe(3)
    delete process.env.REELFORGE_MASCOT_STILL
    const moving = draw({ animation: "forge" })
    expect(look(moving)).not.toBe(held) // the hammer up at the start, held coming down
  })
})

// ---------------------------------------------------------------- where he stands

/** A logo grid of w x h cells, for the frame's layout. */
const grid = (w: number, h: number) => Array.from({ length: h }, () => Array.from({ length: w }, () => [" ", null, null] as [string, null, null]))
const INIT = { big: grid(95, 8), anvil: grid(11, 3) } as unknown as SetupInit

describe("the setup frame's room for him", () => {
  test("beside the content under the small logo in a 120 x 30 terminal, and the full logo once it's tall enough", () => {
    expect(frameLayout(INIT, 120, 30, 30, true)).toEqual({ logo: "anvil", mascot: true, content: 67, rows: 23 })
    expect(frameLayout(INIT, 122, 30, 30, false)).toEqual({ logo: "big", mascot: false, content: 114, rows: 15 })
    expect(frameLayout(INIT, 150, 42, 30, true)).toEqual({ logo: "big", mascot: true, content: 97, rows: 27 })
  })

  test("not when the content would get too narrow, or the window is short", () => {
    expect(frameLayout(INIT, 110, 40, 30, true).mascot).toBe(false)
    expect(frameLayout(INIT, 140, 25, 30, true)).toEqual({ logo: null, mascot: false, content: 132, rows: 22 })
  })
})

/** Rows where he's drawn, from a column on and below the logo: his red pixels (the forge's fire on his face and
 * horn), in half blocks, more than five to a row. */
function drawnAt(h: Headless, from: number, to = Infinity): number[] {
  const red = (c: string | number) => {
    if (typeof c !== "string" || !c.startsWith("#")) return false
    const n = parseInt(c.slice(1), 16)
    const r = (n >> 16) & 255
    const g = (n >> 8) & 255
    return r >= 0x90 && g < r / 2
  }
  const { columns, rows } = h.app.frame.rect
  const out: number[] = []
  for (let y = 7; y < rows; y++) {
    let n = 0
    for (let x = from; x < Math.min(to, columns); x++) {
      const c = h.app.cell(x, y)
      if (c.text === "▀" && (red(c.fg) || red(c.bg))) n++
    }
    if (n > 5) out.push(y)
  }
  return out
}

describe("where he shows up", () => {
  test("first-time setup: beside the tools in a 122 x 30 terminal, with every tool still on screen", async () => {
    const h = await setup("tools", [122, 30], { preview: true })
    expect(await until(h, "Desktop shortcut")).toBe(true)
    expect(drawnAt(h, 75).length).toBeGreaterThan(3)
    expect(drawnAt(h, 0, 75)).toEqual([]) // and nowhere else
    expect(h.find("Downloads come only from the official sites")).not.toBeNull()
    expect(h.find("Set up (about 570 MB)")).not.toBeNull()
  })

  test("first-time setup: not in a narrow terminal, which keeps its layout", async () => {
    const h = await setup("tools", [100, 30], { preview: true })
    expect(await until(h, "Desktop shortcut")).toBe(true)
    expect(drawnAt(h, 0)).toEqual([])
  })

  test("the channel's questions: under the list of steps", async () => {
    const h = await setup("onboard", [122, 30], { preview: true })
    expect(await until(h, "1/8  You")).toBe(true)
    const list = h.screen().findIndex((r) => r.includes("Review"))
    expect(list).toBeGreaterThan(0)
    expect(drawnAt(h, 0, 40).some((y) => y > list)).toBe(true)
  })
})
