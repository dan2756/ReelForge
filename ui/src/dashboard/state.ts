// What every part of the window shares: the link to the Python side, the start-up facts, the order of the tabs and
// which one and which dialog are showing, the rows highlighted in each table, and what clicking a chip does.

import type { Frame } from "tui"
import type { Bridge } from "../bridge.ts"
import { focus as giveFocus } from "../kit/control.ts"
import type { Action } from "../lib/styled.ts"
import type { ExtensionView, Init, PostInfo, PostingRow, ProfilesMenu, YouTubeApiInfo } from "./types.ts"

/** Rows above a tab's own: the header and the row under it. */
export const TOP_ROWS = 2

// Every tab. The Stats tab is "totals" (as in dashboard/tabs.py: `reelforge stats` is the hourly job's command). Publish
// isn't along the top with the others: it's the green button at the right of the header, and PUBLISH_KEY opens it. The
// order the others sit in along the top is picked on the Settings tab, and the Python side says what it is
// (DashState.order).
export const TABS = ["overview", "videos", "compare", "publish", "accounts", "updates", "settings", "totals"] as const
export type Tab = (typeof TABS)[number]
/** The tabs along the top, which can be put in any order: every one but Publish. */
export const ROW_TABS: readonly Tab[] = TABS.filter((t) => t !== "publish")
export const PUBLISH_KEY = "u" // u for upload: p is the profiles

/** An order of the tabs along the top as the Python side sends it (dashboard/tabs.py), made whole: each one once, any
 * missing at the end, and never Publish. */
export function tabOrder(order: readonly string[] | undefined): Tab[] {
  const out: Tab[] = []
  for (const t of order ?? []) if ((ROW_TABS as readonly string[]).includes(t) && !out.includes(t as Tab)) out.push(t as Tab)
  return [...out, ...ROW_TABS.filter((t) => !out.includes(t))]
}

export const TAB_NAMES: Record<Tab, string> = {
  overview: "Overview",
  videos: "Videos",
  compare: "Compare",
  publish: "Publish",
  accounts: "Accounts",
  updates: "Updates",
  settings: "Settings",
  totals: "Stats",
}

export type Dialog =
  | { kind: "help" }
  | { kind: "log"; data: LogData }
  | { kind: "remove"; data: { path: string; note: import("../lib/styled.ts").Segs; bin: string } }
  | { kind: "episode"; data: EpisodeData }
  | { kind: "signup"; data: SignupData }
  | { kind: "disconnect"; data: { key: string; title: string; note: import("../lib/styled.ts").Segs; logged_in?: boolean } }
  | { kind: "logout"; data: { key: string; title: string; note: import("../lib/styled.ts").Segs; button: string } }
  | { kind: "handle_change"; data: { key: string; title: string; note: import("../lib/styled.ts").Segs; forget: string; keep: string } }
  | { kind: "post"; data: PostData }
  | { kind: "extension"; from?: "post" } // from: Post was pressed with no extension set up, so by hand is offered too
  | { kind: "youtube_api"; connect?: boolean } // the connection to YouTube's own API. connect: and connect now
  | { kind: "api_post"; data: ApiPostData }
  | { kind: "profiles"; data: ProfilesMenu }
  | { kind: "delete_profile"; data: import("./profiles.ts").DeleteProfileData }
  | { kind: "discard_profile"; data: import("./settings.ts").DeletedProfile & { bin: string } }
  | { kind: "factory_reset"; data: import("./settings.ts").ResetData }
  | { kind: "uninstall"; data: import("./settings.ts").UninstallData }
  | { kind: "move_folder"; data: import("./settings.ts").MoveData }

/** Moving between profiles (one for each channel), which the window does round this one (ui/src/root.ts): show
 * another profile (its own Python side starts, on this tab), or onboarding in the window, for a new profile or for
 * this one's settings. */
export interface Nav {
  profile: (key: string, tab?: string) => void
  onboard: (mode: "new" | "settings", tab?: string) => void
}

const NO_NAV: Nav = { profile: () => {}, onboard: () => {} }

/** A sign-up guide (dashboard/service.py signup_guide): its steps, the button that opens the platform's own sign-up
 * page, and for an account (not the Gmail) a box for the @handle you end up with. */
export interface SignupData {
  key: string
  title: string
  why: string
  steps: string[]
  button: string
  account: boolean
}

/** The question before a post: what post_info said, and for Post again on a platform's row, that platform alone. */
export interface PostData {
  info: PostInfo
  caption: string // the form as it was asked about: exactly what the question shows is what gets posted
  tags: string
  only?: string[]
}

/** The question before a post through YouTube's API: what youtube_api_info said, and the form it was asked about. */
export interface ApiPostData {
  info: YouTubeApiInfo
  caption: string
  tags: string
}

export interface LogData {
  platforms: { key: string; name: string }[]
  start: string
  episodes: { id: number; title: string }[]
  last: Record<string, { followers: number | null; views: Record<string, number> }>
}

export interface EpisodeData {
  key: string
  note: import("../lib/styled.ts").Segs
  options: import("../kit/lists.ts").Option[]
  current: string | null
}

/** The window's own state (what the Python side doesn't need to know), with a way to watch it. */
export class DashState {
  tab: Tab
  order: Tab[] // the tabs along the top, left to right (Publish isn't one): 1-7 open them in this order
  drawer: boolean
  dialog: Dialog | null = null
  picked: string | null = null // a card or account panel framed for a few seconds (a clicked notification)
  top: string | null = null // the highlighted row in Top performers
  video: string | null = null // ... on the Videos tab
  videosApplied: unknown = null // the "videos" view whose row that tab has taken already (videos.ts)
  compareRow: string | null = null // ... in the Compare table
  note: string | null = null // the highlighted notification
  /** The frame the window is drawn in (app.ts gives it), and what had the keyboard when the drawer opened, to hand
   * back when it closes. */
  frame: Frame | null = null
  drawerBack: string | null = null
  caption = ""
  tags = ""
  /** The picked video (its path) with its caption and hashtags as the Python side last sent them, and what you
   * changed them to for each video, with what they were changed from: see formArrived. */
  private formSent = { file: "", caption: "", tags: "" }
  private edits: Record<string, { from: { caption: string; tags: string }; caption: string; tags: string }> = {}
  handles: Record<string, string> = {} // what's typed into each unconnected platform's @handle box
  handleErrors: Record<string, string> = {} // ... and what's wrong with it
  private listeners = new Set<() => void>()
  private pickTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    readonly bridge: Bridge,
    readonly init: Init,
    readonly quit: (code?: number) => void,
    readonly nav: Nav = NO_NAV,
  ) {
    this.tab = (TABS as readonly string[]).includes(init.tab) ? (init.tab as Tab) : "overview"
    this.order = tabOrder(init.order)
    this.drawer = init.drawer
    this.tags = init.default_tags
    // The picked video's caption, when the Python side has sent it already (the window drawn again on the same one).
    const form = bridge.view<{ file?: string; caption?: string; tags?: string }>("form")
    if (form) {
      this.caption = form.caption ?? ""
      this.tags = form.tags ?? ""
      this.formSent = { file: form.file ?? "", caption: this.caption, tags: this.tags }
    }
  }

  /** A video was picked: its caption and hashtags, as written with the video. What you typed for it earlier comes
   * back instead, as long as its own words are still the ones you changed (a new render brings a new caption, and
   * that one wins): picking another video and coming back used to throw your words away. */
  formArrived(file: string, caption: string, tags: string) {
    this.formSent = { file, caption, tags }
    const mine = this.edits[file]
    if (mine && mine.from.caption === caption && mine.from.tags === tags) {
      this.set({ caption: mine.caption, tags: mine.tags })
      this.bridge.send("form_changed", mine.caption, mine.tags) // the preview follows
    } else this.set({ caption, tags })
  }

  /** You typed in the Publish form: the preview follows, and the words are kept for this video while the window is
   * open. */
  formTyped(caption: string, tags: string) {
    this.set({ caption, tags })
    if (this.formSent.file) this.edits[this.formSent.file] = { from: this.formSent, caption, tags }
    this.bridge.send("form_changed", caption, tags)
  }

  /** When this window started waiting for each view it shows "Reading…" for (reading() in kit/panel.ts says so
   * plainly once it has waited a while). Kept by the window: another profile's window starts its own clock. */
  private waits = new Map<string, number>()

  /** What a part of the window keeps for as long as this window lasts, made the first time it's asked for: another
   * profile's window starts afresh (the drawer's clock, a double click's first press). */
  private kept = new Map<string, unknown>()
  keep<T>(name: string, make: () => T): T {
    if (!this.kept.has(name)) this.kept.set(name, make())
    return this.kept.get(name) as T
  }

  /** The window has gone (another profile's took its place): what it had started does nothing more. */
  closed = false

  /** When this window began waiting for `view`: the first frame that asked. */
  waiting(view: string, frame: Frame): number {
    let at = this.waits.get(view)
    if (at === undefined || frame.time < at) this.waits.set(view, (at = frame.time))
    return at
  }

  /** Called whenever the state changes: the window draws again. */
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  set(patch: Partial<DashState>) {
    Object.assign(this, patch)
    for (const l of this.listeners) l()
  }

  setTab(tab: string) {
    if (!(TABS as readonly string[]).includes(tab)) return
    this.set({ tab: tab as Tab })
    this.bridge.send("tab_opened", tab)
  }

  /** Put the tabs in this order along the top, and keep it (keep: false while a tab is being dragged, until it's let
   * go): every ReelForge window shows it, on every profile. */
  setOrder(order: Tab[], keep = true) {
    this.set({ order })
    if (keep) this.bridge.send("set_tab_order", order)
  }

  /** The default order along the top (Overview first, Settings and Updates last), as the Python side has it. */
  get defaultOrder(): Tab[] {
    return tabOrder(this.init.default_order)
  }

  toggleDrawer(open = !this.drawer) {
    // The keyboard goes into the drawer with the same key that opens it: an Enter straight after n is the drawer's
    // (Close, until the list is there), never the tab's under it. (Moved a moment later, it sorted the Videos table.)
    const f = this.frame
    if (open && !this.drawer && f) {
      this.drawerBack = f.focused.startsWith("notes") ? null : f.focused // (not a closing drawer's own)
      giveFocus(f, "notes-list")
    }
    // ... and comes back with the key that closes it
    if (!open && this.drawer && f?.focused.startsWith("notes")) {
      if (this.drawerBack) f.focused = this.drawerBack
      f.redraw()
    }
    this.set({ drawer: open })
    if (open) this.bridge.send("drawer_opened")
  }

  /** Connect a platform with the @handle typed for it: what's wrong with it shows under its box. */
  async connect(key: string, typed: string) {
    const error = await this.bridge.ask<string | null>("connect", key, typed)
    this.set({ handles: { ...this.handles, [key]: typed }, handleErrors: { ...this.handleErrors, [key]: error ?? "" } })
  }

  /** Frame a card or account panel in yellow for a few seconds (one at a time). */
  pick(id: string) {
    if (this.pickTimer) clearTimeout(this.pickTimer)
    this.set({ picked: id })
    this.pickTimer = setTimeout(() => this.set({ picked: null }), 4000)
  }

  /** The window is going (another profile's takes its place): nothing of its own is left to fire. */
  close() {
    this.closed = true
    if (this.pickTimer) clearTimeout(this.pickTimer)
    this.pickTimer = null
  }

  /** The highlighted video on the tab you're looking at ("<platform>|<post id>"). */
  highlighted(): string | null {
    return this.tab === "overview" ? this.top : this.tab === "videos" ? this.video : this.tab === "compare" ? this.compareRow : null
  }

  /** The profile button's menu: every profile, with what you can do from there. */
  openProfiles() {
    void this.openDialog("profiles", this.bridge.call("profiles_menu"))
  }

  /** Show another profile (the menu's rows), on the tab that's open now. */
  showProfile(key: string) {
    this.set({ dialog: null })
    if (key !== this.init.profile.key) this.nav.profile(key, this.tab)
  }

  /** Open a dialog on what the Python side says about it. Nothing to say (it has said why in a pop-up): no dialog. A
   * call that failed is a pop-up too, never a silent nothing. */
  async openDialog(
    kind:
      | "log"
      | "remove"
      | "episode"
      | "signup"
      | "disconnect"
      | "logout"
      | "handle_change"
      | "post"
      | "api_post"
      | "profiles"
      | "delete_profile"
      | "factory_reset"
      | "uninstall"
      | "move_folder",
    call: Promise<any>,
  ) {
    const was = this.dialog // (a menu's row opens the next dialog from inside it)
    let data
    try {
      data = await call
    } catch (e) {
      return this.bridge.failed(e)
    }
    if (data && !this.closed && this.dialog === was) this.set({ dialog: { kind, data } as Dialog }) // (not over one opened or closed meanwhile)
  }

  /** Post…: the question before a post, with each platform's exact text as the form has it now. only: Post again on a
   * platform's row, which asks about that platform alone. */
  openPost(only?: string[]): Promise<void> {
    const { caption, tags } = this
    return this.openDialog(
      "post",
      this.bridge.call<PostInfo | null>("post_info", caption, tags).then((info) => (info ? { info, caption, tags, only } : null)),
    )
  }

  /** The question before a post through YouTube's API, with exactly what would be sent for the form as it is now.
   * Nothing is uploaded until its yes. */
  openApiPost(): Promise<void> {
    const { caption, tags } = this
    return this.openDialog(
      "api_post",
      this.bridge.call<YouTubeApiInfo | null>("youtube_api_info", caption, tags).then((info) => (info ? { info, caption, tags } : null)),
    )
  }

  /** A button on a platform's posting row. Posting again asks first, since the video is already up there, and so
   * does a post through YouTube's API (post_api, and post_api_again for a video that is up): one press on a row
   * never uploads. Connect API opens the connection's dialog and connects from there, so that the dialog says what
   * Google's page is waiting for (the Python side's own row action says it in pop-ups, which piled up over the
   * rows). A window that can't hand a post to the extension (it isn't listening for it) says why instead, with by
   * hand beside it, as Post… does: Post again and Try again would start something that is called off at once. Try
   * again on a post that went through the API would be an upload on one press, so it is the question too (the
   * Python side offers no such button, and the question asks it about the form and the choices as they are now). */
  postAction(row: PostingRow, action: string) {
    if (action === "post_api" || action === "post_api_again" || (action === "retry" && row.via === "api")) return void this.openApiPost()
    if (action === "connect_api") return this.set({ dialog: { kind: "youtube_api", connect: true } })
    const ext = this.bridge.view<ExtensionView>("extension")
    const handsOver = action === "post_again" || action === "retry"
    if (handsOver && ext && ext.state !== "off" && ext.problem) return this.set({ dialog: { kind: "extension", from: "post" } })
    if (action === "post_again") return void this.openPost([row.key])
    this.bridge.send("post_action", row.job ?? row.key, action)
  }

  /** What a chip or a chart key does when clicked. */
  run = (action: Action) => {
    const [name, ...args] = action
    const b = this.bridge
    switch (name) {
      case "tab":
        return this.setTab(String(args[0]))
      case "open_post":
        return b.send("open_post", this.highlighted())
      case "fix_episode":
        return void this.openDialog("episode", b.call("fix_episode", this.highlighted()))
      case "remove_picked":
        return void this.openDialog("remove", b.call("remove_menu", null))
      case "gmail":
        return void this.openDialog("signup", b.call("signup_guide", "gmail"))
      case "disconnect":
        return void this.openDialog("disconnect", b.call("disconnect_info", args[0]))
      case "extension":
        return this.set({ dialog: { kind: "extension" } })
      case "youtube_api":
        return this.set({ dialog: { kind: "youtube_api" } })
      case "close_drawer":
        return this.toggleDrawer(false)
      case "refresh":
        return b.send("refresh", false)
      case "help":
        return this.set({ dialog: { kind: "help" } })
      case "profiles":
        return this.openProfiles()
      case "quit":
        return this.quit(0)
      default:
        return b.send(name, ...args)
    }
  }
}
