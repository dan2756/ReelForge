// Styled text as the Python side sends it (dashboard/view.py): segments of [text, style] or [text, style, action].
// A style is a few words: bold, dim, italic, underline, strike, a text colour, and "on" a background colour.

import { widthOf, type StyleInput } from "tui"

export type Action = [string, ...unknown[]]
export type Seg = [string, string?, Action?]
export type Segs = Seg[]
export type Parts = [Segs, number][]

type Mutable<T> = { -readonly [K in keyof T]: T[K] }
type HexColor = `#${string}`

const cache = new Map<string, StyleInput>()

/** A style as the Python side writes it ("bold #ededed on #1f1f1f"), as tui draws it. */
export function parseStyle(style: string | undefined): StyleInput {
  const key = style ?? ""
  const hit = cache.get(key)
  if (hit) return hit
  const out: Mutable<StyleInput> = {}
  const words = key.split(/\s+/).filter(Boolean)
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    if (w === "on") {
      const bg = words[++i]
      if (bg?.startsWith("#")) out.bg = bg.slice(0, 7) as HexColor
    } else if (w === "bold") out.bold = true
    else if (w === "dim") out.dim = true
    else if (w === "italic") out.italic = true
    else if (w === "underline") out.underline = true
    else if (w === "strike") out.strikethrough = true
    else if (w.startsWith("#")) out.fg = w.slice(0, 7) as HexColor
  }
  cache.set(key, out)
  return out
}

/** Terminal columns a string takes: wide characters (CJK, most emoji) take two. */
export function cellLen(text: string): number {
  return widthOf(text)
}

export function charWidth(ch: string): number {
  return widthOf(ch)
}

export function plain(segs: Segs | undefined): string {
  return (segs ?? []).map((s) => s[0]).join("")
}

export function segsLen(segs: Segs | undefined): number {
  return cellLen(plain(segs))
}

/** Segments split at their newlines: one list of segments per line. */
export function lines(segs: Segs | undefined): Segs[] {
  const out: Segs[] = [[]]
  for (const seg of segs ?? []) {
    const pieces = seg[0].split("\n")
    pieces.forEach((piece, i) => {
      if (i) out.push([])
      if (piece) out[out.length - 1]!.push([piece, seg[1], seg[2]])
    })
  }
  return out
}

/** The first `width` columns of the segments (nothing is wrapped). */
export function truncate(segs: Segs, width: number): Segs {
  const out: Segs = []
  let room = Math.max(width, 0)
  for (const seg of segs) {
    if (room <= 0) break
    const n = cellLen(seg[0])
    if (n <= room) {
      out.push(seg)
      room -= n
      continue
    }
    let text = ""
    for (const ch of seg[0]) {
      const w = charWidth(ch)
      if (w > room) break
      text += ch
      room -= w
    }
    out.push([text, seg[1], seg[2]])
    break
  }
  return out
}

/** Rows a text takes when it's wrapped at its spaces to `width` columns (a word wider than that breaks inside). For
 * giving a scrolling area the height of what's in it: by itself it takes all the height it can get. The spaces an
 * indented line starts with are drawn, so they take room too: left out, a dialog's line that only just wrapped was
 * counted a row short, and the dialog's last row went under its scrollbar. */
export function wrappedRows(text: string, width: number): number {
  const room = Math.max(width, 1)
  const body = text.trimStart()
  let rows = 1
  let used = cellLen(text) - cellLen(body)
  let words = 0 // on this row so far
  for (const word of body.split(" ")) {
    const n = cellLen(word)
    if (words && used + 1 + n > room) {
      rows++
      used = 0
      words = 0
    }
    used += (words ? 1 : 0) + n
    words++
    while (used > room) {
      rows++
      used -= room
    }
  }
  return rows
}

/** Pad the segments with spaces to `width` columns. Words too long for it end in "…" where they're cut (a title cut
 * mid-word with nothing to say so read as a mistake); a number on the right is only ever cut, never given one. */
export function pad(segs: Segs, width: number, right = false): Segs {
  const n = segsLen(segs)
  if (n > width && !right && width > 1) {
    const cut = truncate(segs, width - 1)
    const last = cut.at(-1)
    const tail = (last?.[0] ?? "").trimEnd()
    const out: Segs = [...cut.slice(0, -1), ...(tail ? [(last?.[2] ? [tail, last[1] ?? "", last[2]] : [tail, last?.[1] ?? ""]) as Seg] : []), ["…", last?.[1] ?? segs[0]?.[1] ?? ""]]
    return pad(out, width)
  }
  if (n >= width) return truncate(segs, width)
  const space: Seg = [" ".repeat(width - n), ""]
  return right ? [space, ...segs] : [...segs, space]
}

/** The segment (and its action) at column x, if any. */
export function segAt(segs: Segs, x: number): Seg | undefined {
  let col = 0
  for (const seg of segs) {
    const n = cellLen(seg[0])
    if (x >= col && x < col + n) return seg
    col += n
  }
  return undefined
}

export function seg(text: string, style = "", action?: Action): Seg {
  return action ? [text, style, action] : [text, style]
}
