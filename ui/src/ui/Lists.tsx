// A table (header, rows of cells, one highlighted row) and a list of options (each one or more lines). Both scroll
// with the mouse wheel, keep the highlighted one in view, and take the arrow keys while they have the keyboard: Enter
// (or a click on the highlighted one) picks it, a click on a table's header sorts by that column.

import type { KeyEvent, MouseEvent, Renderable } from "@opentui/core"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useFocus, useTheme } from "../lib/focus"
import { pad, segsLen, type Segs } from "../lib/styled"
import { mix } from "../theme"
import { Cells } from "./Cells"
import { Line } from "./Line"

export interface Column {
  key: string
  label: Segs
  width: number
  right: boolean
}

export interface Row {
  key: string | null
  cells: Segs[]
}

export interface TableData {
  columns: Column[]
  rows: Row[]
  /** What to say under the headings while there are no rows: what goes here, and what to do to get one. */
  empty?: string
}

/** A thin one-column scrollbar: `visible` of `total` lines shown, from `offset`. */
function Scrollbar({ total, visible, offset, height }: { total: number; visible: number; offset: number; height: number }) {
  const theme = useTheme()
  if (total <= visible || height <= 0) return null
  const size = Math.max(1, Math.round((visible / total) * height))
  const start = Math.min(height - size, Math.round((offset / Math.max(total - visible, 1)) * (height - size)))
  const grid = Array.from({ length: height }, (_, y) => [
    y >= start && y < start + size ? { ch: "┃", fg: mix(theme.surface, theme.muted, 0.55), bg: null } : { ch: "│", fg: mix(theme.surface, theme.border, 0.8), bg: null },
  ])
  return <Cells grid={grid} width={1} height={height} />
}

/** The row under the mouse, a highlighted row with or without the keyboard, and every other one on a striped table. */
function rowBg(theme: ReturnType<typeof useTheme>, here: boolean, focused: boolean, hover: boolean, stripe: boolean): string | undefined {
  if (here) return focused ? theme.cursor : theme.cursorIdle
  if (hover) return mix(theme.surface, "#ffffff", 0.035)
  if (stripe) return mix(theme.surface, "#ffffff", 0.015)
  return undefined
}

/** The highlighted row's edge: lit while its list has the keyboard. */
function edge(theme: ReturnType<typeof useTheme>, here: boolean, focused: boolean, bg: string | undefined): Segs[number] {
  return here ? ["▌", focused ? theme.focus : theme.faint] : [" ", bg ? `on ${bg}` : ""]
}

function move(key: KeyEvent, index: number, count: number, page: number): number | null {
  switch (key.name) {
    case "up":
      return Math.max(index - 1, 0)
    case "down":
      return Math.min(index + 1, count - 1)
    case "pageup":
      return Math.max(index - page, 0)
    case "pagedown":
      return Math.min(index + page, count - 1)
    case "home":
      return 0
    case "end":
      return count - 1
  }
  return null
}

function isEnter(key: KeyEvent): boolean {
  return key.name === "return" || key.name === "enter"
}

export interface TableProps {
  id: string
  data: TableData | undefined
  selected?: string | null
  onSelect?: (key: string | null) => void
  onActivate?: (key: string) => void
  onSort?: (column: string) => void
  zebra?: boolean
  /** Rows tall (the header comes on top); otherwise it takes the room it's given. */
  rowsShown?: number
  flexGrow?: number
  /** Show the highlighted row even while the table doesn't have the keyboard. */
  cursor?: boolean
  /** The column that takes the room left over (by default the title, so more of each title shows). */
  stretch?: string
}

const NARROWEST = 24 // columns the stretching column keeps in a table too narrow for all of its columns

/** A column as drawn: `at` is where its cells are in each row. */
export interface Placed extends Column {
  at: number
}

const SORTED = /[▲▼]/ // a heading the table is sorted by carries its arrow

/** The columns, the stretching one widened to take whatever room the others leave. Each is at least as wide as its
 * heading (else the ▼ of the one it's sorted by fell off the end). In a table too narrow for them all the stretching
 * one gives way instead, down to NARROWEST columns, and if they still don't fit, whole columns after it go from the
 * right (never the one it's sorted by), so the table's edge never cuts a number or a heading in half. (The ones
 * before it say what a row is, a video's file name: those stay.) */
export function stretched(columns: Column[], width: number, key: string, hold?: string | null): Placed[] {
  const used = (cols: Placed[]) => cols.reduce((n, c) => n + c.width + 2, 0) + 1 // 1: the scrollbar
  const fitTo = (cols: Placed[]): Placed[] => {
    const extra = width - used(cols)
    return cols.map((c) => (c.key === key ? { ...c, width: extra > 0 ? c.width + extra : Math.max(c.width + extra, Math.min(c.width, NARROWEST)) } : c))
  }
  let keep: Placed[] = columns.map((c, at) => ({ ...c, at, width: Math.max(c.width, segsLen(c.label)) }))
  if (!width) return keep
  let out = fitTo(keep)
  const from = keep.findIndex((c) => c.key === key)
  for (let i = keep.length - 1; from >= 0 && i > from && used(out) > width; i--) {
    const c = keep[i]!
    if (c.key === hold || SORTED.test(c.label.map((x) => x[0]).join(""))) continue // (hold: the heading the keyboard is on)
    keep = keep.filter((x) => x !== c)
    out = fitTo(keep)
  }
  return out
}

export function Table(props: TableProps) {
  const theme = useTheme()
  const [tableWidth, setTableWidth] = useState(0)
  const all = props.data?.columns ?? []
  const rows = props.data?.rows ?? []
  const keys = rows.map((r) => r.key)
  const index = props.selected ? keys.indexOf(props.selected) : -1
  const [offset, setOffset] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const [height, setHeight] = useState(props.rowsShown ?? 0)
  const shown = Math.max((props.rowsShown ?? height) - 0, 1)
  const select = (i: number) => {
    const key = rows[i]?.key ?? null
    if (key !== null) props.onSelect?.(key)
  }
  // A table with nothing to pick, or nothing in it, is no stop for Tab: the keyboard would sit on it and do nothing.
  const idle = !rows.length || (!props.onSelect && !props.onActivate)
  const { ref, focused, focus } = useFocus(props.id, {
    disabled: idle,
    onKey: (key) => {
      if (isEnter(key) && index >= 0 && props.selected) {
        props.onActivate?.(props.selected)
        return true
      }
      const next = move(key, Math.max(index, 0), rows.length, Math.max(shown - 1, 1))
      if (next === null || !rows.length) return false
      select(next)
      return true
    },
  })
  // The keyboard arrives (Tab) on a table with no row highlighted yet: its first row is, so it shows where it is.
  useEffect(() => {
    if (focused && index < 0) select(rows.findIndex((r) => r.key !== null))
  }, [focused])
  // keep the highlighted row in view (once the table knows its height: before that every row but the first looks
  // out of view, and a table drawn again would scroll its highlighted row up to the top)
  const view = useRef({ offset, shown })
  view.current = { offset, shown }
  const measured = Boolean(props.rowsShown ?? height)
  useEffect(() => {
    if (index < 0 || !measured) return
    const { offset: o, shown: s } = view.current
    if (index < o) setOffset(index)
    else if (index >= o + s) setOffset(index - s + 1)
  }, [index, measured])
  // ... and when the table gets shorter under it: a line of badges comes in below the table for the video a Page
  // Down highlighted, or the window is made smaller. A highlighted row that was in view stays in view. (One the
  // wheel had scrolled away from is left where it is.)
  const before = useRef(shown)
  useEffect(() => {
    const was = before.current
    before.current = shown
    if (index < 0 || !measured || shown >= was) return
    const o = view.current.offset
    if (index >= o && index < o + was && index >= o + shown) setOffset(index - shown + 1)
  }, [shown])
  useEffect(() => {
    const most = Math.max(rows.length - shown, 0)
    if (offset > most) setOffset(most)
  }, [rows.length, shown, offset])

  // The headings are a stop for Tab of their own on a table that sorts, just before its rows: Left and Right pick one
  // (every column, the ones a narrow table leaves out too: the one picked shows in place of another), Enter sorts by it.
  const sortable = all.filter((c) => c.key && c.label.length).map((c) => c.key)
  const [sortKey, setSortKey] = useState<string | null>(null)
  const sortedKey = all.find((c) => SORTED.test(c.label.map((x) => x[0]).join("")))?.key
  const pickKey = sortKey && sortable.includes(sortKey) ? sortKey : sortedKey && sortable.includes(sortedKey) ? sortedKey : (sortable[0] ?? null)
  const sorting = useFocus(`${props.id}-sort`, {
    before: props.id,
    disabled: !props.onSort || !rows.length || !sortable.length,
    onKey: (key) => {
      const k = pickKey ? sortable.indexOf(pickKey) : -1
      if (key.name === "left" || key.name === "right") {
        const next = sortable[Math.min(Math.max(k + (key.name === "left" ? -1 : 1), 0), sortable.length - 1)]
        if (next !== undefined) setSortKey(next)
        return true
      }
      if ((isEnter(key) || key.name === "space") && pickKey) {
        props.onSort?.(pickKey)
        key.preventDefault()
        return true
      }
      return false
    },
  })
  // (leaving the headings forgets the pick: coming back starts on the column it's sorted by)
  useEffect(() => {
    if (!sorting.focused) setSortKey(null)
  }, [sorting.focused])
  const columns = stretched(all, tableWidth, props.stretch ?? "title", sorting.focused ? pickKey : null)
  const widths = columns.map((c) => c.width + 2)
  const header: Segs = columns.flatMap((c, i) => {
    const label = pad(c.label, c.width, c.right)
    const picked = sorting.focused && c.key === pickKey
    return [[" ", ""], ...(picked ? label.map((x): Segs[number] => [x[0], `bold underline ${theme.focus} on ${theme.raised}`]) : label), [" ", ""]] as Segs
  })
  const clickHeader = function (this: Renderable, e: MouseEvent) {
    if (!props.onSort) return
    let x = e.x - this.x
    for (let i = 0; i < columns.length; i++) {
      if (x < widths[i]!) {
        if (columns[i]!.key && columns[i]!.label.length) props.onSort(columns[i]!.key)
        return
      }
      x -= widths[i]!
    }
  }
  const visible = rows.slice(offset, offset + shown)
  return (
    <box
      ref={ref}
      flexDirection="column"
      flexGrow={props.rowsShown ? 0 : (props.flexGrow ?? 1)}
      flexShrink={props.rowsShown ? 0 : 1}
      height={props.rowsShown ? props.rowsShown + 1 : undefined}
      minHeight={2}
      onSizeChange={function (this: Renderable) {
        setTableWidth(this.width)
      }}
      onMouseDown={() => !idle && focus()}
      onMouseScroll={(e) => {
        const d = e.scroll?.direction === "up" ? -3 : e.scroll?.direction === "down" ? 3 : 0
        setOffset((o) => Math.min(Math.max(o + d, 0), Math.max(rows.length - shown, 0)))
      }}
    >
      <box ref={sorting.ref} height={1} flexShrink={0} onMouseDown={clickHeader}>
        <Line segs={header} base={theme.faint} />
      </box>
      <box
        flexDirection="row"
        flexGrow={1}
        onSizeChange={function (this: Renderable) {
          if (!props.rowsShown) setHeight(this.height)
        }}
      >
        <box flexDirection="column" flexGrow={1}>
          {!rows.length && props.data?.empty ? (
            <box flexDirection="row" paddingLeft={1} paddingRight={1} flexShrink={0}>
              <text fg={theme.muted} wrapMode="word" flexGrow={1} flexShrink={1}>
                {props.data.empty}
              </text>
            </box>
          ) : null}
          {visible.map((row, i) => {
            const at = offset + i
            const here = at === index && (focused || props.cursor !== false)
            const bg = rowBg(theme, here, focused, hover === at && row.key !== null, Boolean(props.zebra) && at % 2 === 1)
            const cells: Segs = columns.flatMap((c, j) => [j ? [" ", ""] : edge(theme, here, focused, bg), ...pad(row.cells[c.at] ?? [], c.width, c.right), [" ", ""]] as Segs)
            return (
              <box
                key={`${row.key ?? "row"}-${at}`}
                height={1}
                backgroundColor={bg}
                onMouseOver={() => setHover(at)}
                onMouseOut={() => setHover((h) => (h === at ? null : h))}
                onMouseDown={(e) => {
                  if (e.button !== 0 || row.key === null) return
                  if (row.key === props.selected) props.onActivate?.(row.key)
                  else props.onSelect?.(row.key)
                }}
              >
                <Line segs={cells} bg={bg} />
              </box>
            )
          })}
        </box>
        <Scrollbar total={rows.length} visible={shown} offset={offset} height={shown} />
      </box>
    </box>
  )
}

export interface Option {
  id: string
  lines: Segs[]
  disabled?: boolean
}

export interface OptionListProps {
  id: string
  items: Option[]
  selected?: string | null
  onSelect?: (id: string) => void
  onActivate?: (id: string) => void
  /** One click on an option opens it (a notification); otherwise the first click highlights it and a second opens. */
  clickOpens?: boolean
  onMenu?: (id: string) => void
  /** Drawn at the right of each option, in the middle of its height (a notification's ×). */
  aside?: (item: Option, lines: number) => ReactNode
  flexGrow?: number
  /** A blank line after each option. */
  spaced?: boolean
  bg?: string
  onDelete?: (id: string) => void
  /** Height in lines, when it shouldn't take all the room it's given. */
  maxLines?: number
  /** No row backgrounds: only the lit edge marks the highlighted one. */
  flat?: boolean
  empty?: ReactNode
  /** It has the keyboard as soon as it shows (a dialog's list). */
  autoFocus?: boolean
  /** The stop Tab reaches right after this list, when rows alone would put the list in the middle of it (focus.tsx). */
  before?: string
}

export function OptionList(props: OptionListProps) {
  const theme = useTheme()
  const items = props.items
  const index = props.selected ? items.findIndex((it) => it.id === props.selected) : -1
  const [hoverItem, setHoverItem] = useState<number | null>(null)
  const [offset, setOffset] = useState(0)
  const [height, setHeight] = useState(props.maxLines ?? 0)
  const tall = (it: Option) => it.lines.length + (props.spaced ? 1 : 0)
  const fits = (from: number) => {
    let n = 0
    let used = 0
    for (let i = from; i < items.length; i++) {
      used += tall(items[i]!)
      if (used > height && n > 0) break
      n++
    }
    return n
  }
  const shown = Math.max(fits(offset), 1)
  const pick = (i: number) => {
    const it = items[i]
    if (it && !it.disabled) props.onSelect?.(it.id)
  }
  const { ref, focused, focus } = useFocus(props.id, {
    disabled: !items.length, // (an empty list is no stop for Tab)
    autoFocus: props.autoFocus,
    before: props.before,
    onKey: (key) => {
      if (isEnter(key) && props.selected) {
        props.onActivate?.(props.selected)
        return true
      }
      if ((key.name === "delete" || key.name === "backspace") && props.selected && props.onDelete) { // (a Mac's delete is backspace)
        props.onDelete(props.selected)
        return true
      }
      const next = move(key, Math.max(index, 0), items.length, Math.max(shown - 1, 1))
      if (next === null || !items.length) return false
      pick(next)
      return true
    },
  })
  useEffect(() => {
    if (index < 0) return
    if (index < offset) setOffset(index)
    else if (index >= offset + shown) {
      let o = offset
      while (o < index && index >= o + fits(o)) o++
      setOffset(o)
    }
  }, [index, height])
  useEffect(() => {
    if (offset >= items.length && items.length) setOffset(Math.max(items.length - 1, 0))
  }, [items.length, offset])
  const totalLines = items.reduce((n, it) => n + tall(it), 0)
  const linesBefore = items.slice(0, offset).reduce((n, it) => n + tall(it), 0)
  const visible = items.slice(offset, offset + shown)
  return (
    <box
      ref={ref}
      flexDirection="row"
      flexGrow={props.maxLines ? 0 : (props.flexGrow ?? 1)}
      height={props.maxLines ? Math.min(props.maxLines, Math.max(totalLines, 1)) : undefined}
      flexShrink={1}
      backgroundColor={props.bg}
      onMouseDown={() => focus()}
      onMouseScroll={(e) => {
        const d = e.scroll?.direction === "up" ? -1 : e.scroll?.direction === "down" ? 1 : 0
        const next = Math.min(Math.max(offset + d, 0), Math.max(items.length - 1, 0))
        // While the list itself has further to go, the wheel is its own: a page it sits in stays where it is.
        if (next !== offset && totalLines > height) e.stopPropagation()
        setOffset(next)
      }}
      onSizeChange={function (this: Renderable) {
        setHeight(this.height)
      }}
    >
      <box flexDirection="column" flexGrow={1}>
        {!items.length && props.empty}
        {visible.map((it, i) => {
          const at = offset + i
          const here = at === index
          const bg = props.flat ? undefined : rowBg(theme, here, focused, hoverItem === at && !it.disabled, false)
          return (
            <box
              key={it.id}
              flexDirection="column"
              flexShrink={0}
              onMouseOver={() => setHoverItem(at)}
              onMouseOut={() => setHoverItem((h) => (h === at ? null : h))}
              onMouseDown={(e) => {
                if (it.disabled) return
                if (e.button === 2) {
                  pick(at)
                  props.onMenu?.(it.id)
                  return
                }
                if (e.button !== 0) return
                if (it.id !== props.selected) pick(at)
                if (it.id === props.selected || props.clickOpens) props.onActivate?.(it.id)
              }}
            >
              <box flexDirection="row" backgroundColor={bg}>
                <box width={2} flexShrink={0}>
                  <text fg={here ? (focused ? theme.focus : theme.faint) : undefined} wrapMode="none">
                    {here ? Array(it.lines.length).fill("▌").join("\n") : ""}
                  </text>
                </box>
                <box flexDirection="column" flexGrow={1} minWidth={0}>
                  {it.lines.map((line, j) => (
                    <Line key={j} segs={line} />
                  ))}
                </box>
                {props.aside?.(it, it.lines.length)}
              </box>
              {props.spaced ? <box height={1} /> : null}
            </box>
          )
        })}
      </box>
      <Scrollbar total={totalLines} visible={height} offset={linesBefore} height={height} />
    </box>
  )
}
