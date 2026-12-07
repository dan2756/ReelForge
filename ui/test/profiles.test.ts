// Profiles, drawn without a terminal with the real Python side: the profile button's menu (p) on the demo, and on a
// ReelForge folder of its own in a scratch folder (ui/test/profiles_preload.py: the first channel, Alpha and Beta), the
// window on Alpha: switching to another profile, and deleting one, from the menu and from the Settings tab's Profiles
// panel, each behind a dialog that does nothing until the profile's name is typed, then Restore. (What the Python side
// does is tested in tests/test_profiles.py.) Nothing on this computer changes: the windows run with STUDIO_DRY_SYSTEM.

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { headless } from "../scripts/headless.ts"
import { ROOT } from "../src/bridge.ts"
import { scrollTo, toasts } from "../src/kit/panel.ts"
import { activeTab, focused, until, window, type Headless, closeAll } from "./helpers.ts"

afterEach(closeAll)

let open: Headless[] = []
let tmp = ""

afterEach(async () => {
  for (const h of open) await h.close() // first: its Python side has the scratch folder's files open
  open = []
  toasts.clear()
  if (tmp) rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  tmp = ""
})

/** The screen's rows as words: a panel's ground is drawn in half-block pixels, which read as spaces here. */
const text = (h: Headless) => h.screen().map((r) => r.replace(/▀/g, " ")).join("\n")
/** What the pop-ups say, each as "title: body". */
const said = () => toasts.list.map((t) => `${t.title ?? ""}: ${t.body}`)
const backups = () => (existsSync(join(tmp, "backups")) ? readdirSync(join(tmp, "backups")) : [])
const beta = () => existsSync(join(tmp, "profiles", "beta", "profile.toml"))

/** A window on Alpha, in a scratch folder with the first channel, Alpha and Beta. */
async function onAlpha(tab: string, size: [number, number] = [160, 50]): Promise<Headless> {
  tmp = mkdtempSync(join(tmpdir(), "reelforge-delete-"))
  scrollTo("tab:settings", 0)
  const h = await headless("dashboard", { tab }, size[0], size[1], {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", "profiles_preload.py"),
    REELFORGE_TEST_ROOT: tmp,
    REELFORGE_PROFILE: "profiles/alpha",
  })
  open.push(h)
  await h.settle(2500)
  return h
}

/** Wait (up to 8 s) for what the Python side does: a slow computer takes longer than one settle. */
async function settled(h: Headless, ok: () => boolean) {
  for (let i = 0; i < 40 && !ok(); i++) await h.settle(200)
}

describe("the profile menu", () => {
  test("the profile button names the profile; p opens its menu, which lists every profile, and Esc closes it", async () => {
    const h = await window("overview", [180, 50])
    expect(h.screen()[0]).toContain("Night Physics ▾")
    await h.press("p", 600)
    const f = text(h)
    for (const words of ["PROFILES", "Tiny Worlds", "3 new", "New profile", "Settings for Night Physics"]) expect(f).toContain(words)
    expect(f).not.toContain("Advanced settings")
    await h.press("escape")
    expect(text(h)).not.toContain("PROFILES")
    await h.click("Night Physics ▾", 2)
    await h.settle(500)
    expect(text(h)).toContain("PROFILES")
    await h.press("p") // p closes it too
    expect(text(h)).not.toContain("PROFILES")
  })

  test("the menu opens under its button in a window of any size, with its words in full", async () => {
    for (const size of [
      [180, 50],
      [120, 30],
      [80, 24],
    ] as [number, number][]) {
      const h = await window("overview", size)
      const button = h.find("Night Physi")!
      await h.press("p", 600)
      const title = h.find(" PROFILES")!
      expect(title.y).toBe(button.y + 2) // the menu's top, the row straight under the button
      expect(title.x - 2).toBe(button.x) // its left edge, under the button's
      const flat = text(h).replace(/\s+/g, " ")
      expect(flat).toContain("one for each channel: its own accounts, stats and log-ins") // (its end was cut off)
      expect(flat).toContain("Esc closes")
      await h.close() // (each demo window rebuilds the demo's data: one at a time)
    }
  })

  test("a click outside the menu closes it, and the demo switches to no other profile", async () => {
    const h = await window("overview", [120, 34])
    await h.press("p", 600)
    expect(text(h)).toContain("PROFILES")
    h.app.click(100, 30)
    await h.settle(300)
    expect(text(h)).not.toContain("PROFILES")
    await h.press("p", 600)
    await h.press("down") // Tiny Worlds
    await h.press("enter", 600)
    expect(text(h)).not.toContain("PROFILES")
    expect(said().join("\n")).toContain("Profiles can't be switched, added or deleted in the demo.")
    expect(h.screen()[0]).toContain("Night Physics ▾")
  })

  test("picking another profile shows it in the same window, on its own Python side", async () => {
    const h = await onAlpha("overview", [160, 40])
    expect(h.screen()[0]).toContain("Alpha ▾")
    await h.press("p", 600)
    expect(text(h)).toContain("Beta")
    await h.press("3") // 1 the ReelForge folder's own, 2 Alpha, 3 Beta
    expect(said().join("\n")).toContain("Opening that profile…") // (its Python side takes a moment to start)
    for (let i = 0; i < 30 && !h.screen()[0]!.includes("Beta ▾"); i++) await h.settle(200)
    expect(h.screen()[0]).toContain("Beta ▾")
    expect(activeTab(h)).toBe("Accounts") // nothing connected there yet: where you connect one
    expect(h.sides.active).not.toBe(h.bridge)
    expect(await Promise.race([h.bridge.exited.then(() => "exited"), Bun.sleep(8000).then(() => "running")])).toBe("exited")
    expect(readFileSync(join(tmp, "profiles", "last-opened.txt"), "utf-8").trim()).toBe("profiles/beta")
  })
})

describe("deleting a profile", () => {
  test("from the profile menu: Delete asks for its name, and only then moves it whole into backups", async () => {
    const h = await onAlpha("overview")
    await h.press("p", 500)
    expect(text(h)).toContain(" Delete ") // beside Beta: not beside Alpha (this window's) or the first channel
    expect(text(h)).toContain("Del deletes")
    await h.press("down", 300) // from Alpha (2) to Beta (3)
    await h.press("delete")
    expect(await until(h, "DELETE BETA")).toBe(true)
    expect(text(h).replace(/\s+/g, " ")).toContain("Nothing is deleted for good.")
    expect(text(h)).toContain("Type Beta to confirm")
    expect(focused(h)).toBe("dp-word")
    const button = h.find("▐ Delete Beta ▌")!
    h.app.click(button.x + 3, button.y) // nothing until its name is typed
    await h.press("enter", 800)
    expect(beta()).toBe(true)
    await h.type("beta", 300)
    await h.press("enter")
    await settled(h, () => !beta() && said().some((t) => t.startsWith("Profile deleted")))
    expect(beta()).toBe(false)
    expect(backups().filter((b) => b.startsWith("deleted-profile-beta-"))).toHaveLength(1)
    expect(said().find((t) => t.startsWith("Profile deleted"))).toContain("Restore on the Settings tab brings it back.")
  })

  test("never this window's own profile or the first one: Delete on them says why, and stays in the menu", async () => {
    const h = await onAlpha("overview")
    await h.press("p", 500)
    await h.press("delete", 500) // Alpha, this window's own
    expect(said().join("\n")).toContain("This window is showing Alpha. Switch to another profile first")
    expect(text(h)).toContain("PROFILES")
    await h.press("up", 300) // the first channel
    await h.press("delete", 500)
    expect(said().join("\n")).toContain("it lives in the ReelForge folder itself, so it can't be deleted")
    expect(text(h)).not.toContain("DELETE MY CHANNEL")
    expect(text(h)).toContain("PROFILES")
    expect(backups()).toEqual([])
  })

  test("a click on a row's Delete in the menu asks the same", async () => {
    const h = await onAlpha("overview")
    await h.press("p", 500)
    const at = h.find(" Delete ")!
    h.app.click(at.x + 2, at.y)
    expect(await until(h, "DELETE BETA")).toBe(true)
    await h.press("escape") // Esc closes the question
    expect(text(h)).not.toContain("DELETE BETA")
    expect(beta()).toBe(true)
  })

  test("from the Settings tab: Profiles deletes one, lists it as deleted, and Restore brings it back", async () => {
    const h = await onAlpha("settings", [160, 76])
    await settled(h, () => text(h).includes("PROFILES"))
    let f = text(h)
    expect(f).toContain("this window: switch to another profile to delete it")
    expect(f).toContain("your first channel, in the ReelForge folder itself: it stays")
    expect(f).toContain("+ New profile")
    expect(f).not.toContain("DELETED")
    await h.click("Delete…", 2) // Beta's: the only one this window can delete
    expect(await until(h, "DELETE BETA")).toBe(true)
    await h.type("Beta", 300)
    const button = h.find("▐ Delete Beta ▌")!
    h.app.click(button.x + 3, button.y)
    await settled(h, () => text(h).includes("kept whole in backups until you restore them"))
    f = text(h)
    expect(f).toContain("DELETED")
    expect(f).toContain("deleted today at")
    expect(beta()).toBe(false)
    const restore = h.find("▐ Restore ▌")! // (the pop-up over the tab says Restore too)
    h.app.click(restore.x + 3, restore.y)
    await settled(h, () => beta() && !text(h).includes("kept whole in backups until you restore them"))
    expect(beta()).toBe(true)
    expect(backups()).toEqual([])
    expect(said().join("\n")).toContain("Beta is back, as it was.")
  })

  test("the demo's Profiles panel shows its channels and a deleted one, and deletes or restores nothing", async () => {
    scrollTo("tab:settings", 0)
    const h = await window("settings", [160, 80])
    await settled(h, () => text(h).includes("Old Experiments"))
    const f = text(h)
    for (const words of ["PROFILES", "Night Physics", "Tiny Worlds", "Delete…", "Old Experiments", "deleted yesterday at 9:12 PM", "Restore"]) expect(f).toContain(words)
    toasts.clear()
    await h.click("Delete…", 2)
    await h.settle(500)
    expect(text(h)).not.toContain("DELETE TINY WORLDS")
    expect(said().filter((t) => t.startsWith("Demo mode"))).toHaveLength(1)
    toasts.clear()
    const restore = h.find("▐ Restore ▌")!
    h.app.click(restore.x + 3, restore.y)
    await h.settle(500)
    expect(said().filter((t) => t.startsWith("Demo mode"))).toHaveLength(1) // each press says so (the same pop-up, once)
    toasts.clear()
    const y = h.screen().findIndex((r) => r.includes("Old Experiments")) // its button, on its row
    h.app.click(h.screen()[y]!.indexOf("Move to the") + 2, y)
    await h.settle(500)
    expect(text(h)).not.toContain("MOVE OLD EXPERIMENTS")
    expect(said().filter((t) => t.startsWith("Demo mode"))).toHaveLength(1)
  })
})
