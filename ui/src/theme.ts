// ReelForge's colours. The window is black, with panels a step lighter whose corners are cut a pixel, white and greys
// for everything that's the app's own, and a few accents that each mean one thing: the platforms' own colours (TikTok
// cyan, YouTube red, Instagram purple, X white), green and red for up and down, amber for the marks where a video went
// up and for what's under way, and the forge's red-to-ember gradient on the few buttons that do the main thing.
// First-time setup shares these colours, with the logo's red.

export interface Theme {
  bg: string // the screen
  surface: string // panels and tiles, the drawer, dialogs
  panel: string // code blocks and other insets
  raised: string // what's under the mouse or picked: a chip, a highlighted row
  border: string // hairlines
  text: string
  muted: string
  faint: string // labels, axes, times
  primary: string // the main button (one colour, where a gradient can't go)
  primaryText: string // text on the main button
  accent: [string, string] // the main button's gradient
  button: string // other buttons
  buttonText: string
  good: string
  warn: string
  bad: string
  info: string
  cursor: string // a list's or table's highlighted row while it has the keyboard
  cursorIdle: string // the same row while something else has it
  chip: string
  input: string // a text field's background
  inputFocus: string
  focus: string // the edge that says what has the keyboard
  overlay: string // dialogs, menus and pop-ups, over everything else
}

/** The forge: the logo's red into ember. */
export const EMBER: [string, string] = ["#e8213a", "#ff7a33"]

export const DASH: Theme = {
  bg: "#000000",
  surface: "#0a0a0a",
  panel: "#141414",
  raised: "#1f1f1f",
  border: "#262626",
  text: "#ededed",
  muted: "#a1a1a1",
  faint: "#7a7a7a", // 4.6:1 on a panel: an axis or a label reads
  primary: "#e8213a",
  primaryText: "#ffffff",
  accent: EMBER,
  button: "#1f1f1f",
  buttonText: "#ededed",
  good: "#62c073",
  warn: "#ffb224",
  bad: "#ff6166",
  info: "#52a8ff",
  cursor: "#262626",
  cursorIdle: "#171717",
  chip: "#1f1f1f",
  input: "#141414",
  inputFocus: "#1a1a1a",
  focus: "#ffffff",
  overlay: "#121212",
}

/** First-time setup: the window's own black, the logo's red on its main buttons and the step you're on. */
export const SETUP: Theme = { ...DASH }

export const PICKED = "#ffb224" // the edge round what a clicked notification is about
export const BELL = "#ededed"
export const MARK = "#ffb224"
export const TYPICAL = "#ffb224"
export const WHITE = "#ffffff"
export const BLUE = "#52a8ff"
export const TEAL = "#0ac7b4"

/** The platforms' own colours (the Python side has its own idea of YouTube's red: see RESTYLE). */
export const PLATFORM: Record<string, string> = {
  tiktok: "#25f4ee",
  youtube: "#ff4d5e",
  instagram: "#b46cff",
  x: "#ededed",
}

/** The Python side's colours (dashboard/view.py, its platforms, notifications and chips), as this window draws them.
 * Its views carry colours inside styled text; every message from it passes through restyle(), so the contract stays as
 * it is and the window keeps one palette. */
const RESTYLE: Record<string, string> = {
  "#ff4040": PLATFORM.youtube!, // YouTube
  "#3dff9a": DASH.good,
  "#ff4d5e": DASH.bad,
  "#8b93a1": DASH.muted,
  "#c9d1d9": DASH.text,
  "#1c222b": DASH.raised, // a chip
  "#1f5c45": "#2e2e2e", // the chosen chip (24H of 24H 48H 7D 30D)
  "#4a515c": DASH.faint,
  "#5c6370": DASH.faint,
  "#3a4049": "#3a3a3a",
  "#0a0c0f": DASH.bg,
  "#ffcc33": MARK,
  "#7aa2f7": BLUE, // an update
  "#ff8a3d": "#ff8a3d", // taking off
}

const HEX = /#[0-9a-fA-F]{6}\b/g

/** A colour (or a style with colours in it) in this window's palette. */
export function tone(text: string): string {
  return text.indexOf("#") < 0 ? text : text.replace(HEX, (h) => RESTYLE[h.toLowerCase()] ?? h)
}

/** JSON.parse's reviver for messages from the Python side: every colour in them in this window's palette. */
export function restyle(_key: string, value: unknown): unknown {
  return typeof value === "string" && value.length <= 64 && value.indexOf("#") >= 0 ? tone(value) : value
}

/** Mix two #rrggbb colours: amount 0 is a, 1 is b. */
export function mix(a: string, b: string, amount: number): string {
  return hex(mixRgb(rgbOf(a), rgbOf(b), amount))
}

/** A colour along a list of stops, t from 0 to 1. */
export function along(stops: readonly string[], t: number): string {
  if (stops.length === 1) return stops[0]!
  const x = Math.min(Math.max(t, 0), 1) * (stops.length - 1)
  const i = Math.min(Math.floor(x), stops.length - 2)
  return mix(stops[i]!, stops[i + 1]!, x - i)
}

/** #rrggbb as one number, 0xrrggbb (what the pixel pictures work in). */
export function rgbOf(color: string): number {
  return parseInt(color.slice(1, 7), 16) || 0
}

/** 0xrrggbb as #rrggbb. */
export function hex(color: number): `#${string}` {
  return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`
}

/** Mix two 0xrrggbb colours: share 0 is from, 1 is to. */
export function mixRgb(from: number, to: number, share: number): number {
  const s = share <= 0 ? 0 : share >= 1 ? 1 : share
  const r = (from >> 16) & 255
  const g = (from >> 8) & 255
  const b = from & 255
  return (
    (Math.round(r + (((to >> 16) & 255) - r) * s) << 16) |
    (Math.round(g + (((to >> 8) & 255) - g) * s) << 8) |
    Math.round(b + ((to & 255) - b) * s)
  )
}
