// Posting from the window, on a channel of its own in a scratch folder (ui/test/posting_preload.py: four platforms that
// read nothing, three finished videos) with its real Python side and the real ledger: where each post stands on the
// Publish tab, the question before a post, what the extension does next (played by the test, the way the local server
// would write it down), the extension's own dialog, and what the window says when something isn't there: no extension,
// no video, no platform, a window that isn't listening, a call that failed. No browser opens and nothing is posted:
// each page that would open is listed in a file, and the local server is the scratch channel's own.

import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Bridge } from "../src/bridge.ts"
import { DashboardWindow, beginFrame } from "../src/dashboard/app.ts"
import { pressClock } from "../src/dashboard/posting.ts"
import type { ExtensionView, Init } from "../src/dashboard/types.ts"
import { createTestApp } from "tui"
import { activeTab, focused, closeAll } from "./helpers.ts"
import {
  channel,
  cleanup,
  clickAt,
  clickOnRow,
  clickText,
  demo,
  dialog,
  dialogLines,
  findText,
  flat,
  formRows,
  frame,
  hideElsewhere,
  jobsMade,
  lines,
  listed,
  popups,
  posting,
  row,
  shut,
  state,
  tmp,
  until,
  type Headless,
} from "./posting_helpers.ts"

afterEach(closeAll)

setDefaultTimeout(60_000)
const SERVER = { REELFORGE_EXTENSION_PORT: "0" } // this window listens for the extension, on any free port
const NO_SERVER = { REELFORGE_EXTENSION_PORT: "off" } // ... and this one doesn't, whatever the tests were started with
const CAPTION = "What if hail doubled every 2 seconds?"
const clock = pressClock.now // the real one: a test of a double click sets its own, and gets this one back after

/** A window on the scratch channel, with what the test asks the preload for. */
const kit = (ask: object = {}, size: [number, number] = [150, 45], env: Record<string, string> = SERVER, tab = "publish") => channel("posting_preload.py", ask, size, env, tab)

afterEach(async () => {
  pressClock.now = clock
  await cleanup()
})

/** For the batch whose page ReelForge opened (its address, from opened.txt): platform -> whether the extension may
 * press Post there, as the page in the browser is told it. (The scratch channel's own local server.) */
async function pressFor(page: string): Promise<Record<string, boolean>> {
  const batch = (await (await fetch(page.replace("/post/", "/v1/page/batch/"))).json()) as { jobs: { platform: string; press: boolean }[] }
  return Object.fromEntries(batch.jobs.map((j) => [j.platform, j.press]))
}

const asking = (h: Headless) => frame(h).includes("POST THIS VIDEO")

describe("where each post stands", () => {
  test("a row for each platform says it in words, with the buttons for it, and they do what they say", async () => {
    const h = await kit({ extension: "on", jobs: { tiktok: ["uploading"], youtube: ["ready"], instagram: ["opening", "failed"], x: ["ready", "unknown"] } })
    expect(flat(h)).toContain("POST ✓ QA passed and the review says APPROVED.")
    expect(row(h, "TikTok")).toMatch(/● uploading 43% +▐ Cancel ▌/)
    expect(row(h, "YouTube")).toContain("● ready: check it in the browser, then press Post there")
    expect(row(h, "YouTube")).toMatch(/▐ It's posted ▌ ▐ Cancel ▌/)
    expect(row(h, "Instagram")).toContain("× failed at finding the upload box: Instagram changed its page, so the extension lost its way: post this one by hand")
    expect(row(h, "Instagram")).toContain("▐ Try again ▌")
    expect(row(h, "X")).toContain("? did it post? ReelForge lost track: check your profile there")
    expect(row(h, "X")).toMatch(/▐ It's posted ▌ ▐ It didn't post ▌/)
    // Your word on the one ReelForge lost track of, and a cancel: the ledger takes both, and the rows follow.
    await clickText(h, "It didn't post", 2)
    await until(h, () => state(h, "x") === "cancelled")
    expect(row(h, "X")).toContain("○ cancelled")
    await clickText(h, "▐ Cancel ▌", 3) // TikTok's, the first on screen
    await until(h, () => state(h, "tiktok") === "cancelled")
    await until(h, () => row(h, "TikTok").includes("cancelled"))
    expect(row(h, "TikTok")).toContain("○ cancelled (you cancelled it)")
    // (its video was on TikTok's page when you called it off, where you can finish by hand: that is yours to say)
    expect(row(h, "TikTok")).toMatch(/▐ Try again ▌ ▐ It's posted ▌/)
    await clickOnRow(h, "YouTube", "It's posted") // filled in, and you pressed Post there
    await until(h, () => state(h, "youtube") === "posted")
    await until(h, () => row(h, "YouTube").includes("✓ posted"))
    expect(row(h, "YouTube")).toContain("✓ posted")
    expect(frame(h)).not.toContain("Something went wrong")
  })

  test("a double click on a row's button never presses the one that comes up in its place", async () => {
    // The moment a post is called off, Try again and It's posted come up where its Cancel was. The second click of a
    // double click was a press of them: the post just cancelled was written down as posted, or started again.
    const h = await kit({ extension: "on", jobs: { tiktok: ["uploading"] } })
    let now = 10_000
    pressClock.now = () => now // the two clicks are 120 ms apart, however slowly this machine draws
    const made = jobsMade()
    const at = findText(h, "▐ Cancel ▌")!
    const x = at.x + 7 // near its right-hand end, where It's posted ends too
    h.app.click(x, at.y)
    // The row with the buttons a post that was called off has, as the Python side sends it a moment later: sent from
    // here, so the second click finds them there at once, however fast this machine answers.
    h.bridge.emit("posting", { ...posting(h), rows: posting(h).rows.map((r) => (r.key === "tiktok" ? { ...r, actions: ["retry", "mark_posted"] } : r)) })
    await h.settle(60)
    expect(row(h, "TikTok")).toMatch(/▐ Try again ▌ ▐ It's posted ▌/)
    expect(findText(h, "▐ It's posted ▌")!.x).toBeLessThanOrEqual(x) // it is under the pointer now
    now += 120
    await clickAt(h, x + 1, at.y) // the second click of the double click (the hand moved a cell), on what is there now
    await until(h, () => state(h, "tiktok") === "cancelled")
    await h.settle(700)
    expect([state(h, "tiktok"), jobsMade(), listed("opened.txt")]).toEqual(["cancelled", made, []])
    // ... and a moment later the buttons do what they say
    now += 1000
    await clickOnRow(h, "TikTok", "It's posted")
    await until(h, () => state(h, "tiktok") === "posted")
    expect(state(h, "tiktok")).toBe("posted")
  })

  test("... nor the button of the row under it, which moves up when the row above gets shorter", async () => {
    // A row whose words get shorter takes one line where it took two, and the rows under it move up. The second click
    // of a double click on Instagram's Try again was then a press of X's It's posted: a post that never went up,
    // written down as posted.
    const h = await kit({ extension: "on", jobs: { instagram: ["opening", "failed"], x: ["ready", "unknown"] } })
    let now = 10_000
    pressClock.now = () => now
    const was = posting(h) // the rows before the press: Instagram's with Try again, X's under it
    const before = state(h, "x")
    expect(row(h, "X")).toMatch(/▐ It's posted ▌ ▐ It didn't post ▌/)
    const again = findText(h, "▐ Try again ▌")! // Instagram's
    const spot: [number, number] = [again.x + 2, again.y]
    await clickAt(h, ...spot)
    await until(h, () => state(h, "instagram") !== "failed") // (what the Python side makes of it has come and gone)
    await h.settle(300)
    // X's row where Instagram's was a moment ago, as when the rows above it took fewer lines. Sent from here, with
    // the words Instagram's row had, so that it is drawn on the very same lines: X's first button is under the pointer.
    const xRow = was.rows.find((r) => r.key === "x")!
    const moved = was.rows.filter((r) => r.key !== "x").map((r) => (r.key === "instagram" ? { ...xRow, line: r.line } : r))
    h.bridge.emit("posting", { ...was, rows: moved })
    await h.settle(60)
    const under = findText(h, "▐ It's posted ▌")!
    expect(under.y).toBe(spot[1])
    expect(under.x).toBeLessThanOrEqual(spot[0])
    expect(under.x + 15).toBeGreaterThan(spot[0])
    now += 120
    await clickAt(h, ...spot) // the second click of the double click, on the same spot
    await h.settle(700)
    expect(state(h, "x")).toBe(before)
    now += 1000 // ... and a press in its own right does what it says
    await clickAt(h, ...spot)
    await until(h, () => state(h, "x") === "posted")
    expect(state(h, "x")).toBe("posted")
  })

  test("... nor the next row's, when the second click slips a row down", async () => {
    // The pointer at a row's lower edge, and a hand that moves a little between the two clicks: the second one is on
    // the next platform's row, whose button sits right under the first. It cancelled that platform's post as well.
    const h = await kit({ extension: "on", jobs: { tiktok: ["uploading"], youtube: ["uploading"] } })
    let now = 10_000
    pressClock.now = () => now
    const at = findText(h, "▐ Cancel ▌")! // TikTok's, with YouTube's right under it
    expect(findText(h, "▐ Cancel ▌", at.y + 1)).toEqual({ x: at.x, y: at.y + 1 })
    await clickAt(h, at.x + 4, at.y)
    await until(h, () => state(h, "tiktok") === "cancelled") // its row has changed
    now += 120
    await clickAt(h, at.x + 4, at.y + 1) // the second click of the double click, a row down
    await h.settle(1500)
    expect([state(h, "tiktok"), state(h, "youtube")]).toEqual(["cancelled", "uploading"])
    now += 200 // a third of a second after the first press: you moved on to YouTube's row, and mean it
    await clickAt(h, at.x + 4, at.y + 1)
    await until(h, () => state(h, "youtube") === "cancelled")
    expect(state(h, "youtube")).toBe("cancelled")
  })

  test("... and a press somewhere else straight after one still does what it says", async () => {
    // The guard goes by the spot. Cancel on one row and then on another, 300 ms on, are two presses you meant: kept
    // from the second, that platform's post went on.
    const h = await kit({ extension: "on", jobs: { tiktok: ["uploading"], instagram: ["uploading"] } })
    let now = 10_000
    pressClock.now = () => now
    await clickOnRow(h, "TikTok", "Cancel")
    await until(h, () => state(h, "tiktok") === "cancelled") // its row has changed
    now += 300
    await clickOnRow(h, "Instagram", "Cancel")
    await until(h, () => state(h, "instagram") === "cancelled")
    expect([state(h, "tiktok"), state(h, "instagram")]).toEqual(["cancelled", "cancelled"])
  })

  test("a post a stats read found has its numbers and its link; one nobody picked up can be tried again", async () => {
    const h = await kit({ extension: "on", jobs: { tiktok: ["queued"], youtube: ["expired"] }, spotted: { instagram: 2100 } })
    expect(row(h, "TikTok")).toMatch(/● waiting for the extension to pick it up +▐ Cancel ▌/)
    expect(row(h, "YouTube")).toContain("○ the extension didn't pick it up")
    expect(row(h, "YouTube")).toContain("▐ Try again ▌")
    expect(row(h, "Instagram")).toMatch(/✓ posted +2\.10K views, 24h ago/)
    expect(row(h, "Instagram")).toMatch(/▐ Open ▌ ▐ Post again… ▌/)
    expect(row(h, "X")).toBe("X          ○ not posted")
    expect(frame(h)).toContain("Instagram ✓") // its by-hand button: it's up there
    await clickText(h, "▐ Open ▌", 3)
    await until(h, () => listed("opened.txt").length > 0)
    expect(listed("opened.txt")).toEqual(["https://example.invalid/instagram/1"])
  })

  test("a row whose words wrap keeps every letter, whatever length its lines come to", async () => {
    // A line that came to exactly the form's width lost its last letter at its edge ("ReelForg sent no answer").
    const h = await kit({ extension: "on" })
    const view = posting(h)
    for (let n = 70; n <= 90; n += 2) {
      const said = `✓ posted ${"x".repeat(n - 19)} ReelForge sent no answer to that, because you haven't given one, so this is your channel's own setting.`
      h.bridge.emit("posting", { ...view, rows: view.rows.map((r) => (r.key === "youtube" ? { ...r, state: "posted", line: [[said, ""]], actions: ["open_post", "post_again"] } : r)) })
      await h.settle(120)
      expect(row(h, "YouTube")).toContain(said)
    }
    // The review's own line beside POST wraps the same way.
    const head = () => {
      const rows = formRows(h)
      const at = rows.findIndex((r) => r.startsWith("POST  "))
      return rows
        .slice(at, rows.findIndex((r) => /^TikTok +[○●✓×?]/.test(r)))
        .map((r) => r.trim())
        .join(" ")
        .replace(/\s+/g, " ")
    }
    for (let n = 70; n <= 90; n += 2) {
      const said = `! ${"x".repeat(n - 12)} ReelForge has to see a review that says APPROVED for this cut before it posts it.`
      h.bridge.emit("posting", { ...view, review: { state: "unreviewed", line: [[said, ""]] } })
      await h.settle(120)
      expect(head()).toBe(`POST ${said}`)
    }
  })

  test("everything that starts a post shows in a window 120 columns by 30 rows", async () => {
    const h = await kit({}, [120, 30])
    const f = frame(h)
    for (const text of ["POST  ✓ QA passed", "TikTok     ○ not posted", "X          ○ not posted", "▐ Post… ▌", "○ Browser extension not connected", "BY HAND", "▐ Open all 4 → ▌", "Show file", "TikTok →", "YouTube →", "Instagram →", "X →", "Copy TikTok text", "Copy YouTube hashtags", "Copy Instagram text"])
      expect(f).toContain(text)
  })

  test("in a window 100 columns by 30 rows a connected extension's line keeps to its first words, and BY HAND stays in view", async () => {
    // Between 96 and about 106 columns the words don't fit beside Post… and Browsers… in one row. Wrapped whole, with
    // the browser's name and when it was last seen, they took six rows there and left only BY HAND's heading in view.
    for (const how of ["on", "waiting"]) {
      const h = await kit({ extension: how }, [100, 30])
      const rows = formRows(h)
      const post = rows.findIndex((r) => r.includes("▐ Post… ▌"))
      expect(rows[post]).toMatch(/▐ Post… ▌ +● Browser extension +Browsers…/)
      // (one that has gone quiet says so in its words, not only by being amber)
      expect(rows[post + 1]).toMatch(how === "on" ? /^ +connected$/ : /^ +asleep$/)
      expect(rows.findIndex((r) => r.includes("BY HAND"))).toBe(post + 3) // the words' two rows, and the space under them
      for (const text of ["Chrome on this PC", "v0.1.0", "seen ", "wakes up"]) expect(frame(h)).not.toContain(text) // in its dialog
      for (const text of ["▐ Open all 4 → ▌", "Show file", "TikTok →", "YouTube →", "Instagram →", "Copy TikTok text", "Copy YouTube hashtags", "Copy Instagram text"])
        expect(frame(h)).toContain(text)
      await shut(h)
    }
  })
})

describe("Post…", () => {
  test("asks first with each platform's exact text and account, then hands the ticked ones to the page in your browser", async () => {
    const h = await kit({ extension: "on" })
    await clickText(h, "Post…", 2)
    await until(h, () => asking(h))
    const said = dialog(h)
    for (const text of [
      "ep03_hail.mp4",
      "✓ QA passed and the review says APPROVED.",
      "ReelForge opens each upload page in your browser, attaches the video and fills in the text. You check it and press Post.",
      "Tested against copies of the upload pages, not yet on the live sites",
      `✓ TikTok @me Caption ${CAPTION} #fyp #whatif #weather`,
      `✓ YouTube @me Title ${CAPTION} #shorts Description #fyp #whatif #weather`,
      `✓ Instagram @me Caption ${CAPTION} #fyp #whatif #weather`,
      `✓ X @me Post ${CAPTION}`,
      "▐ Start 4 posts ▌",
    ])
      expect(said).toContain(text)
    expect(frame(h)).not.toContain("Stop before the Post button") // nothing to switch: you press Post
    await clickText(h, "✓  X", 1) // not on X this time
    expect(frame(h)).toContain("○  X")
    expect(frame(h)).toContain("▐ Start 3 posts ▌")
    await clickText(h, "Start 3 posts", 2)
    await until(h, () => listed("opened.txt").length > 0 && !asking(h))
    // The page ReelForge opened is its own, on this computer, for this batch: the extension takes the posts there.
    const [url] = listed("opened.txt")
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/post\/pb_[0-9a-f]{16}\?k=/)
    const page = await fetch(url!)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('data-rf-page="post"')
    // What that page is told about the three posts: Post is pressed for none of them. It stops before, as asked.
    expect(await pressFor(url!)).toEqual({ tiktok: false, youtube: false, instagram: false })
    await until(h, () => state(h, "instagram") === "queued")
    await h.settle(300)
    for (const name of ["TikTok", "YouTube", "Instagram"]) expect(row(h, name)).toContain("● waiting for the extension to pick it up")
    expect(row(h, "X")).toBe("X          ○ not posted")
    // The extension at work (played by the test, in the scratch channel's ledger): nothing is pressed here, and the
    // row follows within a second or two.
    await h.bridge.call("test_extension", "tiktok", ["uploading"])
    await until(h, () => state(h, "tiktok") === "uploading" && row(h, "TikTok").includes("uploading"))
    expect(row(h, "TikTok")).toContain("● uploading 43%")
    await h.bridge.call("test_extension", "tiktok", ["filling", "ready"])
    await until(h, () => state(h, "tiktok") === "ready" && row(h, "TikTok").includes("ready"))
    expect(row(h, "TikTok")).toContain("● ready: check it in the browser, then press Post there")
    await h.bridge.call("test_extension", "tiktok", ["posted"])
    await until(h, () => state(h, "tiktok") === "posted" && row(h, "TikTok").includes("posted"))
    expect(row(h, "TikTok")).toContain("✓ posted")
    expect(frame(h)).not.toContain("Something went wrong")
  })

  test("says what stops a platform, and posts a video that is already up there only when you tick it", async () => {
    const h = await kit({ extension: "on", jobs: { youtube: ["uploading"] }, spotted: { instagram: 2100 } })
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(dialog(h)).toContain("– YouTube @me A post of this video is already under way there. Cancel it first.")
    expect(dialog(h)).toContain("○ Instagram @me Already posted: ReelForge found this video's post there. Tick it to post there again.")
    expect(frame(h)).toContain("▐ Start 2 posts ▌") // TikTok and X
    await clickText(h, "–  YouTube", 1) // no box to tick
    expect(frame(h)).toContain("▐ Start 2 posts ▌")
    await clickText(h, "○  Instagram", 1)
    expect(frame(h)).toContain("✓  Instagram")
    await clickText(h, "Start 3 posts", 2)
    await until(h, () => state(h, "instagram") === "queued")
    expect(state(h, "youtube")).toBe("uploading") // as it was
    expect([state(h, "tiktok"), state(h, "x")]).toEqual(["queued", "queued"])
  })

  test("Post again on a platform's row asks about that platform alone", async () => {
    const h = await kit({ extension: "on", spotted: { instagram: 2100 } })
    await clickText(h, "Post again…", 2)
    await until(h, () => asking(h))
    expect(frame(h)).toContain("✓  Instagram")
    expect(frame(h)).toContain("○  TikTok") // free, and not asked for
    expect(frame(h)).toContain("▐ Start 1 post ▌")
    await h.press("escape", 300)
    expect(asking(h)).toBe(false)
    expect(state(h, "instagram")).toBe("spotted") // nothing was started
  })

  test("a Post again that is called off leaves the post standing: its row says posted, and Post… still asks before posting there", async () => {
    const h = await kit({ extension: "on", jobs: { x: ["ready"] } })
    await clickText(h, "It's posted", 2)
    await until(h, () => state(h, "x") === "posted" && row(h, "X").includes("Post again…"))
    expect(row(h, "X")).toContain("✓ posted")
    await clickText(h, "Post again…", 2)
    await until(h, () => asking(h))
    await clickText(h, "Start 1 post", 2)
    await until(h, () => state(h, "x") === "queued" && !asking(h))
    await until(h, () => row(h, "X").includes("Cancel"))
    await clickOnRow(h, "X", "▐ Cancel ▌", 3) // the new try
    await until(h, () => state(h, "x") !== "queued")
    await until(h, () => row(h, "X").includes("Post again…"))
    // The post that was up is still up, as far as ReelForge knows: the row says so again, not "cancelled".
    expect(state(h, "x")).toBe("posted")
    expect(row(h, "X")).toContain("✓ posted")
    expect(row(h, "X")).toContain("▐ Post again… ▌")
    expect(row(h, "X")).not.toContain("Try again")
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(dialog(h)).toContain("○ X @me Already posted with ReelForge's help. Tick it to post there again.")
    expect(frame(h)).toContain("▐ Start 3 posts ▌") // the other three: X only when you tick it
  })

  test("a Post again that fails leaves a post a stats read found standing: its row says posted, not failed", async () => {
    const h = await kit({ extension: "on", spotted: { instagram: 2100 } })
    await clickText(h, "Post again…", 2)
    await until(h, () => asking(h))
    await clickText(h, "Start 1 post", 2)
    await until(h, () => state(h, "instagram") === "queued")
    await h.bridge.call("test_extension", "instagram", ["opening", "failed"])
    await until(h, () => state(h, "instagram") === "spotted" && row(h, "Instagram").includes("Post again…"))
    // The video is up there, whatever became of the second try: the row goes by the post, with its own buttons.
    expect(state(h, "instagram")).toBe("spotted")
    expect(row(h, "Instagram")).toMatch(/✓ posted +2\.10K views, 24h ago/)
    expect(row(h, "Instagram")).toMatch(/▐ Open ▌ ▐ Post again… ▌/)
    expect(row(h, "Instagram")).not.toContain("failed")
    expect(row(h, "Instagram")).not.toContain("Try again")
    expect(frame(h)).toContain("Instagram ✓") // its by-hand button says so too
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(dialog(h)).toContain("○ Instagram @me Already posted: ReelForge found this video's post there. Tick it to post there again.")
  })

  test("the question opens with the keyboard on Cancel, and Enter twice on Start is one yes", async () => {
    const h = await kit({ extension: "on" })
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(focused(h)).toBe("post-cancel")
    await h.press("enter", 500) // an Enter still held from pressing Post…: it starts nothing
    expect(asking(h)).toBe(false)
    expect(jobsMade()).toBe(0)
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    await h.press("tab")
    expect(focused(h)).toBe("post-start")
    h.app.press("enter")
    h.app.press("enter") // again, before the window has drawn "Opening your browser…"
    await until(h, () => state(h, "x") === "queued" && !asking(h))
    await h.settle(800)
    expect(posting(h).rows.map((r) => r.state)).toEqual(["queued", "queued", "queued", "queued"])
    expect(jobsMade()).toBe(4)
    expect(listed("opened.txt").length).toBe(1) // one batch, one page
    expect(popups()).toEqual([]) // and no "not started: a post is already under way" about the posts it just started
    // The keyboard is on the first post's own button now. It was on nothing: the next Tab started again at the Caption
    // box, ten stops from the rows' new Cancel.
    await until(h, () => focused(h) === "post-tiktok-cancel")
    expect(focused(h)).toBe("post-tiktok-cancel")
    expect(row(h, "TikTok")).toContain("▐ Cancel ▌")
    await h.press("enter") // ... and it is TikTok's
    await until(h, () => state(h, "tiktok") === "cancelled")
    expect(posting(h).rows.map((r) => r.state)).toEqual(["cancelled", "queued", "queued", "queued"])
  })

  test("a double click on Start is one yes, and its second click lands on the question", async () => {
    // The answer to Start comes as soon as the posts are handed over, faster than a double click; closed straight
    // away, the question let the second click through to whatever is under Start on the Publish tab.
    const h = await kit({ extension: "on" }, [120, 30])
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    const at = h.find("Start 4 posts")!
    const answer = h.bridge.ask.bind(h.bridge)
    let answered: Promise<unknown> = Promise.resolve()
    h.bridge.ask = ((method: string, ...args: unknown[]) => (answered = answer(method, ...args))) as typeof h.bridge.ask
    h.app.click(at.x + 2, at.y)
    await answered
    await h.settle(60)
    expect(asking(h)).toBe(true) // still there for the second click
    h.app.click(at.x + 2, at.y)
    await until(h, () => state(h, "x") === "queued" && !asking(h))
    await h.settle(800)
    expect(posting(h).rows.map((r) => r.state)).toEqual(["queued", "queued", "queued", "queued"]) // none cancelled
    expect(jobsMade()).toBe(4)
    expect(listed("opened.txt").length).toBe(1) // one page, and Open all 4 → wasn't pressed
  })

  test("a yes is to the file the question was about: one written over under its name since starts nothing", async () => {
    const h = await kit({ extension: "on" })
    await clickText(h, "clip.mp4", 2)
    await until(h, () => posting(h).video?.name === "clip.mp4")
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    // A new render lands on the file while the question is open (the same name, other bytes).
    writeFileSync(posting(h).video!.path, "another render of the clip")
    await h.press("tab")
    expect(focused(h)).toBe("post-start")
    await h.press("enter")
    await until(h, () => popups().length > 0)
    expect(popups()).toEqual(["Nothing was started: clip.mp4 changed after the question was shown: it is another file now, so nothing was started. Check the video, then press Post… again."])
    expect(jobsMade()).toBe(0)
    expect(listed("opened.txt")).toEqual([]) // no page for the extension
  })

  test("the question is about one video: when another is the picked one by now it closes, and its yes starts nothing", async () => {
    const h = await kit({ extension: "on" })
    await clickText(h, "clip.mp4", 2)
    await until(h, () => posting(h).video?.name === "clip.mp4")
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(dialog(h)).toContain("clip.mp4")
    expect(dialog(h)).toContain("Caption Clip #fyp #whatif #weather")
    const asked = posting(h).video!.path
    hideElsewhere(asked) // another ReelForge window hides clip.mp4: this one picks its newest video, under the question
    await until(h, () => posting(h).video?.name === "ep03_hail.mp4" && !asking(h))
    expect(posting(h).video?.name).toBe("ep03_hail.mp4")
    expect(asking(h)).toBe(false) // nothing left to say yes to
    expect(popups()).toContain("Nothing was started: clip.mp4 isn't the picked video any more, so the question about it closed.")
    // A yes that was on its way as the pick changed: the Python side (the scratch channel's) starts nothing for it either.
    expect(await h.bridge.call("post_with_extension", ["tiktok", "x"], "Clip", "#fyp #whatif #weather", true, [], asked)).toBeNull()
    await h.settle(600)
    expect(popups().at(-1)).toContain("The question was about clip.mp4, and ep03_hail.mp4 is the picked video now.")
    expect(jobsMade()).toBe(0)
    expect(posting(h).rows.every((r) => r.state === "none")).toBe(true)
    expect(listed("opened.txt")).toEqual([]) // no page for the extension either
  })

  test("a video that isn't reviewed can't go with the extension and says why, and by hand is not held back", async () => {
    const h = await kit({ extension: "on" })
    await clickText(h, "ep02_duck.mp4", 2)
    await until(h, () => posting(h).video?.name === "ep02_duck.mp4" && posting(h).review.state === "unreviewed")
    await h.settle(200)
    expect(flat(h)).toContain("POST ! QA passed, but there is no review yet (build/qa/review.md has to say APPROVED).")
    await clickText(h, "▐ Post… ▌", 3) // greyed out
    await h.settle(600)
    expect(asking(h)).toBe(false)
    expect(frame(h)).not.toContain("BROWSER EXTENSION")
    await clickText(h, "TikTok →", 2)
    await until(h, () => listed("opened.txt").some((l) => l.includes("tiktok.com")))
    expect(listed("opened.txt")).toEqual(["reveal ep02_duck.mp4", "https://www.tiktok.com/tiktokstudio/upload"])
    expect(listed("copied.txt")[0]).toBe("What if a duck doubled every 2 seconds? #fyp #whatif #weather")
    // Its row says so until a stats read spots the post: all ReelForge knows of a post made by hand.
    await until(h, () => row(h, "TikTok").includes("upload page opened"))
    expect(row(h, "TikTok")).toMatch(/○ not posted +upload page opened 0m ago, not spotted yet/)
  })

  test("where the extension may press Post, the question has a switch for it, and it stops before Post unless you flip it", async () => {
    // Press Post for me is on offer for a platform only once a post made with the extension is up there: TikTok, here.
    const h = await kit({ extension: "on", jobs: { tiktok: ["ready", "posted"] } })
    await clickText(h, "clip.mp4", 2) // another video
    await until(h, () => posting(h).video?.name === "clip.mp4")
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(dialog(h)).toContain("Not checked by ReelForge: this video didn't come from the pipeline.")
    expect(dialog(h)).toContain("Stop before the Post button")
    expect(dialog(h)).toContain("You check it and press Post.") // as it starts: you press it
    expect(dialog(h)).not.toContain("Yes, press Post for me")
    const { x, y } = findText(h, "Stop before the Post button")!
    await clickAt(h, x + 31, y) // its switch
    // The switch alone presses nothing: the extension's own setting and your click for this post in the browser too.
    expect(dialog(h)).toContain("The extension presses Post only where Press Post for me is on in its settings, and after you click Yes, press Post for me on ReelForge's own page, which opens first. Never on X. Otherwise you press Post.")
    await clickText(h, "✓  YouTube", 1) // TikTok and X will do
    await clickText(h, "✓  Instagram", 1)
    expect(dialog(h)).toContain("Stop before the Post button") // still: TikTok is ticked
    await clickText(h, "Start 2 posts", 2)
    await until(h, () => listed("opened.txt").length > 0 && !asking(h))
    // What the page in the browser is told about the two posts: the press is allowed on TikTok, and never on X.
    expect(await pressFor(listed("opened.txt")[0]!)).toEqual({ tiktok: true, x: false })
  })

  test("in a window 80 columns by 24 rows the question keeps its platforms in view with that switch flipped", async () => {
    // What the extension wants before it presses took six rows of that window, which left none for the platforms: two
    // of them were drawn over each other in the row that was there. The platforms scroll, and the rest stays.
    const h = await kit({ extension: "on", jobs: { tiktok: ["ready", "posted"] } }, [80, 24])
    const clip = h.bridge.view<{ items: { id: string }[] }>("files")!.items.find((i) => i.id.endsWith("clip.mp4"))! // (below the two videos the list has room for)
    await h.bridge.call("pick_file", clip.id)
    await until(h, () => posting(h).video?.name === "clip.mp4")
    await h.press("pagedown", 400) // to POST
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    const { x, y } = findText(h, "Stop before the Post button")!
    await clickAt(h, x + 31, y) // its switch
    for (const text of ["Never on X. Otherwise you press Post.", "✓  TikTok     @me", "Caption      Clip #fyp #whatif #weather", "Stop before the Post button", "▐ Cancel ▌", "▐ Start 4 posts ▌"])
      expect(frame(h)).toContain(text)
    // the keyboard moves down the platforms, and the one it is on comes into view
    expect(focused(h)).toBe("post-stop") // (the switch, which was clicked)
    await h.press("shift+tab")
    expect(focused(h)).toBe("post-platforms")
    for (let i = 0; i < 3; i++) await h.press("down")
    expect(frame(h)).toContain("✓  X")
    await h.press("space")
    expect(frame(h)).toContain("○  X")
    expect(frame(h)).toContain("▐ Start 3 posts ▌")
  })

  test("with that switch left alone, Post is pressed for you nowhere, also where Press Post for me is unlocked", async () => {
    const h = await kit({ extension: "on", jobs: { tiktok: ["ready", "posted"] } })
    await clickText(h, "clip.mp4", 2)
    await until(h, () => posting(h).video?.name === "clip.mp4")
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(dialog(h)).toContain("Stop before the Post button") // on offer: TikTok is unlocked
    expect(dialog(h)).toContain("You check it and press Post.")
    await clickText(h, "Start 4 posts", 2)
    await until(h, () => listed("opened.txt").length > 0 && !asking(h))
    expect(await pressFor(listed("opened.txt")[0]!)).toEqual({ tiktok: false, youtube: false, instagram: false, x: false })
  })

  test("the demo shows the question and starts nothing", async () => {
    const h = await demo([150, 45])
    await until(h, () => Boolean(findText(h, "▐ Post… ▌")))
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => asking(h))
    expect(dialog(h)).toContain("This is the demo: nothing is posted from it.")
    expect(frame(h)).toContain("–  TikTok")
    expect(frame(h)).toContain("▐ Close ▌")
    await clickText(h, "▐ Start ▌", 3) // greyed out
    expect(asking(h)).toBe(true)
    expect(posting(h).rows.every((r) => r.state === "none")).toBe(true)
  })
})

describe("RECENT UPLOADS", () => {
  test("says where each post stands at every width: the file's name gives way, not the Post column", async () => {
    // The room went to the Video column, and Post, the one that says where a post stands, was cut at every width:
    // in a window 100 columns wide it was one letter.
    const h = await kit({ extension: "on", jobs: { tiktok: ["ready", "posted"], x: ["ready"] } }, [150, 45])
    for (const [w, rows] of [
      [150, 45],
      [120, 30],
      [100, 30],
      [80, 24],
    ] as const) {
      h.app.resize(w, rows)
      await h.settle(500)
      for (let i = 0; i < 14 && !/ep03_hail\.mp4 +●/.test(frame(h)); i++) await h.press("pagedown", 250) // to the table
      const shown = lines(h)
      expect([w, shown.find((r) => /ep03_hail\.mp4 +●/.test(r)) ?? ""]).toEqual([w, expect.stringMatching(/ep03_hail\.mp4 +● +ready: ch/)])
      expect([w, shown.find((r) => /ep03_hail\.mp4 +✓/.test(r)) ?? ""]).toEqual([w, expect.stringMatching(/ep03_hail\.mp4 +✓ +(posted wi|live · )/)])
    }
  })
})

describe("without the extension", () => {
  test("Post… explains the one-time set-up and offers by hand right there; connecting a browser shows at once", async () => {
    const h = await kit()
    expect(frame(h)).toContain("○ Browser extension not connected")
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => frame(h).includes("BROWSER EXTENSION"))
    const said = dialog(h)
    for (const text of [
      "○ Browser extension not connected",
      "You check it and press Post.",
      "not yet on the live sites",
      "SET IT UP, ONCE",
      "1. Open your browser's extensions page: type chrome://extensions in the address bar.",
      "3. Press Load unpacked and pick the extension folder inside your ReelForge folder.",
      "4. Press Connect a browser.",
      "Or post by hand now:",
    ])
      expect(said).toContain(text)
    expect(focused(h)).toBe("ext-pair")
    // By hand, from here: the platform's own flow, as its button on the tab does it.
    await clickText(h, "TikTok →", 2, findText(h, "Or post by hand now:")!.y)
    await until(h, () => listed("opened.txt").some((l) => l.includes("tiktok.com")))
    expect(listed("opened.txt")).toEqual(["reveal ep03_hail.mp4", "https://www.tiktok.com/tiktokstudio/upload"])
    expect(listed("copied.txt")[0]).toBe(`${CAPTION} #fyp #whatif #weather`)
    // Connect a browser opens ReelForge's own page for it (the scratch channel's server), and the dialog waits for the
    // extension there.
    await clickText(h, "▐ Connect a browser ▌", 3)
    await until(h, () => listed("opened.txt").some((l) => l.includes("/pair?k=")))
    expect(listed("opened.txt").at(-1)).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/pair\?k=/)
    await until(h, () => dialog(h).includes("Waiting for your browser"))
    expect(dialog(h)).toContain("● Waiting for your browser: the page that opened connects it by itself. No extension in that browser yet? The page says how to add it.")
    expect(popups().filter((p) => p.includes("Connecting your browser"))).toEqual([]) // the dialog says it: no pop-up over its buttons
    // The extension connects (what the pair page does, written into the scratch channel the way its server writes it).
    const store = join(tmp, "dashboard", "data", "extension.json")
    const now = new Date().toISOString().replace(/\.\d+Z$/, "+00:00")
    writeFileSync(store, JSON.stringify({ ...JSON.parse(readFileSync(store, "utf-8")), paired: [{ install: "install-edge", name: "Edge on this PC", version: "0.1.0", token_sha256: "cd".repeat(32), paired_at: now, last_seen: now }] }))
    await until(h, () => frame(h).includes("CONNECTED BROWSERS"))
    expect(dialog(h)).toContain("● Browser extension connected Edge on this PC · v0.1.0")
    expect(dialog(h)).not.toContain("Waiting for your browser")
    expect(frame(h)).not.toContain("Or post by hand now:")
    await clickText(h, "▐ Post… ▌", 3, findText(h, "Connect another browser")!.y) // straight on to the question
    await until(h, () => asking(h))
    // TikTok's upload page was opened by hand a moment ago, further up. A post made there shows nowhere here until a
    // stats read finds it, so TikTok starts unticked: it goes only when you say again.
    expect(dialog(h)).toContain("Its upload page was opened by hand in the last six hours. A post made there may be up before a stats read has seen it. Tick it to post there again.")
    expect(frame(h)).toContain("▐ Start 3 posts ▌")
  })

  test("Show the extension folder says what it did in the dialog, where no pop-up covers Connect a browser", async () => {
    // Step 3 of the set-up, and Connect a browser is step 4. The fifteen-second pop-up sat on both, and on Close.
    const h = await kit({}, [120, 30])
    await clickText(h, "▐ Set it up ▌", 3)
    await until(h, () => frame(h).includes("BROWSER EXTENSION"))
    await clickText(h, "▐ Show the extension folder ▌", 3)
    await until(h, () => dialog(h).includes("The extension's folder:"))
    expect(dialog(h)).toMatch(/The extension's folder: (It is showing in .* and its path is copied\. On your browser's extensions page, switch on Developer mode, press Load unpacked and pick it\.|This ReelForge has no extension folder yet)/)
    expect(popups()).toEqual([])
    for (const [w, rows] of [
      [120, 30],
      [100, 30],
      [80, 24],
    ] as const) {
      h.app.resize(w, rows)
      await h.settle(400)
      for (const button of ["▐ Connect a browser ▌", "▐ Show the extension folder ▌", "▐ Close ▌"]) expect([w, frame(h)]).toEqual([w, expect.stringContaining(button)])
    }
    // Connect a browser is one click away: the first click is the button's, not a pop-up's.
    await clickText(h, "▐ Connect a browser ▌", 3)
    await until(h, () => listed("opened.txt").some((l) => l.includes("/pair?k=")))
    await until(h, () => dialog(h).includes("● Waiting for your browser"))
    expect(dialog(h)).toContain("● Waiting for your browser")
    expect(dialog(h)).not.toContain("The extension's folder:")
  })

  test("one line says the extension exists, and Hide puts it away for good", async () => {
    const h = await kit({}, [120, 30])
    // What it does comes with how far that has been tested, in this window too, which only has room for the middle
    // of the line: nothing else on the tab says it.
    expect(frame(h)).toMatch(/Fills in upload pages \(tested on copies\)\. +▐ Set it up ▌ +Hide/)
    await clickText(h, " Hide ", 2)
    await until(h, () => h.bridge.view<ExtensionView>("extension")!.hint_dismissed)
    await h.settle(200)
    expect(frame(h)).not.toContain("Fills in upload pages")
    expect(frame(h)).not.toContain("Set it up")
    expect(frame(h)).toContain("○ Browser extension not connected") // still said, in one line
    expect(frame(h)).toContain("▐ Post… ▌")
  })

  test("a channel with no platform connected says where to connect one, and one with no video says so", async () => {
    let h = await kit({ platforms: [] })
    expect(flat(h).split("Connect an account on the Accounts tab first.").length).toBe(2) // said once
    expect(frame(h)).toContain("Show file")
    expect(frame(h)).not.toContain("Open all")
    await clickText(h, "Open Accounts", 2)
    expect(activeTab(h)).toBe("Accounts")
    await shut(h)
    h = await kit({ videos: false })
    expect(frame(h)).toContain("POST  No videos yet.")
    await clickText(h, "▐ Post… ▌", 3) // greyed out
    expect(asking(h)).toBe(false)
    expect(frame(h)).not.toContain("BROWSER EXTENSION")
  })
})

describe("the extension's dialog", () => {
  test("lists each connected browser with what it's signed in to, and disconnects one only after asking", async () => {
    const h = await kit({ extension: "on" })
    expect(frame(h)).toContain("● Browser extension connected") // folded to one line beside Post…
    await clickText(h, "Browsers…", 2)
    await until(h, () => frame(h).includes("CONNECTED BROWSERS"))
    expect(focused(h)).toBe("ext-close")
    const said = dialog(h)
    expect(said).toContain("● Browser extension connected Chrome on this PC · v0.1.0")
    expect(said).toContain("● Chrome on this PC v0.1.0 · seen")
    expect(said).toContain("signed in there: TikTok @me · YouTube yes · Instagram no")
    expect(said).toContain("It is apart from the accounts connected on the Accounts tab")
    expect(frame(h)).not.toContain("SET IT UP, ONCE")
    const store = () => JSON.parse(readFileSync(join(tmp, "dashboard", "data", "extension.json"), "utf-8")).paired.length
    await clickText(h, "▐ Disconnect ▌", 3)
    expect(dialog(h)).toContain("Disconnect Chrome on this PC?")
    expect(focused(h)).toBe("ext-keep-0")
    expect(store()).toBe(1) // asked, not done
    await clickText(h, "Keep it", 2)
    expect(dialog(h)).not.toContain("Disconnect Chrome on this PC?")
    // A double click on Disconnect, on any column of it, asks and then lands on Keep it, which comes up in its place.
    // The red Disconnect came up there, and the browser was disconnected before the question could be read.
    const at = findText(h, "▐ Disconnect ▌")!
    for (const dx of [0, 6, 13]) {
      await clickAt(h, at.x + dx, at.y, 150)
      expect(dialog(h)).toContain("Disconnect Chrome on this PC?")
      await clickAt(h, at.x + dx, at.y, 400)
      expect([dx, store(), dialog(h).includes("Disconnect Chrome on this PC?")]).toEqual([dx, 1, false])
    }
    await clickText(h, "▐ Disconnect ▌", 3)
    expect(frame(h)).toMatch(/▐ Disconnect ▌ ▐  Keep it   ▌/) // as wide as the button it takes the place of
    await clickText(h, "▐ Disconnect ▌", 3) // the red one, beside Keep it
    await until(h, () => store() === 0)
    expect(store()).toBe(0)
    await until(h, () => frame(h).includes("SET IT UP, ONCE"))
    expect(frame(h)).toContain("○ Browser extension not connected")
    await until(h, () => flat(h).includes("Chrome on this PC is disconnected."))
    expect(flat(h)).toContain("Chrome on this PC is disconnected.")
  })

  test("a browser that connects again is seen too: the dialog stops waiting for it", async () => {
    const h = await kit({ extension: "on" })
    await clickText(h, "Browsers…", 2)
    await until(h, () => frame(h).includes("CONNECTED BROWSERS"))
    await clickText(h, "▐ Connect another browser ▌", 3)
    await until(h, () => listed("opened.txt").some((l) => l.includes("/pair?k=")))
    await until(h, () => dialog(h).includes("Waiting for your browser"))
    expect(dialog(h)).toContain("Waiting for your browser")
    // The page that opened is taken by the extension in the browser that is connected already (after Reload on its
    // card, say), as the extension does it, here against the scratch channel's own server: its secret for a token.
    // That is the same browser connected anew, so there is one in the list before and one after.
    const url = listed("opened.txt").at(-1)!
    const secret = (await (await fetch(url)).text()).match(/data-rf-secret="([^"]+)"/)![1]
    const claim = await fetch(new URL("/v1/pair/claim", url), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "chrome-extension://pikflpmjggoledmjbgbkjigbnincplgb" },
      body: JSON.stringify({ secret, install: "install-chrome", name: "Chrome on this PC", extension_version: "0.1.0", protocol: 1 }),
    })
    expect(claim.status).toBe(200)
    await until(h, () => !dialog(h).includes("Waiting for your browser"))
    expect(dialog(h)).not.toContain("Waiting for your browser")
    expect(dialog(h)).toContain("● Browser extension connected Chrome on this PC · v0.1.0")
    expect(h.bridge.view<ExtensionView>("extension")!.installs.map((b) => b.install)).toEqual(["install-chrome"])
    // No pop-up came with the page that opened, so the dialog's buttons are there to press.
    expect(popups()).toEqual([])
    await clickText(h, "▐ Close ▌", 3, findText(h, "Connect another browser")!.y)
    expect(frame(h)).not.toContain("CONNECTED BROWSERS")
  })

  test("a window that isn't listening says why, instead of starting a post it can't hand over", async () => {
    const h = await kit({ extension: "on" }, [150, 45], NO_SERVER)
    const why = "ReelForge isn't listening for the extension here (it is switched off)."
    expect(flat(h)).toContain(`▐ Post… ▌ ${why}`)
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => frame(h).includes("BROWSER EXTENSION"))
    expect(dialog(h)).toContain(why)
    expect(frame(h)).toContain("Or post by hand now:")
    expect(asking(h)).toBe(false)
    expect(posting(h).rows.every((r) => r.state === "none")).toBe(true)
  })

  test("in a window that isn't listening, Post again… and Try again say why too, and every row stays as it is", async () => {
    const h = await kit({ extension: "on", jobs: { tiktok: ["opening", "failed"], x: ["ready", "posted"] }, spotted: { instagram: 2100 } }, [150, 45], NO_SERVER)
    const why = "ReelForge isn't listening for the extension here (it is switched off)."
    const made = jobsMade()
    for (const [name, key, button, stands] of [
      ["X", "x", "Post again…", "posted"],
      ["Instagram", "instagram", "Post again…", "spotted"],
      ["TikTok", "tiktok", "Try again", "failed"],
    ] as const) {
      await clickOnRow(h, name, button)
      await until(h, () => frame(h).includes("BROWSER EXTENSION"))
      expect(dialog(h)).toContain(why)
      expect(frame(h)).toContain("Or post by hand now:")
      expect(asking(h)).toBe(false)
      await h.press("escape", 400)
      expect(frame(h)).not.toContain("BROWSER EXTENSION")
      expect(state(h, key)).toBe(stands)
    }
    expect(row(h, "X")).toContain("✓ posted")
    expect(row(h, "TikTok")).toContain("× failed")
    expect(jobsMade()).toBe(made) // not one made to be called off
    expect(popups()).toEqual([])
    // A call that reaches the Python side (the scratch channel's) all the same is held back there, before any job is made.
    await h.bridge.call("post_action", "x", "post_again")
    await h.bridge.call("post_with_extension", ["x"], CAPTION, "#fyp #whatif #weather", true, ["x"], posting(h).video!.path)
    await h.settle(500)
    expect(popups().at(-1)).toBe(why)
    expect(jobsMade()).toBe(made)
    expect(state(h, "x")).toBe("posted")
    expect(listed("opened.txt")).toEqual([])
  })

  test("an extension of another version says which side to update", async () => {
    const h = await kit({ extension: "old" })
    expect(frame(h)).toContain("● Browser extension needs an update")
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => frame(h).includes("CONNECTED BROWSERS"))
    expect(dialog(h)).toContain("The browser extension is older than this ReelForge. Press Reload on its card on your browser's extensions page.")
    expect(frame(h)).toContain("· needs an update")
    expect(asking(h)).toBe(false)
    // In a window 80 columns wide the browser's row keeps to whole pieces beside its button: its name, and that it
    // needs an update. It was cut against the button, with no gap: "needs a▐ Disconnect ▌".
    h.app.resize(80, 24)
    await h.settle(500)
    const line = () => dialogLines(h).find((r) => r.includes("● Chrome on this PC") && r.includes("▐ Disconnect ▌")) ?? ""
    expect(line()).toMatch(/● Chrome on this PC( +v0\.1\.0 · seen \S+ ago)? · needs an update +▐ Disconnect ▌/)
    await clickText(h, "▐ Disconnect ▌", 3) // with the red button and Keep it beside it there is less room still
    expect(line()).toMatch(/● Chrome on this PC( · needs an update)? +▐ Disconnect ▌ ▐  Keep it   ▌/)
  })
})

describe("the extension on the Accounts tab", () => {
  test("has one line above the platforms, which opens its dialog; the demo has none", async () => {
    const h = await kit({ extension: "on" }, [160, 44], SERVER, "accounts")
    const rows = lines(h)
    const line = rows.findIndex((r) => r.includes("BROWSER EXTENSION"))
    expect(rows[line]).toMatch(/BROWSER EXTENSION +● Browser extension connected +Chrome on this PC · v0\.1\.0 · seen \d+m ago.*▐ Browsers… ▌/)
    expect(line).toBeLessThan(rows.findIndex((r) => r.includes("TikTok"))) // above the platforms' panels, not one of them
    await clickText(h, "Browsers…", 2)
    await until(h, () => frame(h).includes("CONNECTED BROWSERS"))
    expect(flat(h)).toContain("signed in there: TikTok @me · YouTube yes · Instagram no")
    await shut(h)
    const d = await demo([160, 44], {}, "accounts")
    await until(d, () => frame(d).includes("Open profile"))
    expect(frame(d)).toContain("Open profile")
    expect(frame(d)).not.toContain("BROWSER EXTENSION")
  })

  test("not connected, it says so and offers the set-up", async () => {
    const h = await kit({}, [120, 30], SERVER, "accounts")
    expect(lines(h).find((r) => r.includes("BROWSER EXTENSION"))).toMatch(/○ Browser extension not connected.*▐ Set up… ▌/)
    await clickText(h, "Set up…", 2)
    await until(h, () => frame(h).includes("SET IT UP, ONCE"))
    expect(frame(h)).toContain("SET IT UP, ONCE")
    expect(frame(h)).not.toContain("Or post by hand now:") // that's for a press of Post…
  })
})

describe("when something goes wrong", () => {
  test("a call that fails says so in a pop-up, and the window carries on", async () => {
    const h = await kit({ extension: "on", fail: "post_info" })
    await clickText(h, "▐ Post… ▌", 3)
    await until(h, () => flat(h).includes("Something went wrong"))
    expect(flat(h)).toContain("Something went wrong")
    expect(flat(h)).toContain("RuntimeError: boom")
    expect(asking(h)).toBe(false)
    await clickText(h, "Browsers…", 2) // the rest still works
    await until(h, () => frame(h).includes("CONNECTED BROWSERS"))
    expect(frame(h)).toContain("CONNECTED BROWSERS")
  })

  test("until the Python side has said where the video stands, the form says it is looking, and Post waits", async () => {
    // A Python side that never answers: what the window draws before any view has arrived.
    class Silent extends Bridge {
      asked: string[] = []
      call<T = any>(method: string): Promise<T> {
        this.asked.push(method)
        return new Promise<T>(() => {})
      }
    }
    const bridge = new Silent()
    const init = { platforms: [], tab: "publish", order: [], default_order: [], drawer: false, demo: false, anvil: [], quadrants: false, help: [], keys: [], default_tags: "", caption_placeholder: "", tags_placeholder: "", copies: {}, profile: { key: ".", name: "Night Physics", main: true, several: false, elsewhere: 0 } } as unknown as Init
    let redraw = () => {}
    const win = new DashboardWindow(bridge, init, () => {}, undefined, () => redraw())
    const app = createTestApp({ columns: 120, rows: 30, mouse: true, view: (f) => (beginFrame(f), win.view(f)), keys: win.keys })
    redraw = () => app.frame.redraw()
    app.settle()
    await Bun.sleep(300)
    app.settle()
    const f = app.screen().map((r) => r.replace(/▀/g, " "))
    expect(f.join("\n")).toContain("POST  Looking at this video…")
    expect(f.join("\n")).toContain("▐ Post… ▌")
    expect(bridge.asked).toContain("ready") // the window said it is listening
    const at = f.findIndex((r) => r.includes("▐ Post… ▌"))
    app.click(f[at]!.indexOf("Post…") + 1, at)
    app.settle()
    expect(bridge.asked).not.toContain("post_info") // greyed out: nothing to ask about yet
    win.close()
  })
})
