// Surfaces: a panel (a step lighter than the window, no box drawn round it), a dialog over everything, the pop-ups in
// the corner (they slide in and fade out), and a little Markdown (release notes and the review in first-time setup).

import { TextAttributes, type Renderable, type ScrollBoxRenderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/react"
import { forwardRef, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { FocusScope, ScopeContext, useFocusManager, useTheme } from "../lib/focus"
import { lines, parseStyle, plain, wrappedRows, type Segs } from "../lib/styled"
import { mix, PICKED } from "../theme"
import { useProgress, useTween } from "./Motion"

export interface PanelProps {
  children?: ReactNode
  /** The panel's name, bold at its top left. */
  title?: string
  titleColor?: string
  /** Beside the title, quieter: a number or a hint. */
  sub?: ReactNode
  /** At the right end of the title row: a chip, a range picker. */
  right?: ReactNode
  /** Lit along its left edge for a few seconds: what a clicked notification is about. */
  picked?: boolean
  width?: number | "auto" | `${number}%`
  height?: number | "auto" | `${number}%`
  flexGrow?: number
  flexShrink?: number
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  marginTop?: number
  marginRight?: number
  marginBottom?: number
  marginLeft?: number
  paddingX?: number
  paddingTop?: number
  paddingBottom?: number
  gap?: number
  bg?: string
  id?: string
  onRef?: (r: Renderable | null) => void
}

/** A panel: a block of the surface colour, its title on its first row. The left edge is always there (in the panel's
 * own colour), so lighting it for a clicked notification moves nothing. */
export function Panel(p: PanelProps) {
  const theme = useTheme()
  const bg = p.bg ?? theme.surface
  const glow = useTween(p.picked ? 1 : 0, { ms: p.picked ? 180 : 900, ease: "outQuad" })
  const pad = p.paddingX ?? 2
  return (
    <box
      id={p.id}
      ref={p.onRef}
      border={["left"]}
      borderStyle="heavy"
      borderColor={mix(bg, PICKED, glow)}
      flexDirection="column"
      width={p.width}
      height={p.height}
      flexGrow={p.flexGrow}
      flexBasis={p.flexGrow ? 0 : undefined}
      flexShrink={p.flexShrink ?? 1}
      minWidth={p.minWidth ?? 0}
      maxWidth={p.maxWidth}
      minHeight={p.minHeight}
      maxHeight={p.maxHeight}
      marginTop={p.marginTop}
      marginRight={p.marginRight}
      marginBottom={p.marginBottom}
      marginLeft={p.marginLeft}
      paddingLeft={Math.max(pad - 1, 0)}
      paddingRight={pad}
      paddingTop={p.paddingTop ?? 1}
      paddingBottom={p.paddingBottom ?? 0}
      gap={p.gap}
      backgroundColor={bg}
      overflow="hidden"
    >
      {p.title || p.right ? <PanelHead title={p.title} titleColor={p.titleColor} sub={p.sub} right={p.right} /> : null}
      {p.children}
    </box>
  )
}

/** A title row: the name, something quieter beside it, and what goes at the right end. */
export function PanelHead({ title, titleColor, sub, right }: { title?: string; titleColor?: string; sub?: ReactNode; right?: ReactNode }) {
  const theme = useTheme()
  return (
    <box flexDirection="row" height={1} flexShrink={0} marginBottom={1}>
      {title ? (
        <text fg={titleColor ?? theme.text} attributes={TextAttributes.BOLD} wrapMode="none" flexShrink={0}>
          {title}
        </text>
      ) : null}
      <box flexGrow={1} flexShrink={1} minWidth={0} paddingLeft={title ? 2 : 0} overflow="hidden">
        {sub}
      </box>
      {right ? (
        <box flexShrink={0} paddingLeft={1} flexDirection="row">
          {right}
        </box>
      ) : null}
    </box>
  )
}

/** A dialog in the middle of the window, over everything else (which dims). Tab stays inside it. */
export function Modal({
  name,
  title,
  width = 100,
  children,
}: {
  name: string
  title: string
  width?: number
  children: ReactNode
}) {
  const theme = useTheme()
  const shown = useProgress(name, { ms: 160 })
  // Nine tenths of the window's rows, as a whole number. As "90%" it is 21.6 rows in a window 24 rows tall, and what
  // is inside was laid out on the fraction: one row was drawn over another (Uninstall's Keep them switch under the
  // sentence above it). Rounded up, so no dialog has less room than it had.
  const tallest = Math.ceil(useTerminalDimensions().height * 0.9)
  return (
    <box
      position="absolute"
      left={0}
      top={0}
      width="100%"
      height="100%"
      zIndex={50}
      backgroundColor={theme.bg + Math.round(0x40 + 0x80 * shown).toString(16).padStart(2, "0")}
      alignItems="center"
      justifyContent="center"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <FocusScope name={name}>
        <box
          border
          borderStyle="rounded"
          borderColor={mix(theme.border, "#ffffff", 0.08)}
          backgroundColor={theme.surface}
          flexDirection="column"
          width={width}
          maxWidth="95%"
          maxHeight={tallest}
          paddingLeft={3}
          paddingRight={3}
          paddingTop={1}
          paddingBottom={1}
        >
          <text fg={theme.text} attributes={TextAttributes.BOLD} marginBottom={1} flexShrink={0}>
            {title}
          </text>
          {children}
        </box>
      </FocusScope>
    </box>
  )
}

/** A dialog's width inside its border and padding (Modal), in a window this wide. */
export const modalRoom = (width: number, windowWidth: number) => Math.min(width, Math.floor(windowWidth * 0.95)) - 8

/** What a dialog says: lines of styled text, each wrapping to the dialog's width, in a scrolling area exactly as tall
 * as they are. In a window too short for all of the dialog they scroll and its buttons stay in view. (Left to shrink
 * instead, the lines were drawn over each other: "Which video is this?" in a window 24 rows tall.) width: the
 * dialog's, as given to Modal. */
export function Note({ segs, width = 100 }: { segs: Segs; width?: number }) {
  const room = modalRoom(width, useTerminalDimensions().width) - 1 // a column kept free beside the scrollbar
  const rows = lines(segs)
  return (
    <Scroll maxHeight={rows.reduce((n, l) => n + wrappedRows(plain(l), room), 0)} flexShrink={1} scrollY>
      <box flexDirection="column" flexShrink={0} paddingRight={1}>
        {rows.map((l, i) => (
          <box key={i} flexDirection="row" flexShrink={0}>
            <Wrapped segs={l.length ? l : [[" ", ""]]} />
          </box>
        ))}
      </box>
    </Scroll>
  )
}

/** A dialog's buttons, the same in every dialog: at its foot, at the right, the way out first (Cancel, Close, Back:
 * the one that has the keyboard where the other one can't be undone) and the button that does what the dialog is for
 * last. */
export function DialogButtons({ children }: { children: ReactNode }) {
  return (
    <box flexDirection="row" justifyContent="flex-end" height={1} marginTop={2} flexShrink={0} gap={1}>
      {children}
    </box>
  )
}

// ---------------------------------------------------------------- pop-ups

export interface Toast {
  id: number
  title: string
  body: string
  severity: "information" | "warning" | "error"
  until: number
  leaving: boolean
}

const FADE_MS = 280

class Toasts {
  list: Toast[] = []
  private next = 1
  private listeners = new Set<() => void>()
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  get = () => this.list
  add(t: { title?: string; body?: string; severity?: string; timeout?: number }) {
    const severity = (["warning", "error"].includes(t.severity ?? "") ? t.severity : "information") as Toast["severity"]
    const ms = (t.timeout ?? 5) * 1000
    const toast: Toast = { id: this.next++, title: t.title ?? "", body: t.body ?? "", severity, until: Date.now() + ms, leaving: false }
    // The same pop-up again while it still shows (a button pressed three times) takes its place: one, not a stack.
    const same = (o: Toast) => o.title === toast.title && o.body === toast.body && o.severity === severity
    this.list = [...this.list.filter((o) => !same(o)), toast].slice(-6)
    this.changed()
    setTimeout(() => this.leave(toast.id), Math.max(ms - FADE_MS, 0))
  }
  /** Fade it out, then let it go. */
  leave(id: number) {
    if (!this.list.some((t) => t.id === id && !t.leaving)) return
    this.list = this.list.map((t) => (t.id === id ? { ...t, leaving: true } : t))
    this.changed()
    setTimeout(() => this.drop(id), FADE_MS)
  }
  drop(id: number) {
    this.list = this.list.filter((t) => t.id !== id)
    this.changed()
  }
  /** Let them all go at once (a test's next window starts without the last one's). */
  clear() {
    this.list = []
    this.changed()
  }
  private changed() {
    for (const l of this.listeners) l()
  }
}

export const toasts = new Toasts()

/** The pop-ups in the bottom-right corner (each goes after its time, or when clicked). The stack takes every click in
 * its corner, so the row between two pop-ups is the upper one's, in the window's colour: nothing under the stack
 * shows through looking clickable. */
export function ToastStack() {
  const list = useSyncExternalStore(toasts.subscribe, toasts.get)
  if (!list.length) return null
  return (
    <box position="absolute" right={2} bottom={2} width={54} zIndex={80} flexDirection="column">
      {list.map((t, i) => (
        <ToastCard key={t.id} toast={t} last={i === list.length - 1} />
      ))}
    </box>
  )
}

function ToastCard({ toast: t, last }: { toast: Toast; last: boolean }) {
  const theme = useTheme()
  const shown = useTween(t.leaving ? 0 : 1, { from: 0, ms: t.leaving ? FADE_MS : 220, ease: "outQuad" })
  const color = t.severity === "error" ? theme.bad : t.severity === "warning" ? theme.warn : theme.focus
  const bg = mix(theme.bg, mix(theme.surface, "#ffffff", 0.05), shown)
  return (
    <box flexDirection="column" flexShrink={0} onMouseDown={() => toasts.leave(t.id)}>
      <box flexDirection="row" backgroundColor={bg} marginLeft={Math.round((1 - shown) * 6)}>
        <box width={1} backgroundColor={mix(theme.bg, color, shown)} />
        <box flexDirection="column" flexGrow={1} paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1}>
          {t.title ? (
            <text fg={mix(theme.bg, color === theme.focus ? theme.text : color, shown)} attributes={TextAttributes.BOLD} wrapMode="word">
              {t.title}
            </text>
          ) : null}
          <text fg={mix(theme.bg, theme.muted, shown)} wrapMode="word">
            {t.body}
          </text>
        </box>
      </box>
      {last ? null : <box height={1} backgroundColor={theme.bg} />}
    </box>
  )
}

// ---------------------------------------------------------------- markdown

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
    row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"))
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

/** Markdown, simply: headings, bullets (each wrapping under its own text), paragraphs, code blocks, tables as a list,
 * and the inline styles above. `spaced` puts a blank line between top-level items (release notes: easier to scan). */
export function Markdown({ text, heading, spaced }: { text: string; heading?: string; spaced?: boolean }) {
  const theme = useTheme()
  const code = `${mix(theme.text, theme.warn, 0.35)} on ${theme.panel}`
  const all = mdBlocks(text)
  return (
    <box flexDirection="column" flexShrink={0} paddingRight={1}>
      {all.map((b, i) => {
        const prev = all[i - 1]
        if (spaced && b.kind === "item" && !b.depth && prev?.kind === "item")
          return [<box key={`${i}-gap`} height={1} flexShrink={0} />, item(b, i)]
        return b.kind === "item" ? item(b, i) : block(b, i)
      })}
    </box>
  )

  function item(b: Extract<MdBlock, { kind: "item" }>, i: number) {
    return (
      <box key={i} flexDirection="row" paddingLeft={b.depth * 2} flexShrink={0}>
        <text fg={theme.faint} width={b.mark.length + 1} flexShrink={0}>
          {b.mark + " "}
        </text>
        <Wrapped segs={inline(b.text, theme.text, code)} />
      </box>
    )
  }

  function block(b: Exclude<MdBlock, { kind: "item" }>, i: number) {
    if (b.kind === "gap") return <box key={i} height={1} flexShrink={0} />
    if (b.kind === "code")
      return (
        <box key={i} flexDirection="column" backgroundColor={theme.panel} paddingLeft={2} paddingTop={1} paddingBottom={1} flexShrink={0}>
          {b.lines.map((l, j) => (
            <text key={j} fg={theme.muted} wrapMode="char">
              {l || " "}
            </text>
          ))}
        </box>
      )
    // In a row, so a paragraph wraps to the width and never grows downwards (the empty gap the notes used to have).
    const style = b.kind === "heading" ? `bold ${b.level <= 2 ? (heading ?? theme.text) : theme.text}` : theme.text
    return (
      <box key={i} flexDirection="row" flexShrink={0}>
        <Wrapped segs={inline(b.text, style, code)} />
      </box>
    )
  }
}

/** Styled text that wraps at spaces to its width. width: the columns it has, where whoever draws it has measured
 * them. Inside a scrolling area a text keeps the width it was first laid out with, which is from before the
 * scrollbar showed and a column or two more than it has: a line that filled that width lost its last letter at the
 * area's edge. Given its width, it wraps to that. */
export function Wrapped({ segs, flexGrow = 1, width }: { segs: Segs; flexGrow?: number; width?: number }) {
  const theme = useTheme()
  return (
    <text fg={theme.text} wrapMode="word" width={width || undefined} flexGrow={width ? 0 : flexGrow} flexShrink={width ? 0 : 1}>
      {segs.map((s, i) => {
        const st = parseStyle(s[1])
        return (
          <span key={i} fg={st.fg} bg={st.bg} attributes={st.attributes || undefined}>
            {s[0]}
          </span>
        )
      })}
    </text>
  )
}

/** How long a view may take before Reading says something is wrong (a test shortens it). */
export const READING = { lateMs: 10_000 }

/** What a tab shows until its view arrives from the Python side: one quiet line saying what is being read (never an
 * empty table or a chart with nothing in it, which read as "you have none"). A view that still hasn't come after ten
 * seconds isn't coming by itself: the Python side tripped over making it, and said so in a pop-up that has gone by
 * now. The line then says that it is taking too long, and what to do. inside: in a panel or the drawer, which have
 * their own space round it (by itself it sits where a tab's first panel would). stats: what's being read comes with
 * the stats, so r (which reads them again) is the thing to try; on the others it isn't, and the line doesn't say so.
 * again: what asks for this one again, where that isn't opening its tab again (the drawer's list). */
export function Reading({ what, inside, stats = true, again }: { what: string; inside?: boolean; stats?: boolean; again?: string }) {
  const theme = useTheme()
  const [late, setLate] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLate(true), READING.lateMs)
    return () => clearTimeout(t)
  }, [])
  return (
    <box flexDirection="column" marginTop={inside ? 0 : 1} paddingLeft={inside ? 0 : 1} paddingRight={1} flexShrink={0}>
      <text fg={theme.muted} wrapMode="none">{`Reading ${what}…`}</text>
      {late ? (
        <text fg={theme.warn} wrapMode="word">
          {`This is taking longer than it should. ${again ?? (stats ? "Press r to read again, or open another tab and come back." : "Open another tab and come back.")} If it stays like this, close ReelForge and run: reelforge doctor`}
        </text>
      ) : null}
    </box>
  )
}

/** Measure the width a box gets (for things drawn to fit it). */
export function useWidth(initial = 0): [number, (this: Renderable) => void] {
  const [width, setWidth] = useState(initial)
  return [
    width,
    function (this: Renderable) {
      setWidth(this.width)
    },
  ]
}

/** A tick every `ms` milliseconds while `on` (a spinner, a sliding progress bar). */
export function useTick(on: boolean, ms = 120): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setTick((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [on, ms])
  return tick
}

/** A scrolling area, with a thin scrollbar in the window's colours: the mouse wheel scrolls it, Tab brings the control
 * it lands on into view, and Page Up and Page Down scroll it from the keyboard (lib/focus.tsx). */
export const Scroll = forwardRef<
  ScrollBoxRenderable,
  {
    children?: ReactNode
    flexGrow?: number
    flexShrink?: number
    height?: number
    maxHeight?: number
    scrollX?: boolean
    scrollY?: boolean
  }
>(function Scroll(p, ref) {
  const theme = useTheme()
  const fm = useFocusManager()
  const scope = useContext(ScopeContext)
  const own = useRef<ScrollBoxRenderable | null>(null)
  useEffect(() => (own.current ? fm.addScroll(own.current, scope) : undefined), [fm, scope])
  const bar = { trackOptions: { foregroundColor: mix(theme.bg, theme.muted, 0.35), backgroundColor: mix(theme.bg, theme.surface, 0.5) } }
  return (
    <scrollbox
      ref={(node: ScrollBoxRenderable | null) => {
        own.current = node
        if (typeof ref === "function") ref(node)
        else if (ref) ref.current = node
      }}
      flexGrow={p.flexGrow}
      flexShrink={p.flexShrink ?? 1}
      height={p.height}
      maxHeight={p.maxHeight}
      scrollX={p.scrollX ?? false}
      scrollY={p.scrollY ?? true}
      focusable={false}
      verticalScrollbarOptions={bar}
      horizontalScrollbarOptions={bar}
    >
      {p.children}
    </scrollbox>
  )
})
