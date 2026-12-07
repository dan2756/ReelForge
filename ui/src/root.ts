// The window round the profiles (one for each channel, studio/profiles.py): it shows one profile at a time, and moves
// between them, and to the channel's questions (first-time setup) for a new profile (or this one's settings) and back,
// without leaving the terminal. Each profile gets a Python side of its own (REELFORGE_PROFILE): switching starts the new
// one, then lets the old one go, and a stats read the old one has under way finishes by itself, into its own profile.

import type { Frame, Key } from "tui"
import { Bridge } from "./bridge.ts"
import { beginFrame, DashboardWindow } from "./dashboard/app.ts"
import type { Nav } from "./dashboard/state.ts"
import type { Init } from "./dashboard/types.ts"
import { control } from "./kit/control.ts"
import { toasts } from "./kit/panel.ts"
import type { Exit, Screen } from "./screen.ts"
import { SetupApp, type SetupInit } from "./setup/app.ts"

/** The Python sides the window has started: the one it shows, and earlier ones still finishing a read. */
export class Sides {
  active: Bridge | null = null
  private finishing = new Set<Bridge>()
  /** The Python side the window shows stopped by itself. */
  onFailed: (bridge: Bridge) => void = () => {}

  /** env: what every Python side gets on top of this process's environment; log: where its stderr goes ("": kept
   * in memory, for the tests). */
  constructor(
    private env: Record<string, string> = {},
    private log?: string,
  ) {}

  /** Start a Python side for a screen ("dashboard" or "setup"), on a profile (undefined: the launcher's). The
   * dashboard's sends nothing until the window says it is listening (DashboardWindow sends ready). */
  async open<T>(screen: string, opts: object, profile?: string): Promise<{ bridge: Bridge; init: T }> {
    const env = { ...this.env, ...(profile !== undefined ? { REELFORGE_PROFILE: profile } : {}) }
    const bridge = new Bridge({ env, log: this.log })
    try {
      const init = await bridge.start<T>(screen, screen === "dashboard" ? { ...opts, ready: true } : opts)
      return { bridge, init }
    } catch (e) {
      bridge.kill()
      throw e
    }
  }

  /** Show this one from now on; the one before stops (finishing its read first, if it has one under way). */
  adopt(bridge: Bridge) {
    const old = this.active
    this.active = bridge
    bridge.on("closed", () => {
      if (bridge === this.active) this.onFailed(bridge)
    })
    if (old && old !== bridge) {
      this.finishing.add(old)
      void old
        .stop()
        .then(() => Promise.race([old.exited, Bun.sleep(600_000)]))
        .finally(() => {
          old.kill()
          this.finishing.delete(old)
        })
    }
  }

  /** How many earlier Python sides are still finishing. */
  get busy(): number {
    return [...this.finishing].filter((b) => !b.closed).length
  }

  /** Stop them all: busy while one is still finishing a stats read (or an update), which the window waits for. */
  async stop(): Promise<{ busy: boolean; done: Promise<unknown> }> {
    const busy = this.active ? await this.active.stop() : false
    const still = [...this.finishing].filter((b) => !b.closed)
    const done = Promise.all([this.active?.exited, ...still.map((b) => b.exited)])
    return { busy: busy || still.length > 0, done }
  }
}

export type First =
  | { kind: "dashboard"; bridge: Bridge; init: Init }
  | { kind: "setup"; bridge: Bridge; init: SetupInit; options: Record<string, unknown> }

/** The window: the profile it shows, or the channel's questions inside it. */
export class Root implements Screen {
  private screen: Screen
  /** The profile and tab the channel's questions go back to. */
  private back = { key: ".", tab: "overview" }

  constructor(
    private sides: Sides,
    first: First,
    private quit: Exit,
    private redraw: () => void,
    /** The first-run screens on their own (setup, reelforge onboard): their last screen closes the window. */
    private alone = false,
  ) {
    this.screen = first.kind === "setup" ? this.setup(first.bridge, first.init, first.options) : this.dashboard(first.bridge, first.init)
  }

  private nav: Nav = {
    profile: async (key: string, tab?: string) => {
      // (a Python side takes a moment to start: say that the click was heard)
      toasts.add({ body: "Opening that profile…", timeout: 2 })
      try {
        const next = await this.sides.open<Init>("dashboard", { tab, switched: true }, key)
        this.sides.adopt(next.bridge)
        this.show(this.dashboard(next.bridge, next.init))
      } catch (e) {
        toasts.add({ title: "Couldn't open that profile", body: String((e as Error)?.message ?? e), severity: "error", timeout: 10 })
      }
    },
    onboard: async (mode: "new" | "settings", tab = "overview") => {
      if (!(this.screen instanceof DashboardWindow)) return
      const here = this.screen.state.init.profile.key
      const opts = { start: "onboard", new: mode === "new", embedded: true }
      toasts.add({ body: "Opening the channel's questions…", timeout: 2 })
      try {
        const next = await this.sides.open<SetupInit>("setup", opts, here)
        this.sides.adopt(next.bridge)
        this.back = { key: here, tab }
        this.show(this.setup(next.bridge, next.init, opts))
      } catch (e) {
        toasts.add({ title: "Couldn't open the channel's questions", body: String((e as Error)?.message ?? e), severity: "error", timeout: 10 })
      }
    },
  }

  private dashboard(bridge: Bridge, init: Init): Screen {
    return new DashboardWindow(bridge, init, this.quit, this.nav, this.redraw)
  }

  private setup(bridge: Bridge, init: SetupInit, options: Record<string, unknown>): Screen {
    // Inside the window, its last screen (or leaving it) goes back to the window: on the profile it made or changed,
    // or the one it came from.
    const back: Exit = (code, result) => {
      if (this.alone) return this.quit(code, result)
      const r = (result ?? {}) as { open?: string; tab?: string; profile?: string }
      if (r.open === "dashboard") return void this.nav.profile(r.profile ?? this.back.key, r.tab ?? this.back.tab)
      void this.nav.profile(this.back.key, this.back.tab)
    }
    return new SetupApp(bridge, init, back, options, this.redraw)
  }

  private show(next: Screen) {
    this.screen.close()
    this.screen = next
    this.redraw()
  }

  /** What's showing now (for the tests). */
  get current(): Screen {
    return this.screen
  }

  view = (frame: Frame) => {
    beginFrame(frame)
    // Nothing has the keyboard until Tab (or a click) gives it to something: tui hands it to the first control drawn,
    // so the first one drawn is this, which takes no keys and shows nowhere.
    // It's drawn only while it has the keyboard (at the start, and after Esc leaves a field), so Tab goes from it to the
    // first control and never comes back round to it: Tab always lands on something you can see.
    if (frame.focused === "" || frame.focused === "nowhere/face")
      control(frame, "nowhere", { x: 0, y: 0, columns: 0, rows: 0 }, { keys: () => false }, () => {})
    this.screen.view(frame)
  }

  keys = (key: Key, frame: Frame) => this.screen.keys(key, frame)

  close() {
    this.screen.close()
  }
}
