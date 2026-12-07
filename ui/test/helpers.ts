// What the window's tests share: a real window on demo data (its real Python side, the sample data the screenshots
// use), closed after each test, and ways to read what it shows.

import { setDefaultTimeout } from "bun:test"
import { join } from "node:path"
import { headless, type Headless } from "../scripts/headless.ts"
import { ROOT } from "../src/bridge.ts"
import { TAB_NAMES } from "../src/dashboard/state.ts"
import { toasts } from "../src/kit/panel.ts"

export const PRELOAD = { REELFORGE_BRIDGE_PRELOAD: join(ROOT, "scripts", "shots_preload.py") }
setDefaultTimeout(40_000) // each test starts a real window (2.5 s to draw it) before its clicks and keys

let open: Headless[] = []

/** ReelForge's window on the demo channel, on a tab, `size` columns by rows. */
export async function window(tab = "overview", size: [number, number] = [180, 50], drawer = false, more: Record<string, unknown> = {}, env: Record<string, string> = {}): Promise<Headless> {
  const h = await headless("dashboard", { demo: true, only_demos: true, tab, drawer, ...more }, size[0], size[1], { ...PRELOAD, ...env })
  open.push(h)
  await h.settle(2500)
  return h
}

/** The first-run screens, from a screen ("tools", "onboard", "done"). */
export async function setup(start = "tools", size: [number, number] = [120, 34], more: Record<string, unknown> = {}, env: Record<string, string> = {}): Promise<Headless> {
  const h = await headless("setup", { start, ...more }, size[0], size[1], { ...PRELOAD, ...env })
  open.push(h)
  await h.settle(1500)
  return h
}

/** Close every window a test opened. Each test file registers it (afterEach(closeAll)): a hook registered here
 * would only be the first file's when bun runs several files in one process. */
export async function closeAll() {
  const these = open
  open = []
  for (const h of these) await h.close()
  toasts.clear() // the pop-ups live in the module, so the next window would start with this one's
}

/** Wait (up to 5 s) for some text: what a click asked the Python side for takes longer on a slow computer. */
export async function until(h: Headless, text: string | RegExp, tries = 25): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const shown = h.text()
    if (typeof text === "string" ? shown.includes(text) : text.test(shown)) return true
    await h.settle(200)
  }
  return false
}

/** The tab that's open: the one lit (white, with black words) in the header ("" while Publish is open). */
export function activeTab(h: Headless): string {
  const row = h.screen()[0] ?? ""
  for (const name of Object.values(TAB_NAMES)) {
    const at = h.find(` ${name} `)
    if (!at || at.y !== 0) continue
    if (h.app.cell(at.x + 1, 0).bg === "#ffffff") return name
  }
  void row
  return ""
}

/** The colours of the cell where some text starts. */
export function colorsAt(h: Headless, text: string): { fg: string; bg: string; bold: boolean } | null {
  const at = h.find(text)
  if (!at) return null
  const c = h.app.cell(at.x, at.y)
  return { fg: String(c.fg), bg: String(c.bg), bold: c.bold }
}

/** The id of the control with the keyboard ("" for none). */
export function focused(h: Headless): string {
  const id = h.app.focused()
  return id === "nowhere/face" ? "" : id.replace(/\/(face|field)$/, "")
}

export type { Headless }
