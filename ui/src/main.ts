// ReelForge's window, run by Bun (studio/ui.py starts it):
//
//   bun src/main.ts dashboard '{"tab": "publish", "demo": false}'     the ReelForge window
//   bun src/main.ts setup '{"start": "tools"}'                        the first-run screens
//
// It starts the Python side (studio/bridge.py) for everything it shows, and exits with the window's exit code (75:
// ReelForge updated itself, or Restart on the Settings tab was pressed, so the launcher starts it again). What the last
// first-run screen asks for (open ReelForge on a tab), or Restart ({"restart": true}), is written to REELFORGE_RESULT
// for the launcher.
//
// The window shows one profile (one for each channel, studio/profiles.py) at a time. Switching starts a new Python
// side on the profile picked (REELFORGE_PROFILE) and lets the old one go: a stats read it has under way finishes by
// itself, into its own profile, and the window waits for it only when it closes. New profile and a profile's
// settings show onboarding inside the window the same way, then the window again.

import { writeFileSync } from "node:fs"
import { runApp } from "tui"
import type { Bridge } from "./bridge.ts"
import type { Init } from "./dashboard/types.ts"
import { Root, Sides, type First } from "./root.ts"
import type { Exit } from "./screen.ts"
import type { SetupInit } from "./setup/app.ts"

const [screen = "dashboard", raw = "{}"] = process.argv.slice(2)
let options: Record<string, unknown> = {}
try {
  options = JSON.parse(raw)
} catch {
  options = {}
}

async function main(): Promise<void> {
  const sides = new Sides()
  let app: ReturnType<typeof runApp> | null = null
  let leaving = false

  const quit: Exit = async (code = 0, result) => {
    if (leaving) return
    leaving = true
    if (result && process.env.REELFORGE_RESULT) {
      try {
        writeFileSync(process.env.REELFORGE_RESULT, JSON.stringify(result))
      } catch {
        // the launcher simply won't open anything next
      }
    }
    const { busy, done } = await sides.stop()
    app?.stop()
    if (busy) {
      process.stdout.write("Finishing the stats read that was running (it closes its browser first)…\n")
      await done
    } else await Promise.race([done, Bun.sleep(3000)])
    process.exit(code) // 75: updated or Restart (the launcher says which, and starts ReelForge again)
  }

  let first: First
  try {
    const opened = await sides.open<Init | SetupInit>(screen, options)
    sides.adopt(opened.bridge)
    first =
      screen === "setup"
        ? { kind: "setup", bridge: opened.bridge, init: opened.init as SetupInit, options }
        : { kind: "dashboard", bridge: opened.bridge, init: opened.init as Init }
  } catch (e) {
    fail(sides.active, e)
  }
  sides.onFailed = (bridge) => {
    if (leaving) return
    app?.stop()
    fail(bridge, new Error(bridge.failure ?? "ReelForge's Python side stopped."))
  }
  let redraw = () => {}
  const root = new Root(sides, first, quit, () => redraw(), screen === "setup")
  app = runApp({ view: root.view, keys: root.keys, mouse: true })
  redraw = app.redraw
  redraw()
  // Ctrl+C reaches the window's own keys first (it quits the way Quit does, finishing a stats read); if it ever
  // stops the app instead, the window still leaves the same way.
  void app.done().then((code) => quit(code === 130 ? 0 : code))
}

/** The Python side couldn't start, or stopped: say why on the plain terminal and exit 1. */
function fail(bridge: Bridge | null, e: unknown): never {
  const log = process.env.REELFORGE_LOG
  const lines = [
    `ReelForge's window couldn't run: ${e instanceof Error ? e.message : String(e)}`,
    bridge?.errors ?? "",
    log ? `The details are in ${log}` : "",
    "If this keeps happening, run: reelforge doctor",
  ].filter(Boolean)
  process.stderr.write(lines.join("\n") + "\n")
  bridge?.kill()
  process.exit(1)
}

await main()
