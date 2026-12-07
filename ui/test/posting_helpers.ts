// What the Publish tab's tests share (publish.test.ts, posting.test.ts, youtube_api.test.ts): a window on a channel of
// its own in a scratch folder (posting_preload.py or youtube_api_preload.py) or on the demo, and ways to read the tab,
// its rows and the open dialog. No browser opens and nothing is posted: each page that would open is listed in
// opened.txt in the scratch folder, and what would be copied in copied.txt.

import { Database } from "bun:sqlite"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { headless, type Headless } from "../scripts/headless.ts"
import { ROOT } from "../src/bridge.ts"
import type { PostingView } from "../src/dashboard/types.ts"
import { scrollTo, toasts } from "../src/kit/panel.ts"
import { DASH } from "../src/theme.ts"

let open: Headless[] = []
/** The scratch folder of the window opened last (its channel, opened.txt and copied.txt). */
export let tmp = ""

/** After each test: its windows closed, its pop-ups and scratch folder gone. Each test file registers it itself
 * (afterEach(cleanup)): a hook registered here would only be the first file's, when bun runs several in one process. */
export async function cleanup() {
  for (const h of open) {
    // no upload to the stand-in for Google outlives its test
    if (google.has(h)) await h.bridge.call("test_google", "release").catch(() => {})
    await h.close().catch(() => {})
  }
  open = []
  toasts.clear()
  // (where a view is scrolled to is kept by its name, for the next window of this process too)
  for (const id of ["publish-form", "tab:publish", "post-ticks", "ext-body", "api-body", "api-post-body"]) scrollTo(id, 0)
  if (tmp) rmSync(tmp, { recursive: true, force: true })
  tmp = ""
}

/** A window on a scratch channel, with what the test asks the preload for (posting_preload.py, or another). again: on
 * the folder the last window of this test had, as a ReelForge opened later. */
export async function channel(preload: string, ask: object = {}, size: [number, number] = [150, 45], env: Record<string, string> = {}, tab = "publish", again = false): Promise<Headless> {
  if (!again) tmp = mkdtempSync(join(tmpdir(), "reelforge-posting-"))
  const h = await headless("dashboard", { tab }, size[0], size[1], {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", preload),
    REELFORGE_TEST_ROOT: tmp,
    REELFORGE_TEST_POSTING: JSON.stringify(ask),
    REELFORGE_OPENED: join(tmp, "opened.txt"),
    REELFORGE_COPIED: join(tmp, "copied.txt"),
    ...env,
  })
  open.push(h)
  if (preload === "youtube_api_preload.py") google.add(h)
  await h.settle(2500)
  return h
}
const google = new WeakSet<Headless>() // the windows whose Python side has the stand-in for Google

/** The demo's Publish tab (the screenshots' sample data). No browser opens and nothing is copied: opened.txt and
 * copied.txt in tmp say what would. */
export async function demo(size: [number, number], more: Record<string, unknown> = {}, tab = "publish"): Promise<Headless> {
  tmp = mkdtempSync(join(tmpdir(), "reelforge-publish-"))
  const h = await headless("dashboard", { demo: true, only_demos: true, tab, ...more }, size[0], size[1], {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "scripts", "shots_preload.py"),
    REELFORGE_OPENED: join(tmp, "opened.txt"),
    REELFORGE_COPIED: join(tmp, "copied.txt"),
  })
  open.push(h)
  await h.settle(2500)
  return h
}

/** Close a window before its test ends (to open another). */
export async function shut(h: Headless) {
  open = open.filter((x) => x !== h)
  await h.close()
}

/** The screen's lines, with a panel's ground (the half-block pixels where nothing is written) as spaces. */
export const lines = (h: Headless) => h.screen().map((r) => r.replace(/▀/g, " "))
export const frame = (h: Headless) => lines(h).join("\n")
/** What's on screen as one line of words, whatever line each wrapped at. */
export const flat = (h: Headless) => frame(h).replace(/\s+/g, " ")
export const listed = (file: string) => (existsSync(join(tmp, file)) ? readFileSync(join(tmp, file), "utf-8").split("\n").filter(Boolean) : [])
export const posting = (h: Headless) => h.bridge.view<PostingView>("posting")!
export const state = (h: Headless, key: string) => posting(h).rows.find((r) => r.key === key)?.state
/** The pop-ups showing, oldest first. */
export const popups = () => toasts.list.map((t) => (t.title ? `${t.title}: ${t.body}` : t.body))

/** Put the pop-ups away (they sit over the rows at the right), and draw the window again without them. */
export async function clearPopups(h: Headless) {
  toasts.clear()
  h.app.frame.redraw()
  await h.settle(150)
}

/** Where some text first is on screen at or below a row, or null. */
export function findText(h: Headless, text: string, from = 0): { x: number; y: number } | null {
  const rows = lines(h)
  for (let y = from; y < rows.length; y++) {
    const x = rows[y]!.indexOf(text)
    if (x >= 0) return { x, y }
  }
  return null
}

/** Click some text (dx columns into it), at or below a row. */
export async function clickText(h: Headless, text: string, dx = 1, from = 0) {
  const at = findText(h, text, from)
  if (!at) throw new Error(`"${text}" isn't on screen${from ? ` below row ${from}` : ""}`)
  h.app.click(at.x + dx, at.y)
  await h.settle(400)
}

/** Click a cell. */
export async function clickAt(h: Headless, x: number, y: number, ms = 300) {
  h.app.click(x, y)
  await h.settle(ms)
}

/** Wait (up to 8 s) for something the Python side does after a click: each look comes after a settle. */
export async function until(h: Headless, ok: () => boolean, tries = 40) {
  for (let i = 0; i < tries && !ok(); i++) await h.settle(200)
}

/** The column the Publish form starts at: where its POST heading is. */
function formX(h: Headless): number {
  for (const r of lines(h)) {
    const m = /(^|\s)POST  /.exec(r)
    if (m) return m.index + m[1]!.length
  }
  return 0
}

/** The form's part of a screen line: from where the form starts, less the scrollbar at its right. */
const inForm = (r: string, x: number) => r.slice(x).replace(/[┃│]\s*$/, "").trimEnd()

/** The screen's lines, each from where the Publish form starts (the videos' list beside it left out). */
export const formRows = (h: Headless) => {
  const x = formX(h)
  return lines(h).map((r) => inForm(r, x))
}

/** A platform's row under POST: the line that starts with its name, and the ones under it up to the next platform's,
 * the line for YouTube's API, or Post…. */
export function row(h: Headless, name: string): string {
  const x = formX(h)
  const rows = lines(h).map((r) => inForm(r, x))
  const at = rows.findIndex((r) => new RegExp(`^${name} +[○●✓×?]`).test(r))
  if (at < 0) return ""
  const next = rows.findIndex((r, i) => i > at && (/^(\S|$)/.test(r) || r.includes("YouTube API…") || r.includes("▐ Post… ▌")))
  return rows
    .slice(at, next < 0 ? at + 4 : next)
    .map((r) => r.trim())
    .join(" ")
    .trim()
}

/** The row a platform's line is on, on screen (-1: not there). */
export function rowAt(h: Headless, name: string): number {
  const x = formX(h)
  return lines(h).findIndex((r) => new RegExp(`^${name} +[○●✓×?]`).test(inForm(r, x)))
}

/** Click a button on a platform's row (the same words can be on another platform's row). */
export async function clickOnRow(h: Headless, name: string, text: string, dx = 2) {
  const at = rowAt(h, name)
  if (at < 0) throw new Error(`${name} has no row on screen`)
  await clickText(h, text, dx, at)
}

const TITLES = ["POST THIS VIDEO", "BROWSER EXTENSION", "YOUTUBE API", "POST TO YOUTUBE THROUGH ITS API"]

/** The open dialog's rect: where the dialog's colour is round its title. */
function dialogBox(h: Headless): { x: number; y: number; right: number; bottom: number } | null {
  const rows = lines(h)
  const bg = (x: number, y: number) => String(h.app.cell(x, y).bg).toLowerCase()
  for (let y = 1; y < rows.length; y++)
    for (const title of TITLES) {
      const x = rows[y]!.indexOf(title)
      if (x < 3 || bg(x, y) !== DASH.overlay) continue
      const box = { x: x - 3, y: y - 1, right: x - 3, bottom: y - 1 }
      while (box.right + 1 < rows[y]!.length + 80 && bg(box.right + 1, y) === DASH.overlay) box.right++
      while (box.bottom + 1 < rows.length && bg(box.x, box.bottom + 1) === DASH.overlay) box.bottom++
      return box
    }
  return null
}

/** What the open dialog says, as one line of words (whatever row each wrapped at), without the tab round it. */
export function dialog(h: Headless): string {
  const box = dialogBox(h)
  if (!box) return ""
  return lines(h)
    .slice(box.y, box.bottom + 1)
    .map((r) => r.padEnd(box.right + 1).slice(box.x, box.right + 1).replace(/[┃│]/g, " "))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
}

/** The open dialog's lines, as drawn (for what is on one row beside what). */
export function dialogLines(h: Headless): string[] {
  const box = dialogBox(h)
  if (!box) return []
  return lines(h)
    .slice(box.y, box.bottom + 1)
    .map((r) => r.padEnd(box.right + 1).slice(box.x, box.right + 1))
}

/** The scratch channel's stats database, from outside its window: the way another ReelForge window or the hourly job
 * gets at it. */
export function inStats<T>(use: (db: Database) => T): T {
  const db = new Database(join(tmp, "dashboard", "data", "stats.db"))
  try {
    db.exec("PRAGMA busy_timeout = 10000") // the window may be writing at this moment: wait, as ReelForge does
    return use(db)
  } finally {
    db.close()
  }
}
export const jobsMade = () => inStats((db) => (db.query("SELECT COUNT(*) AS n FROM post_jobs").get() as { n: number }).n)

/** Hide a video the way another ReelForge window's Hide does: this window's list then picks its newest by itself. */
export function hideElsewhere(path: string) {
  inStats((db) => {
    db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('hidden_videos', ?)", [JSON.stringify([path])])
    db.run("INSERT INTO meta (key, value) VALUES ('changes', '1') ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + 1")
  })
}

export type { Headless }
