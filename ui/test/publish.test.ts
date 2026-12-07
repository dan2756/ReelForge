// The Publish tab with its real Python side: the form at start, on a channel of its own in a scratch folder
// (ui/test/settings_preload.py: one video, nothing connected), and on demo data what posting by hand keeps (every
// button, doing what it did) and that the keyboard never presses a button nobody can see. Posting with the extension
// is in posting.test.ts, and through YouTube's API in youtube_api.test.ts.

import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test"
import { focused, closeAll } from "./helpers.ts"
import { channel, cleanup, clickText, demo, findText, frame, lines, listed, until, type Headless } from "./posting_helpers.ts"

afterEach(closeAll)

afterEach(cleanup)
setDefaultTimeout(60_000)

const CAPTION = "What if everyone on Earth jumped at the same time?"
const TAGS = "#fyp #whatif #science #physics #earth"
const previewOf = (h: Headless, name: string) => h.bridge.view<{ rows: { name: string; text: string }[] }>("preview")!.rows.find((r) => r.name === name)!.text

describe("the Publish form at start", () => {
  test("the newest video's caption is in the form as soon as the window is up, however quick the Python side is", async () => {
    // This channel's Python side has its first video picked a few milliseconds after it answers: before the window has
    // drawn itself. The caption used to be sent then, to nobody, and the form stayed empty.
    const h = await channel("settings_preload.py", {}, [160, 44])
    await until(h, () => frame(h).includes("Ep01 duck"))
    expect(h.bridge.view<{ selected: string }>("files")!.selected).toContain("ep01_duck.mp4")
    expect(frame(h)).toContain("Ep01 duck") // in the caption's field
    expect(frame(h)).toMatch(/Caption +9\/100/)
    expect(frame(h)).not.toContain("one short line that hooks the viewer") // the empty field's words
  })
})

describe("what you type in the form", () => {
  test("is still there when you pick another video and come back, and the preview with it", async () => {
    const h = await demo([200, 56])
    await until(h, () => Boolean(findText(h, "What if everyone")))
    await clickText(h, "What if everyone", 3) // the caption's field
    await h.press("end")
    await h.type(" My own words.")
    const mine = `${CAPTION} My own words.`
    await until(h, () => previewOf(h, "X") === mine)
    await h.press("escape") // out of the field
    await clickText(h, "demo_doubling_duck.mp4", 2)
    await until(h, () => !frame(h).includes("My own words."))
    expect(frame(h)).not.toContain("My own words.") // the other video's own caption
    await clickText(h, "demo_everyone_jumps.mp4", 2)
    await until(h, () => frame(h).includes("My own words.") && previewOf(h, "X") === mine)
    expect(frame(h)).toContain("jumped at the same time? My own words.") // (it came back as the video's own caption)
    expect(previewOf(h, "X")).toBe(mine) // and what each platform would get follows
  })

  test("typing in it never runs the window's keys: 3 and u are letters there", async () => {
    const h = await demo([150, 45], {}, "overview")
    await h.press("u")
    await until(h, () => Boolean(findText(h, "What if everyone")))
    expect(frame(h)).toContain("BY HAND") // u opens Publish
    await clickText(h, "What if everyone", 3)
    await h.type(" 3u") // (at the end: the field that gets the keyboard types on after what's in it)
    expect(frame(h)).toContain("time? 3u")
    expect(frame(h)).toContain("BY HAND") // still on Publish
    await h.press("shift+tab") // out of the field, to the list of videos
    expect(focused(h)).toBe("file-list")
    await h.press("3")
    await until(h, () => !frame(h).includes("BY HAND"))
    expect(frame(h)).not.toContain("BY HAND") // a tab's key again, once out of the field
  })
})

describe("a field narrower than what's in it", () => {
  test("shows its start while it doesn't have the keyboard, and typing still goes on at the end", async () => {
    const h = await demo([100, 30])
    await until(h, () => Boolean(findText(h, "What if everyone")))
    const caption = () => lines(h)[findText(h, "Caption")!.y + 1]!
    expect(caption()).toContain("What if everyone on Earth jumped at the same") // (it showed only its tail)
    expect(frame(h)).toContain(TAGS)
    await clickText(h, "What if everyone", 3)
    await h.press("end")
    await h.type(" Yes.")
    expect(caption()).toContain("at the same time? Yes.") // with the keyboard, its end, where the typing went
    await h.press("escape")
    await h.press("tab") // on to another stop
    expect(caption()).toContain("What if everyone on Earth jumped") // and its start again
    await until(h, () => previewOf(h, "X") === `${CAPTION} Yes.`)
    expect(previewOf(h, "X")).toBe(`${CAPTION} Yes.`)
  })
})

describe("headings", () => {
  test("are all bold, in the window's bold white, whoever writes them", async () => {
    const h = await demo([150, 56])
    await until(h, () => Boolean(findText(h, "RECENT UPLOADS")))
    const seen: Record<string, string> = {}
    const at: Record<string, string> = { POST: "POST  This is the demo" }
    for (const name of ["VIDEOS", "BEST TIME TO POST", "POST", "BY HAND", "PREVIEW", "RECENT UPLOADS"]) {
      const where = findText(h, at[name] ?? name)
      if (!where) continue
      const cell = h.app.cell(where.x, where.y)
      if (cell.bold) seen[name] = String(cell.fg).toLowerCase()
    }
    expect(seen).toEqual({ VIDEOS: "#ffffff", "BEST TIME TO POST": "#ffffff", POST: "#ffffff", "BY HAND": "#ffffff", PREVIEW: "#ffffff", "RECENT UPLOADS": "#ffffff" })
  })
})

describe("the preview", () => {
  test("has no empty row between two platforms' texts, whatever the window's width", async () => {
    // A text that filled its row to the last column or two was given an empty row under it: YouTube's, in a window
    // 200 or 201 columns wide. Which width that is follows the caption's length, so every width in a range is tried.
    const h = await demo([188, 56])
    await until(h, () => Boolean(findText(h, "PREVIEW")))
    for (let w = 188; w <= 212; w += 2) {
      h.app.resize(w, 56)
      await h.settle(150)
      const rows = lines(h)
      const first = rows.findIndex((r) => /TikTok {6}\S/.test(r))
      const last = rows.findIndex((r) => /\bX {11}\S/.test(r))
      expect([w, first > 0, last > first]).toEqual([w, true, true])
      const x = rows[first]!.search(/TikTok {6}\S/)
      // every row from TikTok's to X's has words where the texts are (a platform's name, or a wrapped line)
      for (const row of rows.slice(first, last + 1)) expect([w, row.slice(x).trim()]).not.toEqual([w, ""])
    }
  })
})

describe("posting by hand", () => {
  test("keeps every button under BY HAND: a platform's upload page with its copy buttons beside it, Open all and Show file", async () => {
    const h = await demo([200, 56], { unconnected: ["x"] })
    await until(h, () => Boolean(findText(h, "BY HAND")))
    const rows = lines(h)
    const at = (label: string) => {
      const y = rows.findIndex((r) => r.includes(label))
      return [y, y < 0 ? -1 : rows[y]!.indexOf(label)] as const
    }
    const [heading] = at("BY HAND")
    expect(rows[heading]).toContain("each button opens the upload page, copies that platform's text and shows the file")
    expect(rows[heading]).toMatch(/▐ Open all 3 → ▌ +Show file/)
    // one row for each connected platform, in their order, each with its own copy buttons after its button
    const [tiktok] = at("TikTok →")
    const [youtube, button] = at("YouTube →")
    const [instagram] = at("Instagram →")
    expect([tiktok, youtube, instagram]).toEqual([heading + 1, heading + 2, heading + 3])
    expect(rows[tiktok]).toContain("Copy TikTok text")
    expect(rows[instagram]).toContain("Copy Instagram text")
    const [captionRow, caption] = at("Copy caption")
    const [tagsRow, tags] = at("Copy YouTube hashtags")
    expect([captionRow, tagsRow]).toEqual([youtube, youtube])
    expect(button).toBeLessThan(caption)
    expect(caption).toBeLessThan(tags)
    expect(frame(h).split("Copy caption").length).toBe(2) // X isn't connected: no second Copy caption
    expect(heading).toBeGreaterThan(rows.findIndex((r) => r.includes("▐ Post… ▌"))) // the quieter way, under Post…
  })

  test("each button does what it did: the text copied, the file shown, the upload page opened", async () => {
    const h = await demo([200, 56])
    await until(h, () => Boolean(findText(h, "Copy YouTube hashtags")))
    await clickText(h, "Copy YouTube hashtags", 2)
    await until(h, () => listed("copied.txt").length > 0)
    expect(listed("copied.txt")).toEqual([TAGS, "-- copied --"])
    await clickText(h, "YouTube →", 2)
    await until(h, () => listed("opened.txt").length > 0)
    expect(listed("opened.txt")).toEqual(["reveal demo_everyone_jumps.mp4", "https://www.youtube.com/upload"])
    expect(listed("copied.txt").slice(2)).toEqual([`${CAPTION} #shorts`, "-- copied --"]) // its title
    await until(h, () => frame(h).replace(/\s+/g, " ").includes("Upload page opened"))
    expect(frame(h).replace(/\s+/g, " ")).toContain("Upload page opened")
    await clickText(h, "Open all 4 →", 2)
    await until(h, () => listed("opened.txt").length >= 7)
    expect(listed("opened.txt").slice(2)).toEqual([
      "reveal demo_everyone_jumps.mp4",
      "https://www.tiktok.com/tiktokstudio/upload",
      "https://www.youtube.com/upload",
      "https://www.instagram.com/",
      "https://x.com/compose/post",
    ])
    expect(listed("copied.txt").slice(4)).toEqual([`${CAPTION} ${TAGS}`, "-- copied --"]) // the TikTok text
  })

  test("in a narrow window the videos go above the form, and the wheel scrolls their list before it scrolls the page", async () => {
    const h = await demo([80, 24])
    await until(h, () => Boolean(findText(h, "demo_doubling_duck.mp4")))
    const at = (text: string) => lines(h).findIndex((r) => r.includes(text))
    expect(at("VIDEOS  3")).toBeGreaterThan(0)
    expect(at("VIDEOS  3")).toBeLessThan(at("Caption")) // above the form, which keeps the window's width
    expect(frame(h)).toContain("demo_doubling_duck.mp4")
    expect(frame(h)).not.toContain("demo_disaster_pov.mp4") // two show, and the list scrolls to the third
    const { x, y } = findText(h, "demo_everyone_jumps.mp4")!
    h.app.wheel(x + 2, y, "down")
    await h.settle(300)
    expect(frame(h)).toContain("demo_disaster_pov.mp4")
    expect(at("VIDEOS  3")).toBeGreaterThan(0) // the page stayed where it was
    for (let i = 0; i < 30 && at("BY HAND") < 0; i++) {
      h.app.wheel(x + 2, 20, "down") // over the form: the page
      await h.settle(100)
    }
    expect(frame(h)).toContain("▐ Post… ▌")
    expect(frame(h)).toContain("BY HAND")
    expect(at("VIDEOS  3")).toBe(-1) // scrolled away
  })

  test("with the videos beside the form, Tab goes from the Caption box to Hashtags, and what is typed there is typed", async () => {
    // By rows the list of videos came between the two (it starts a row under the Caption box): the hashtags typed
    // after Tab ran the window's one-key shortcuts (p opened the profiles menu), and an arrow picked another video.
    const h = await demo([120, 30])
    for (const [size, typed] of [
      [[120, 30], "x"],
      [[150, 45], "y"],
    ] as const) {
      h.app.resize(size[0], size[1])
      await h.settle(500)
      await clickText(h, CAPTION.slice(0, 12), 2) // into the Caption box
      await h.press("tab")
      expect(focused(h)).toBe("f-tags")
      await h.type(typed + "p", 300)
      expect(frame(h)).toContain(`${TAGS}${size[0] === 120 ? "xp" : "xpyp"}`) // typed into Hashtags, p and all
      expect(frame(h)).not.toContain("New profile") // ... and the profiles menu did not open
      await h.press("shift+tab") // back to the Caption box, not into the list
      expect(focused(h)).toBe("f-caption")
      await h.press("end")
      await h.type("!", 300)
      expect(frame(h)).toContain(`${CAPTION}${size[0] === 120 ? "!" : "!!"}`)
    }
  })

  test("Tab brings a button that is out of sight into view before Enter can press it", async () => {
    const h = await demo([120, 22]) // too short for the By hand rows: they're below the fold
    await until(h, () => Boolean(findText(h, "What if everyone")))
    expect(frame(h)).not.toContain("Copy Instagram text")
    for (let i = 0; i < 40 && focused(h) !== "copy-instagram"; i++) await h.press("tab", 100)
    expect(focused(h)).toBe("copy-instagram") // it has the keyboard, and it's drawn
    expect(frame(h)).toContain("Copy Instagram text")
    await h.press("enter")
    await until(h, () => listed("copied.txt").length > 0)
    expect(listed("copied.txt")).toEqual([`${CAPTION} ${TAGS}`, "-- copied --"])
  })
})

describe("the list of videos", () => {
  test("Remove asks about the picked video, and a video picked with the arrows is the form's", async () => {
    const h = await demo([200, 56])
    await until(h, () => Boolean(findText(h, " Remove ")))
    const asked: unknown[][] = []
    const call = h.bridge.call.bind(h.bridge)
    h.bridge.call = ((method: string, ...args: unknown[]) => (asked.push([method, ...args]), call(method, ...args))) as typeof h.bridge.call
    await clickText(h, " Remove ", 2)
    await until(h, () => asked.some((a) => a[0] === "remove_menu"))
    expect(asked.find((a) => a[0] === "remove_menu")).toBeTruthy()
    await h.press("escape")
    expect(frame(h)).toContain("demo_everyone_jumps.mp4")
    // The list takes the arrows while it has the keyboard: the next video is picked, and its caption is the form's.
    await clickText(h, "demo_everyone_jumps.mp4", 2)
    await h.press("down", 400)
    await until(h, () => String(h.bridge.view<{ selected: string }>("files")!.selected).includes("demo_doubling_duck"))
    expect(String(h.bridge.view<{ selected: string }>("files")!.selected)).toContain("demo_doubling_duck")
  })
})
