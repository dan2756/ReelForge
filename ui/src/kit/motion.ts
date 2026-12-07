// Things move, briefly: the numbers on the Overview's tiles count up, the charts grow in, the tab you open slides in,
// the drawer slides in from the right, dialogs fade in. Each is a number moving toward its target, kept by a name, and
// asked where it is once a frame: while one moves, tui keeps drawing; once they all rest, it stops.
// REELFORGE_MOTION=0 puts everything where it's going at once.

import { createTransition, easeOut, type Easing, type Frame, type Transition } from "tui"

export const MOTION = process.env.REELFORGE_MOTION !== "0"

// at: the frame's clock when it was last asked (a clock that went back is another window's: it starts afresh)
const moving = new Map<string, { t: Transition; key: unknown; seen: number; at: number }>()
let generation = 0

/** Call once a frame, first: what wasn't asked for in the last frame is forgotten. */
export function motionFrame() {
  generation++
  if (moving.size > 400) for (const [name, m] of moving) if (m.seen < generation - 2) moving.delete(name)
}

/** A number gliding to `target` over `ms` (named, so it's the same one every frame). It starts at `from`, or at its
 * target when no `from` is given. */
export function tween(frame: Frame, name: string, target: number, { from, ms = 600, easing = easeOut }: { from?: number; ms?: number; easing?: Easing } = {}): number {
  if (!MOTION || !Number.isFinite(target)) return target
  let m = moving.get(name)
  if (!m || frame.time < m.at) {
    m = { t: createTransition(from ?? target, { duration: ms, easing }), key: undefined, seen: generation, at: frame.time }
    moving.set(name, m)
  }
  m.seen = generation
  m.at = frame.time
  if (m.t.target !== target) m.t.to(target)
  return m.t.update(frame)
}

/** How far along something is, 0 to 1, since `key` last changed (a new range on a chart starts it again). */
export function progress(frame: Frame, name: string, key: unknown, ms = 600, easing: Easing = easeOut): number {
  if (!MOTION) return 1
  let m = moving.get(name)
  if (!m || frame.time < m.at) {
    m = { t: createTransition(0, { duration: ms, easing }), key, seen: generation, at: frame.time }
    m.t.to(1)
    moving.set(name, m)
  } else if (m.key !== key) {
    m.key = key
    m.t.set(0)
    m.t.to(1)
  }
  m.seen = generation
  m.at = frame.time
  return m.t.update(frame)
}

/** A new window's things move in again (its tiles count up, its charts grow in), from the start. */
export function resetMotion() {
  moving.clear()
}

/** The redraw each window (its frame) has asked for, and when it's due. */
const wakes = new WeakMap<Frame, { timer: ReturnType<typeof setTimeout>; due: number }>()

/** Asks for one redraw `ms` from now (or sooner, if one is already due sooner): what changes at a moment, or a few
 * times a second, without keeping the window drawing 60 times a second. */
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

/** Drop a window's pending redraw (it's closing). */
export function cancelRedraw(frame: Frame) {
  const pending = wakes.get(frame)
  if (pending) clearTimeout(pending.timer)
  wakes.delete(frame)
}
