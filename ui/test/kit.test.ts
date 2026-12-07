// The pieces the window is drawn with, on their own: writing inside the clip, the panels' colour, the big digits,
// the curves' edges against a chart's grid, cutting text by the columns it takes, and how the header fits.

import { describe, expect, test } from "bun:test"
import { createTestApp, type Frame } from "tui"
import { headerFit, tabWindow } from "../src/dashboard/app.ts"
import { clip, put } from "../src/kit/clip.ts"
import { button, control, segs } from "../src/kit/control.ts"
import { textBox } from "../src/kit/fields.ts"
import { wrapSegs } from "../src/kit/markdown.ts"
import { stretched } from "../src/kit/lists.ts"
import { wrapText } from "../src/kit/panel.ts"
import { digitsCells, hasDigits, picture, shown } from "../src/kit/pixels.ts"
import { cellLen, type Segs } from "../src/lib/styled.ts"
import { DASH } from "../src/theme.ts"

/** A screen `columns` by `rows` drawn once by `draw`, inside a fresh clip and picture. */
function drawn(columns: number, rows: number, draw: (frame: Frame) => void) {
  return createTestApp({
    columns,
    rows,
    view: (frame) => {
      clip.reset(frame.rect, "#000000")
      picture.begin(columns, rows)
      draw(frame)
    },
  })
}

describe("put", () => {
  test("keeps to the clip on every side, a whole character at a time", () => {
    const app = drawn(20, 4, (frame) => {
      clip.push({ x: 4, y: 1, columns: 6, rows: 2 })
      put(frame, 2, 1, "abcdefghij") // starts left of the clip
      put(frame, 4, 0, "above") // above it
      put(frame, 4, 2, "漢字漢字") // wide characters: never half of one at the edge
      put(frame, 4, 3, "below")
      clip.pop()
    })
    const rows = app.screen()
    expect(rows[0] ?? "").toBe("")
    expect(rows[1]).toBe("    cdefgh")
    expect(rows[2]).toBe("    漢字漢")
    expect(rows[3] ?? "").toBe("")
  })

  test("text with no background of its own takes the ground it's on", () => {
    const app = drawn(10, 1, (frame) => {
      clip.push(frame.rect, "#123456")
      put(frame, 0, 0, "hi", { fg: "#ffffff" })
      clip.pop()
    })
    expect(app.cell(0, 0).bg).toBe("#123456")
  })
})

describe("the pictures", () => {
  test("a panel's colour is one its pixels show exactly, so the words on it sit on the same colour", () => {
    expect(shown(DASH.surface)).toBe(DASH.surface)
    expect(shown("#0a0a0a")).toBe("#080808") // (what #0a0a0a came out as: a faint box round every word)
  })

  test("the big digits: 3 pixels and a gap each, and the letters the numbers end in", () => {
    expect(digitsCells("17.5K")).toBe(4 * 4 + 2 - 1)
    expect(hasDigits("2,741,005")).toBe(true)
    expect(hasDigits("1.2M")).toBe(true)
    expect(hasDigits("n/a")).toBe(false)
  })

  test("a curve's fine edge never wipes out a grid line in its cell, nor puts one in the panel under it", () => {
    const GRID = 0x333333
    const app = drawn(8, 4, (frame) => {
      picture.block(0, 0, 8, 8, 0x080808)
      picture.block(0, 2, 8, 3, GRID) // a grid line: the upper half of row 1
      for (let x = 0; x < 8; x++) picture.heights[x] = 3.4 // the curve's line in the lower half of the same row
      picture.curve(0, 0, 8, 4, 0x52a8ff, 0.4)
      picture.flush(frame, { x: 0, y: 0, columns: 8, rows: 2 })
      // a later part, under the chart: nothing of the curve's is left to draw into it
      picture.flush(frame, { x: 0, y: 2, columns: 8, rows: 2 })
    })
    for (let x = 0; x < 8; x++) {
      const cell = app.cell(x, 1)
      expect(cell.text).toBe("▀") // the plain half pixels: the grid line keeps its half of the cell
      expect(cell.fg).toBe("#313131") // (the grid's grey, at the 32 levels a pixel's colour has)
    }
  })
})

describe("a text box half scrolled out of its view", () => {
  test("shows the lines that belong in the rows in view, and takes clicks only there", () => {
    let pressed = 0
    const app = createTestApp({
      columns: 30,
      rows: 8,
      mouse: true,
      view: (frame) => {
        clip.reset(frame.rect, "#000000")
        picture.begin(30, 8)
        // a button over the box's hidden rows, drawn first (as a step's title is, above the view that scrolls)
        control(frame, "under", { x: 0, y: 0, columns: 30, rows: 2 }, { mouse: (key) => (key.mouse?.action === "press" ? ((pressed += 1), true) : false) }, () => {})
        clip.push({ x: 0, y: 2, columns: 30, rows: 6 })
        textBox(frame, "box", { x: 0, y: 0, columns: 20, rows: 4 }, "one\ntwo\nthree\nfour", () => {})
        clip.pop()
      },
    })
    const rows = app.screen()
    expect(rows[2]).toContain("three") // its third line, in its third row: the first two are out of view
    expect(rows[3]).toContain("four")
    expect(rows[0] ?? "").not.toContain("one") // nothing of it painted outside the view
    app.click(5, 1) // on a hidden row of it
    expect(app.focused()).not.toBe("box/field")
    expect(pressed).toBe(1) // ... the click went to what's drawn there
    app.click(5, 3) // on a row in view
    expect(app.focused()).toBe("box/field")
  })
})

describe("a button", () => {
  test("that turns disabled while it has the keyboard keeps it (and shows it), and pressing it does nothing", () => {
    let disabled = false
    let pressed = 0
    const app = createTestApp({
      columns: 30,
      rows: 2,
      view: (frame) => {
        clip.reset(frame.rect, "#000000")
        picture.begin(30, 2)
        button(frame, "first", 0, 0, "First", () => {})
        button(frame, "post", 10, 0, "Post", () => (pressed += 1), { disabled })
      },
    })
    app.press("tab") // (from the first control, which has it as the app starts)
    expect(app.focused()).toBe("post/face")
    disabled = true // (as Post… greys out the moment it's pressed)
    app.frame.redraw()
    app.settle()
    expect(app.focused()).toBe("post/face") // not dropped to the first control
    expect(app.cell(13, 0).underline).toBe(true) // where the keyboard is still shows
    app.press("enter")
    expect(pressed).toBe(0)
  })
})

describe("cutting and wrapping text by the columns it takes", () => {
  test("a chip in a line is cut by columns, never mid-letter", () => {
    const app = drawn(12, 1, (frame) => {
      segs(frame, 0, 0, [["チャンネル名前", "#ffffff"]], { width: 7 })
    })
    expect(cellLen(app.screen()[0]!.trimEnd())).toBeLessThanOrEqual(7)
  })

  test("a path wider than a line breaks after a folder, never inside a folder's name", () => {
    const path = "/private/var/folders/q2/p1t6rgxj5fj32g1dc7dmd49r0000gn/T/reelforge-settings-ULV6Bd-home/ReelForge"
    const text = (line: Segs) => line.map((s) => s[0]).join("")
    // (cut by columns, the first line would end in "-home/Reel")
    expect(wrapSegs([[path, ""]], 92).map(text)).toEqual(["/private/var/folders/q2/p1t6rgxj5fj32g1dc7dmd49r0000gn/T/reelforge-settings-ULV6Bd-home/", "ReelForge"])
    expect(wrapSegs([["C:\\Users\\you\\ReelForge", ""]], 12).map(text)).toEqual(["C:\\Users\\", "you\\", "ReelForge"])
  })

  test("a word wider than a line breaks by the columns its letters take", () => {
    const lines = wrapText("漢字漢字漢字", 5)
    for (const line of lines) expect(cellLen(line)).toBeLessThanOrEqual(5)
    expect(lines.join("")).toBe("漢字漢字漢字")
  })
})

describe("the header", () => {
  const tabs = [8, 6, 7, 5, 8, 8, 7]
  const tabsW = (gap: number) => tabs.reduce((a, b) => a + b + 2, 0) + gap * (tabs.length - 1)
  const right = (words: boolean, when: boolean) => (words ? 50 : 28) + (when ? 9 : 0)

  test("a wide window has the wordmark, the words and when the stats were read", () => {
    expect(headerFit(200, "Night Physics", tabsW, right)).toMatchObject({ mark: true, words: true, when: true })
  })

  test("narrower, the words become signs before the tabs come closer, and the name is never cut below 12", () => {
    const f = headerFit(100, "A channel with a very long name", tabsW, right)
    expect(f.words).toBe(false)
    expect(f.nameRoom).toBeGreaterThanOrEqual(12)
  })

  test("tabs that don't fit slide so the open one shows, whole names only", () => {
    const [first, last] = tabWindow(tabs.map((w) => w + 2), 1, 5, 40)
    expect(first).toBeLessThanOrEqual(5)
    expect(last).toBeGreaterThanOrEqual(5)
  })
})

describe("tables", () => {
  test("the stretching column takes what's left, and columns after it go whole when there's no room", () => {
    const cols = [
      { key: "title", label: [["Title", ""]] as [string, string][], width: 10, right: false },
      { key: "views", label: [["Views", ""]] as [string, string][], width: 8, right: true },
      { key: "age", label: [["Age", ""]] as [string, string][], width: 5, right: true },
    ]
    expect(stretched(cols, 60, "title").find((c) => c.key === "title")!.width).toBe(60 - 1 - (8 + 2) - (5 + 2) - 2)
    const narrow = stretched(cols, 25, "title") // (all three take 30)
    expect(narrow.map((c) => c.key)).not.toContain("age")
  })
})
