// The README's screenshots, drawn: each screen on tui's test app with the real Python side on demo data (sample data
// from scripts/shots_preload.py), clicked through where a picture needs it, then written as an SVG of a terminal
// window. scripts/screenshots.py turns the SVGs into PNGs.
//
//   bun scripts/shots.ts <out folder> [name ...]      every shot, or just these

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { ROOT } from "../src/bridge.ts"
import { DASH } from "../src/theme.ts"
import { headless, type Headless, type TestApp } from "./headless.ts"

type Size = [number, number]
const APP: Size = [180, 50]
const GUIDE: Size = [200, 56]

interface Shot {
  screen: "dashboard" | "setup"
  options: Record<string, unknown>
  size: Size
  folder: "docs/screenshots" | "dashboard/docs"
  then?: (h: Headless) => Promise<void>
}

const demo = (tab: string, drawer = false) => ({ demo: true, screenshots: true, only_demos: true, tab, drawer })

export const SHOTS: Record<string, Shot> = {
  "first-run": { screen: "setup", options: { start: "tools" }, size: [120, 34], folder: "docs/screenshots", then: waitForItems },
  "setup-format": { screen: "setup", options: { start: "onboard" }, size: [140, 46], folder: "docs/screenshots", then: toFormatStep },
  // Your accounts as a new channel sees it: the three recommended platforms, one handle typed in and two to sign up for
  "setup-accounts": { screen: "setup", options: { start: "onboard" }, size: [140, 46], folder: "docs/screenshots", then: toAccountsStep },
  "first-run-ready": { screen: "setup", options: { start: "done" }, size: [130, 36], folder: "docs/screenshots" },
  "app-overview": { screen: "dashboard", options: demo("overview"), size: APP, folder: "docs/screenshots" },
  "app-notifications": { screen: "dashboard", options: demo("overview", true), size: APP, folder: "docs/screenshots" },
  "app-videos": { screen: "dashboard", options: demo("videos"), size: APP, folder: "docs/screenshots" },
  "app-compare": { screen: "dashboard", options: demo("compare"), size: APP, folder: "docs/screenshots" },
  // wide enough for YouTube's line of the preview, its hashtags included, in one row
  "app-publish": { screen: "dashboard", options: demo("publish"), size: [204, 56], folder: "docs/screenshots", then: pickFirstVideo },
  // X left unconnected, so Accounts shows its Connect box
  "app-accounts": { screen: "dashboard", options: { ...demo("accounts"), unconnected: ["x"] }, size: APP, folder: "docs/screenshots" },
  // the profile button's menu: the demo's two channels (Delete beside the other one), New profile and this one's settings
  "app-profiles": { screen: "dashboard", options: demo("overview"), size: APP, folder: "docs/screenshots", then: openProfiles },
  // the Settings tab, tall enough for all of it, with the FAQ's first answer open
  "app-settings": { screen: "dashboard", options: demo("settings"), size: [180, 96], folder: "docs/screenshots", then: openFirstAnswer },
  // the Stats tab: views, followers and likes added up across the platforms, each with its breakdown
  "app-stats": { screen: "dashboard", options: demo("totals"), size: APP, folder: "docs/screenshots" },
  "app-updates": { screen: "dashboard", options: demo("updates"), size: [184, 50], folder: "docs/screenshots" },
  "app-notification-click": { screen: "dashboard", options: demo("overview", true), size: APP, folder: "docs/screenshots", then: clickAVideoNote },
  overview: { screen: "dashboard", options: demo("overview", true), size: GUIDE, folder: "dashboard/docs" },
  "notification-click": { screen: "dashboard", options: demo("overview", true), size: GUIDE, folder: "dashboard/docs", then: clickAVideoNote },
  updates: { screen: "dashboard", options: demo("updates"), size: GUIDE, folder: "dashboard/docs" },
}

async function waitForItems(h: Headless) {
  for (let i = 0; i < 50 && !h.find("Desktop shortcut"); i++) await h.settle(100)
}

async function toFormatStep(h: Headless) {
  await h.settle(800)
  for (let step = 0; step < 2; step++) await h.click("Next", 1)
  await h.settle(800)
}

async function toAccountsStep(h: Headless) {
  await h.settle(800)
  for (let step = 0; step < 4; step++) await h.click("Next", 1)
  await h.settle(800)
}

async function openProfiles(h: Headless) {
  await h.press("p", 800)
}

async function openFirstAnswer(h: Headless) {
  await h.click("Which model does my AI use", 3)
}

async function pickFirstVideo(h: Headless) {
  await h.click("demo_", 2)
  // its caption comes from the Python side, on a busy computer after the click's settle
  for (let i = 0; i < 30 && /Caption +0\//.test(h.text()); i++) await h.settle(100)
}

/** Click the newest notification about a video (taking off, or passing a views milestone) in the drawer. */
async function clickAVideoNote(h: Headless) {
  const notes = h.bridge.view<{ items: { title: [string, string][] }[] }>("notes")
  const title = notes?.items.map((n) => n.title.map((s) => s[0]).join("")).find((t) => /^(Taking off|A video passed)/.test(t))
  if (!title) throw new Error("no notification about a video")
  await h.click(title.slice(0, 20), 2) // opens what it's about
  await h.settle(1000)
}

// ---------------------------------------------------------------- the picture

const CW = 12 // a cell, in px (JetBrains Mono at 20px)
const CH = 24
const PAD = 8
const BAR = 40 // the window's title bar
const COLS = 8 // a cell is 8 sub-columns by 24 sub-rows: halves, quadrants and eighths all land on that grid
const SUBROWS = 24
const QUADRANTS = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█"
const BLOCKS: Record<string, [number, number, number, number][]> = {
  "█": [[0, 8, 0, 24]],
  "▀": [[0, 8, 0, 12]],
  "▐": [[4, 8, 0, 24]],
  "▔": [[0, 8, 0, 3]],
  "▕": [[7, 8, 0, 24]],
}
for (let k = 1; k <= 7; k++) BLOCKS[String.fromCodePoint(0x2580 + k)] = [[0, 8, 24 - 3 * k, 24]] // ▁▂▃▄▅▆▇
for (let k = 1; k <= 7; k++) BLOCKS[String.fromCodePoint(0x2590 - k)] = [[0, k, 0, 24]] // ▏▎▍▌▋▊▉
;[...QUADRANTS].forEach((ch, bits) => {
  if (!bits || BLOCKS[ch]) return
  BLOCKS[ch] = [0, 1, 2, 3].filter((p) => (bits >> p) & 1).map((p) => [(p % 2) * 4, (p % 2) * 4 + 4, Math.floor(p / 2) * 12, Math.floor(p / 2) * 12 + 12])
})
/** Diagonals drawn corner to corner, so they join up from cell to cell: which corners, as [x0, y0, x1, y1] in cells. */
const DIAGONALS: Record<string, [number, number, number, number]> = { "╱": [0, 1, 1, 0], "╲": [0, 0, 1, 1] }

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function color(c: string | number, fallback: string): string {
  return typeof c === "string" && c.startsWith("#") ? c : fallback
}

/** The screen as an SVG terminal window, block characters drawn as exact rectangles (a browser's fonts leave seams
 * between them) and diagonals corner to corner, the way Windows Terminal draws them. */
export function svg(app: TestApp, cols: number, rows: number, background: string, title = "ReelForge"): string {
  const W = cols * CW + 2 * PAD
  const H = BAR + rows * CH + PAD
  const font = (name: string) => "data:font/ttf;base64," + readFileSync(join(ROOT, "assets", "fonts", name)).toString("base64")
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" viewBox="0 0 ${W} ${H}">`,
    `<style>@font-face{font-family:"JBM";src:url("${font("JetBrainsMono-Regular.ttf")}")}` +
      `@font-face{font-family:"JBM";font-weight:bold;src:url("${font("JetBrainsMono-Bold.ttf")}")}` +
      `text{font-family:"JBM",monospace;font-size:20px;white-space:pre}</style>`,
    `<rect width="${W}" height="${H}" rx="10" fill="#1a1a1a"/>`,
    ...[["#ff5f57", 22], ["#febc2e", 42], ["#28c840", 62]].map(([c, x]) => `<circle cx="${x}" cy="${BAR / 2}" r="6.5" fill="${c}"/>`),
    `<text x="${W / 2}" y="${BAR / 2 + 6}" text-anchor="middle" style="font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:bold" fill="#d7d7d7">${esc(title)}</text>`,
    `<rect x="${PAD}" y="${BAR}" width="${cols * CW}" height="${rows * CH}" fill="${background}"/>`,
  ]
  const backs: string[] = []
  const rects: string[] = []
  const texts: string[] = []
  for (let row = 0; row < rows; row++) {
    const y = BAR + row * CH
    let run = ""
    let runStart = 0
    let runKey = ""
    let runFg = ""
    let runBold = false
    let runDeco = ""
    const flush = (end: number) => {
      if (run.trim())
        texts.push(
          `<text x="${PAD + runStart * CW}" y="${y + 18.5}" fill="${runFg}"${runBold ? ' font-weight="bold"' : ""}${runDeco ? ` text-decoration="${runDeco}"` : ""} textLength="${(end - runStart) * CW}" lengthAdjust="spacingAndGlyphs">${esc(run)}</text>`,
        )
      run = ""
    }
    for (let col = 0; col < cols; col++) {
      const cell = app.cell(col, row)
      if (cell.text === "") continue // a wide character's second half
      const width = col + 1 < cols && app.cell(col + 1, row).text === "" ? 2 : 1
      const fg = color(cell.inverse ? cell.bg : cell.fg, "#ededed")
      const bg = color(cell.inverse ? cell.fg : cell.bg, background)
      if (bg !== background)
        backs.push(`<rect x="${PAD + col * CW}" y="${y}" width="${width * CW + 0.6}" height="${CH + 0.6}" fill="${bg}" shape-rendering="crispEdges"/>`)
      const ch = cell.text
      const diag = DIAGONALS[ch]
      const parts = BLOCKS[ch]
      if (diag || parts) {
        flush(col)
        const x = PAD + col * CW
        if (diag) {
          const [x0, y0, x1, y1] = diag
          rects.push(`<line x1="${x + x0 * CW}" y1="${y + y0 * CH}" x2="${x + x1 * CW}" y2="${y + y1 * CH}" stroke="${fg}" stroke-width="1.6" stroke-linecap="square"/>`)
        } else
          for (const [c0, c1, r0, r1] of parts!)
            rects.push(
              `<rect x="${(x + (c0 * CW) / COLS).toFixed(2)}" y="${(y + (r0 * CH) / SUBROWS).toFixed(2)}" width="${(((c1 - c0) * CW) / COLS + 0.6).toFixed(2)}" height="${(((r1 - r0) * CH) / SUBROWS + 0.6).toFixed(2)}" fill="${fg}" shape-rendering="crispEdges"/>`,
            )
        continue
      }
      const deco = [cell.underline ? "underline" : "", cell.strikethrough ? "line-through" : ""].filter(Boolean).join(" ")
      const key = `${fg}|${cell.bold}|${deco}`
      if (run && key !== runKey) flush(col)
      if (!run) {
        runStart = col
        runKey = key
        runFg = fg
        runBold = cell.bold
        runDeco = deco
      }
      run += ch
      if (width === 2) col++
    }
    flush(cols)
  }
  return [...out, ...backs, ...rects, ...texts, "</svg>"].join("\n")
}

export async function take(name: string, outDir: string): Promise<string> {
  const shot = SHOTS[name]
  if (!shot) throw new Error(`no shot called ${name}`)
  process.env.REELFORGE_MASCOT_STILL = "1" // the mascot holds the moment each screen is about
  const env = {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "scripts", "shots_preload.py"),
    REELFORGE_QUADRANTS: "1",
    STUDIO_DRY_SYSTEM: "1",
    WT_SESSION: "screenshots", // ✓ rather than √, as in Windows Terminal
    REELFORGE_SHOT: name, // for the sample data that's only in one picture
  }
  const h = await headless(shot.screen, shot.options, shot.size[0], shot.size[1], env)
  try {
    await h.settle(2500)
    if (shot.then) await shot.then(h)
    await h.settle(600)
    const path = join(outDir, `${name}.svg`)
    writeFileSync(path, svg(h.app, shot.size[0], shot.size[1], DASH.bg))
    return path
  } finally {
    await h.close()
  }
}

if (import.meta.main) {
  const [out = "shots", ...names] = process.argv.slice(2)
  const dir = resolve(out)
  mkdirSync(dir, { recursive: true })
  for (const name of names.length ? names : Object.keys(SHOTS)) {
    const path = await take(name, dir)
    console.log(`${name}\t${SHOTS[name]!.folder}\t${path}`)
  }
  process.exit(0)
}
