// A little Markdown, as lines of styled text a width wide (the FAQ's answers, release notes), and styled text wrapped
// at its spaces: what a panel or a dialog draws one line a row with segs().

import { cellLen, charWidth, type Seg, type Segs } from "../lib/styled.ts"
import { DASH, mix } from "../theme.ts"

/** Inline Markdown in a line: **bold**, `code`, _italic_, [links](url) and <links> (shown as their text), nested
 * (a link inside bold stays bold), and \* style escapes. */
export function inline(text: string, base: string, code: string): Segs {
  const out: Segs = []
  const re = /(\*\*(.+?)\*\*|`([^`]+)`|(?<![\w\\])_([^_]+)_(?![\w])|\[([^\]]+)\]\([^)\s]+\)|<(https?:\/\/[^>\s]+)>)/g
  let last = 0
  const plain = (t: string) => {
    if (t) out.push([t.replace(/\\([\\`*_[\]()#|<>-])/g, "$1"), base])
  }
  for (const m of text.matchAll(re)) {
    plain(text.slice(last, m.index))
    if (m[2] !== undefined) out.push(...inline(m[2], `bold ${base}`, code))
    else if (m[3] !== undefined) out.push([m[3], code])
    else if (m[4] !== undefined) out.push(...inline(m[4], `italic ${base}`, code))
    else if (m[5] !== undefined) out.push(...inline(m[5], `underline ${base}`, code))
    else out.push([m[6]!, `underline ${base}`])
    last = m.index! + m[0].length
  }
  plain(text.slice(last))
  return out
}

export type MdBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "item"; depth: number; mark: string; text: string }
  | { kind: "para"; text: string }
  | { kind: "code"; lines: string[] }
  | { kind: "gap" }

/** Markdown as blocks: a list item's wrapped lines join it (so it wraps as one), a table's rows become items (its
 * first column in bold), and blank lines and rules become one gap, never at the start or the end. */
export function mdBlocks(text: string): MdBlock[] {
  const out: MdBlock[] = []
  const indents: number[] = [] // the open lists' indents, outermost first
  let fence: string[] | null = null
  let blank = true
  const gap = () => {
    if (out.length && out.at(-1)!.kind !== "gap") out.push({ kind: "gap" })
  }
  const cells = (row: string) =>
    row
      .trim()
      .replace(/^\|/, "")
      .replace(/(?<!\\)\|$/, "")
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replace(/\\\|/g, "|"))
  for (const raw of (text ?? "").replace(/\r/g, "").split("\n")) {
    if (fence) {
      if (raw.trim().startsWith("```")) {
        out.push({ kind: "code", lines: fence })
        fence = null
      } else fence.push(raw)
      continue
    }
    const line = raw.trimEnd()
    const last = out.at(-1)
    const bullet = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)
    if (!line.trim()) {
      blank = true
      continue
    }
    if (line.trim().startsWith("```")) {
      if (blank) gap()
      fence = []
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      gap()
      indents.length = 0
    } else if (/^#{1,6}\s/.test(line)) {
      gap()
      out.push({ kind: "heading", level: line.match(/^#+/)![0].length, text: line.replace(/^#+\s*/, "").replace(/\s#+$/, "") })
      indents.length = 0
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      if (blank) gap()
      const row = cells(line)
      if (row.every((c) => /^:?-+:?$/.test(c))) {
        if (last?.kind === "item") out.pop() // the row above was the table's header
      } else {
        const [first = "", ...rest] = row.filter((c) => c)
        out.push({ kind: "item", depth: 0, mark: "•", text: rest.length ? `**${first.replace(/\*\*/g, "")}**: ${rest.join(" · ")}` : first })
      }
      indents.length = 0
    } else if (bullet) {
      if (blank && last?.kind !== "item") gap()
      const indent = bullet[1]!.length
      while (indents.length && indents.at(-1)! > indent) indents.pop()
      if (!indents.length || indents.at(-1)! < indent) indents.push(indent)
      const depth = indents.length - 1
      const mark = /^\d/.test(bullet[2]!) ? bullet[2]!.replace(")", ".") : depth ? "◦" : "•"
      out.push({ kind: "item", depth, mark, text: bullet[3]! })
    } else if (!blank && (last?.kind === "item" || last?.kind === "para")) {
      last.text += " " + line.trim() // a wrapped line goes on with its item or paragraph
    } else if (blank && last?.kind === "item" && /^\s{2,}/.test(line)) {
      last.text += " " + line.trim() // a later paragraph of the same item
    } else {
      gap()
      out.push({ kind: "para", text: line.trim() })
      indents.length = 0
    }
    blank = false
  }
  if (fence) out.push({ kind: "code", lines: fence })
  while (out.at(-1)?.kind === "gap") out.pop()
  return out
}

export interface MarkdownOptions {
  /** The colour of a heading of level 1 or 2 (the text colour unless given). */
  heading?: string
  /** A blank line between top-level items (release notes: easier to scan). */
  spaced?: boolean
}

/** Markdown as lines of styled text `width` columns wide: headings, bullets (each wrapping under its own text),
 * paragraphs, code blocks on the inset colour, tables as a list, and the inline styles above. */
export function markdownLines(text: string, width: number, o: MarkdownOptions = {}): Segs[] {
  const code = `${mix(DASH.text, DASH.warn, 0.35)} on ${DASH.panel}`
  const out: Segs[] = []
  const all = mdBlocks(text)
  all.forEach((b, i) => {
    const prev = all[i - 1]
    if (b.kind === "gap") return void out.push([])
    if (b.kind === "item") {
      if (o.spaced && !b.depth && prev?.kind === "item") out.push([])
      const lead = " ".repeat(b.depth * 2)
      const mark = `${b.mark} `
      const hang = cellLen(lead + mark)
      wrapSegs(inline(b.text, DASH.text, code), width - hang).forEach((line, k) => {
        out.push([[k ? " ".repeat(hang) : lead + mark, k ? "" : DASH.faint], ...line])
      })
      return
    }
    if (b.kind === "code") {
      const fill = `${DASH.muted} on ${DASH.panel}`
      const room = Math.max(1, width - 2)
      out.push([[" ".repeat(width), fill]])
      for (const l of b.lines)
        for (const piece of chunks(l || " ", room)) out.push([["  " + piece + " ".repeat(Math.max(0, room - cellLen(piece))), fill]])
      out.push([[" ".repeat(width), fill]])
      return
    }
    const style = b.kind === "heading" ? `bold ${b.level <= 2 ? (o.heading ?? DASH.text) : DASH.text}` : DASH.text
    out.push(...wrapSegs(inline(b.text, style, code), width))
  })
  return out
}

/** A text in pieces of at most `width` columns (a code block's long line). */
function chunks(text: string, width: number): string[] {
  const out: string[] = []
  let line = ""
  let used = 0
  for (const ch of text) {
    const w = charWidth(ch)
    if (used + w > width && line) {
      out.push(line)
      line = ""
      used = 0
    }
    line += ch
    used += w
  }
  out.push(line)
  return out
}

/** One line of styled text wrapped at its spaces to `width` columns, each piece keeping its styles and actions (a
 * word longer than a line is broken inside it, after a / or \ if it's a path). The spaces it starts with stay, on its
 * first line. */
export function wrapSegs(line: Segs, width: number): Segs[] {
  const room = Math.max(1, width)
  // one entry a character, with its segment's style and action
  const chars: { ch: string; w: number; seg: Seg }[] = []
  for (const s of line) for (const ch of s[0]) chars.push({ ch, w: charWidth(ch), seg: s })
  const rows: (typeof chars)[] = []
  let row: typeof chars = []
  let used = 0
  let i = 0
  const lead = chars.findIndex((c) => c.ch !== " ")
  while (i < chars.length) {
    // the next word, and the spaces before it
    let j = i
    while (j < chars.length && chars[j]!.ch === " ") j++
    let k = j
    while (k < chars.length && chars[k]!.ch !== " ") k++
    const spaces = chars.slice(i, j)
    const word = chars.slice(j, k)
    const keepSpaces = row.length > 0 || i < Math.max(lead, 0) || lead < 0
    const before = keepSpaces ? spaces.reduce((n, c) => n + c.w, 0) : 0
    const wordW = word.reduce((n, c) => n + c.w, 0)
    if (row.length && used + before + wordW > room) {
      rows.push(row)
      row = []
      used = 0
    } else if (keepSpaces) {
      row.push(...spaces)
      used += before
    }
    let start = row.length // where this word starts on the row
    for (const c of word) {
      if (used + c.w > room && row.length) {
        // a path breaks after its last / or \ on the row, not inside a folder's name (when what moves still fits)
        let cut = row.length
        for (let n = row.length - 1; n > start; n--)
          if (row[n - 1]!.ch === "/" || row[n - 1]!.ch === "\\") {
            cut = n
            break
          }
        let moved = row.splice(cut)
        let movedW = moved.reduce((n, m) => n + m.w, 0)
        if (movedW + c.w > room) {
          row.push(...moved)
          moved = []
          movedW = 0
        }
        rows.push(row)
        row = moved
        used = movedW
        start = 0
      }
      row.push(c)
      used += c.w
    }
    i = k
  }
  rows.push(row)
  return rows.map((r) => {
    const out: Segs = []
    let from: Seg | null = null // the segment the last piece came from: its next characters join that piece
    for (const c of r) {
      if (from === c.seg) out.at(-1)![0] += c.ch
      else out.push(c.seg[2] ? [c.ch, c.seg[1], c.seg[2]] : [c.ch, c.seg[1]])
      from = c.seg
    }
    return out
  })
}

/** Styled text, with its newlines, wrapped to `width`: one list of segments a row. */
export function wrapStyled(list: Segs | undefined, width: number): Segs[] {
  const out: Segs[] = []
  let current: Segs = []
  const flush = () => {
    out.push(...wrapSegs(current, width))
    current = []
  }
  for (const s of list ?? []) {
    s[0].split("\n").forEach((piece, i) => {
      if (i) flush()
      if (piece) current.push(s[2] ? [piece, s[1], s[2]] : [piece, s[1]])
    })
  }
  flush()
  return out
}
