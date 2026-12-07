// ReelForge's mascot: the anvil with eyes (assets/mascot), drawn a pixel at a time into the window's picture, two to a
// cell, on whatever is behind him. He winks hello on first-time setup, hammers while something downloads, thinks while
// the health check runs, hops when it's done, frowns when it failed, glances at each step of the channel's questions,
// and snoozes where there's nothing yet. mascot-frames.ts is the generated frame data, copied as it is
// (assets/mascot/source/generate.py makes it).
//
// He moves by the frame's clock, and asks for one redraw each time his picture changes (about 5-10 a second), never
// for the 60 a second an animation gets: a window that shows him can stay open for hours. Once he isn't drawn, he
// asks for nothing. The pictures of the window (scripts/shots.ts, REELFORGE_MASCOT_STILL=1) hold each one on its best
// frame, and so does REELFORGE_MOTION=0, for anyone who'd rather he kept still.

import type { Frame, Rect } from "tui"
import { rgbOf } from "../theme.ts"
import { clip } from "./clip.ts"
import { ANIMATIONS, CHARS, FRAMES, MASCOT_HEIGHT, MASCOT_WIDTH, PALETTE, ROWS, type MascotAnimation } from "./mascot-frames.ts"
import { picture } from "./pixels.ts"

export { ANIMATIONS, type MascotAnimation } from "./mascot-frames.ts"

/** "canvas": every animation the same size (43 x 18 cells), so switching never moves anything; "animation": only
 * what the animation draws on (the anvil alone for idle, look and wink: 35 x 11). */
export type MascotFit = "canvas" | "animation"

/** Every animation's name, in the order the GIFs are listed. */
export const MASCOT_ANIMATIONS = Object.keys(ANIMATIONS) as MascotAnimation[]

const FULL = { x: 0, y: 0, width: MASCOT_WIDTH, height: MASCOT_HEIGHT }

// The frames decoded once: one palette index per pixel, 0 meaning transparent.
const PIXELS = FRAMES.map((rowIds) => {
  const px = new Uint8Array(MASCOT_WIDTH * MASCOT_HEIGHT)
  rowIds.forEach((id, y) => {
    const row = ROWS[id]!
    for (let x = 0; x < MASCOT_WIDTH; x++) if (row[x] !== ".") px[y * MASCOT_WIDTH + x] = CHARS.indexOf(row[x]!) + 1
  })
  return px
})
const COLORS = [0, ...PALETTE.map((c) => rgbOf(c))]

/** His size in cells for an animation (rows: two pixels each). */
export function mascotSize(animation: MascotAnimation = "idle", fit: MascotFit = "canvas"): { width: number; height: number } {
  const b = fit === "animation" ? ANIMATIONS[animation].bounds : FULL
  return { width: b.width, height: Math.ceil(b.height / 2) }
}

/** His size in cells with room for everything he does (the hammer, the hop, the Zzz): 43 x 18, the same for every
 * animation, so switching never moves anything. */
export const MASCOT = mascotSize("idle")
/** Just the anvil, for the animations that stay inside it (idle, look, wink): 35 x 11. */
export const MASCOT_BODY = mascotSize("idle", "animation")

/** The frame each animation is held on: the hammer coming down, the top of the hop, the wink. */
export const POSE: Record<MascotAnimation, number> = {
  idle: 0,
  look: 2,
  forge: 3,
  think: 3,
  success: 5,
  error: 2,
  sleep: 0,
  heat: 4,
  wink: 4,
}

/** Held still: for pictures, or when he should be (read each time, so a script can set it after importing this). */
export const still = () => Boolean(process.env.REELFORGE_MASCOT_STILL) || process.env.REELFORGE_MOTION === "0"

export interface MascotOptions {
  /** What he does over and over. */
  animation: MascotAnimation
  /** What he does once first (a wink hello, a hop when it's done). */
  once?: MascotAnimation
  /** A new cue plays `once` again: the channel's questions glance round at each new step. */
  cue?: string | number
  fit?: MascotFit
}

/** What shows `elapsed` ms after he started: `once` played through, then `animation` looped. The animation, its frame
 * (an index into its frames) and the ms until the next one. */
export function mascotAt(o: MascotOptions, elapsed: number): { animation: MascotAnimation; index: number; next: number } {
  let t = Math.max(0, elapsed)
  if (o.once) {
    const intro = ANIMATIONS[o.once]
    const total = intro.durations.reduce((a, b) => a + b, 0)
    if (t < total) return { animation: o.once, ...within(intro.durations, t) }
    t -= total
  }
  const loop = ANIMATIONS[o.animation]
  const total = loop.durations.reduce((a, b) => a + b, 0)
  return { animation: o.animation, ...within(loop.durations, t % total) }
}

function within(durations: readonly number[], t: number): { index: number; next: number } {
  let at = 0
  for (let i = 0; i < durations.length; i++) {
    at += durations[i]!
    if (t < at) return { index: i, next: at - t }
  }
  return { index: durations.length - 1, next: durations[durations.length - 1]! }
}

interface Playing {
  key: string
  start: number
  /** The frame (frame.generation) he was last drawn in: not drawn in the one before, he starts over. */
  seen: number
}
const playing = new Map<string, Playing>()

/** Draws the mascot with his top left at a cell, `id` keeping his place in what he's playing. Transparent pixels show
 * what's behind him in the picture (the window's black, a panel), and cells he doesn't touch keep what's drawn there.
 * Returns his rect. */
export function mascot(frame: Frame, id: string, x: number, y: number, o: MascotOptions): Rect {
  const fit = o.fit ?? "canvas"
  const size = mascotSize(o.animation, fit)
  const rect = { x, y, columns: size.width, rows: size.height }
  const shown = clip.cut(rect)
  if (!shown) {
    playing.delete(id)
    return rect
  }
  let animation: MascotAnimation
  let index: number
  if (still()) {
    animation = o.once ?? o.animation
    index = POSE[animation]
  } else {
    const key = `${o.once ?? ""}|${o.cue ?? 0}|${o.animation}`
    let p = playing.get(id)
    if (!p || p.key !== key || frame.generation > p.seen + 1) playing.set(id, (p = { key, start: frame.time, seen: 0 }))
    p.seen = frame.generation
    const at = mascotAt(o, frame.time - p.start)
    animation = at.animation
    index = at.index
    redrawIn(frame, at.next)
  }
  paint(frame, x, y, animation, index, fit)
  return rect
}

/** One frame of an animation into the picture, then the cells he's in written to the screen. */
function paint(frame: Frame, x: number, y: number, animation: MascotAnimation, index: number, fit: MascotFit) {
  const anim = ANIMATIONS[animation]
  const px = PIXELS[anim.frames[index]!]!
  const b = fit === "animation" ? anim.bounds : FULL
  const rows = Math.ceil(b.height / 2)
  for (let row = 0; row < rows; row++) {
    let run = -1
    for (let column = 0; column <= b.width; column++) {
      let any = false
      if (column < b.width)
        for (let half = 0; half < 2; half++) {
          const py = b.y + row * 2 + half
          if (py >= b.y + b.height) continue
          const c = px[py * MASCOT_WIDTH + b.x + column]!
          if (!c) continue
          any = true
          picture.block(x + column, (y + row) * 2 + half, x + column + 1, (y + row) * 2 + half + 1, COLORS[c]!)
        }
      // the cells he's in, a run at a time: the ones beside him keep what's drawn there
      if (any && run < 0) run = column
      if (!any && run >= 0) {
        picture.flush(frame, { x: x + run, y: y + row, columns: column - run, rows: 1 })
        run = -1
      }
    }
  }
}

/** The redraw each window (its frame) has asked for, and when it's due. */
const wakes = new WeakMap<Frame, { timer: ReturnType<typeof setTimeout>; due: number }>()

/** Asks for one redraw `ms` from now (or sooner, if one is already due sooner): what moves at a few frames a second
 * without keeping the window drawing 60 a second. */
export function redrawIn(frame: Frame, ms: number) {
  const at = performance.now() + Math.max(16, ms)
  const pending = wakes.get(frame)
  if (pending && pending.due <= at) return
  if (pending) clearTimeout(pending.timer)
  const timer = setTimeout(() => {
    wakes.delete(frame)
    frame.redraw()
  }, at - performance.now())
  wakes.set(frame, { timer, due: at })
}

/** Where there's nothing yet: the mascot asleep in the middle of `rect`, over what it says, when the space has room
 * for him and two more rows. Returns the rect left for what it says: under him (to be centred, like him), or all of
 * `rect` when he doesn't fit. */
export function asleep(frame: Frame, id: string, rect: Rect): { text: Rect; shown: boolean } {
  if (rect.columns < MASCOT.width || rect.rows < MASCOT.height + 2) return { text: rect, shown: false }
  // a whole number of rows down: centring by half a row would draw what it says over his feet
  const top = rect.y + Math.floor((rect.rows - MASCOT.height - 2) / 2)
  mascot(frame, id, rect.x + Math.floor((rect.columns - MASCOT.width) / 2), top, { animation: "sleep" })
  const y = top + MASCOT.height
  return { text: { x: rect.x, y, columns: rect.columns, rows: rect.y + rect.rows - y }, shown: true }
}
