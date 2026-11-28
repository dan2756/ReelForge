// Styled text from the Python side: a line whose chips and keys can be clicked, several lines, and parts fitted to
// the width they get.

import { TextAttributes, type Renderable, type TextRenderable } from "@opentui/core"
import { createContext, useContext, useEffect, useState, type ReactNode, type Ref } from "react"
import { fit, fitRows } from "../lib/fit"
import { useFocus, useTheme } from "../lib/focus"
import { cellLen, lines, parseStyle, segsLen, truncate, type Action, type Parts, type Segs } from "../lib/styled"
import { mix } from "../theme"

/** What clicking a chip or a key does: the app runs the action (DashState.run, in dashboard/state.tsx). */
export const ActionContext = createContext<(action: Action) => void>(() => {})

export function useAction() {
  return useContext(ActionContext)
}

interface LineProps {
  segs: Segs | undefined
  /** The style for segments that have none. */
  base?: string
  width?: number | "auto" | `${number}%`
  flexGrow?: number
  flexShrink?: number
  bg?: string
  /** A stop for Tab, under this id, when the line has chips: the arrows pick one, Enter or Space presses it. */
  focus?: string
}

/** One line of styled text; a segment with an action is a button. Text with no colour of its own (a heading the
 * Python side sends as just "bold", a table's cell) is the window's text colour: left to the renderer it came out
 * a whiter white than every heading the window draws itself. */
export function Line(props: LineProps) {
  return props.focus ? <KeyedLine {...props} focus={props.focus} /> : <Drawn {...props} />
}

/** A line of chips the keyboard reaches: Tab gives it the keyboard, Left and Right move between its chips, Enter or
 * Space presses the one picked, as a click would. The chosen chip (filled, with nothing to do: 7D of a chart's ranges)
 * is one of them, and where the keyboard starts; pressing it does nothing, and a chip just pressed, which is the
 * chosen one now, keeps the keyboard rather than handing it to the next. */
function KeyedLine(props: LineProps & { focus: string }) {
  const run = useAction()
  const list = props.segs ?? []
  const chosen = (s: Segs[number]) => !s[2] && /(^| )on #/.test(s[1] ?? "") && Boolean(s[0].trim())
  const chips = list.flatMap((s, i) => (s[2] || chosen(s) ? [i] : []))
  const [at, setAt] = useState<number | null>(null)
  const start = chips.find((i) => chosen(list[i]!)) ?? chips[0]
  const here = at !== null && chips.includes(at) ? at : start
  const { ref, focused } = useFocus(props.focus, {
    disabled: !list.some((s) => s[2]),
    onKey: (key) => {
      const k = here === undefined ? -1 : chips.indexOf(here)
      if (key.name === "left" || key.name === "right") {
        const next = chips[Math.min(Math.max(k + (key.name === "left" ? -1 : 1), 0), chips.length - 1)]
        if (next !== undefined) setAt(next)
        return true
      }
      if (key.name === "return" || key.name === "enter" || key.name === "space") {
        const action = here === undefined ? undefined : list[here]![2]
        if (action) {
          setAt(here!) // (the chips around it stay where they are, so it's still this one once it's chosen)
          run(action)
        }
        key.preventDefault()
        return true
      }
      return false
    },
  })
  // leaving the line forgets the pick: coming back (after a click changed the chosen chip, say) starts on the chosen one
  useEffect(() => {
    if (!focused) setAt(null)
  }, [focused])
  return <Drawn {...props} pick={focused ? (here ?? null) : null} nodeRef={ref as unknown as Ref<TextRenderable>} />
}

function Drawn({ segs, base, width, flexGrow, flexShrink, bg, pick = null, nodeRef }: LineProps & { pick?: number | null; nodeRef?: Ref<TextRenderable> }) {
  const run = useAction()
  const theme = useTheme()
  const [hover, setHover] = useState<number | null>(null)
  const list = segs ?? []
  const clickable = list.some((s) => s[2])
  const at = (node: Renderable, x: number) => {
    let col = 0
    for (let i = 0; i < list.length; i++) {
      const n = cellLen(list[i]![0])
      if (x - node.x >= col && x - node.x < col + n) return i
      col += n
    }
    return null
  }
  return (
    <text
      ref={nodeRef}
      fg={theme.text}
      width={width}
      flexGrow={flexGrow}
      flexShrink={flexShrink ?? 0}
      bg={bg}
      wrapMode="none"
      onMouseDown={
        clickable
          ? function (this: Renderable, e) {
              const i = at(this, e.x)
              const action = i === null ? undefined : list[i]![2]
              if (action && e.button === 0) {
                e.stopPropagation()
                run(action)
              }
            }
          : undefined
      }
      onMouseMove={
        clickable
          ? function (this: Renderable, e) {
              const i = at(this, e.x)
              setHover(i !== null && list[i]![2] ? i : null)
            }
          : undefined
      }
      onMouseOut={clickable ? () => setHover(null) : undefined}
    >
      {list.map((s, i) => {
        const st = parseStyle(base && !s[1] ? base : s[1])
        let fg = st.fg
        let sbg = st.bg
        let attributes = st.attributes
        if (i === hover || i === pick) {
          if (sbg) sbg = mix(sbg, "#ffffff", 0.12)
          else attributes |= TextAttributes.UNDERLINE
          if (fg) fg = mix(fg, "#ffffff", 0.15)
        }
        if (i === pick) {
          // the keyboard's chip: underlined and lit like a focused button, whatever its fill
          attributes |= TextAttributes.UNDERLINE | TextAttributes.BOLD
          fg = theme.focus
          if (!sbg) sbg = theme.raised
        }
        return (
          <span key={i} fg={fg} bg={sbg} attributes={attributes || undefined}>
            {s[0]}
          </span>
        )
      })}
    </text>
  )
}

/** A line cut to `width` columns the way a reader expects: an aside at its end (" · 122.2K views") goes whole first,
 * then the rest is cut after its last whole word, ending in "…". */
export function clipped(segs: Segs, width: number): Segs {
  if (segsLen(segs) <= width) return segs
  const last = segs.at(-1)
  if (last && last[0].startsWith(" · ") && segs.length > 1) return clipped(segs.slice(0, -1), width)
  const cut = truncate(segs, Math.max(width - 1, 0))
  const end = cut.at(-1)
  if (!end) return []
  const space = end[0].lastIndexOf(" ")
  const text = (space > 0 && cellLen(end[0]) < cellLen(segs[cut.length - 1]![0]) ? end[0].slice(0, space) : end[0]).trimEnd()
  return [...cut.slice(0, -1), ...(text ? [[text, end[1], end[2]] as Segs[number]] : []), ["…", end[1]]]
}

/** A line that ends in "…" where it's cut (clipped), at the width it gets. */
export function Clipped({ segs, base }: { segs: Segs; base?: string }) {
  const [width, setWidth] = useState(0)
  return (
    <box
      flexDirection="row"
      height={1}
      flexGrow={1}
      flexShrink={1}
      minWidth={1}
      onSizeChange={function (this: Renderable) {
        setWidth(this.width)
      }}
    >
      <Line segs={width ? clipped(segs, width) : []} base={base} flexGrow={1} />
    </box>
  )
}

/** Styled text over several lines (split at its newlines; nothing is wrapped). */
export function Lines({ segs, base, bg }: { segs: Segs | undefined; base?: string; bg?: string }) {
  return (
    <box flexDirection="column" flexShrink={0} backgroundColor={bg}>
      {lines(segs).map((line, i) => (
        <Line key={i} segs={line} base={base} />
      ))}
    </box>
  )
}

/** Parts fitted to the width this gets: the least important go first when it's narrow (lib/fit.ts). rows: the parts
 * that always show go on under themselves when one row can't hold them (fitRows), so this can be more than a row
 * tall. */
export function Fitted({
  parts,
  base,
  flexGrow = 0,
  right,
  rows,
  focus,
}: {
  parts: Parts | undefined
  base?: string
  flexGrow?: number
  /** Also fitted, kept at the right-hand end. */
  right?: Segs
  rows?: boolean
  /** Its chips are a stop for Tab (each row its own, with rows). */
  focus?: string
}) {
  const [width, setWidth] = useState(0)
  const room = Math.max(width - (right ? cellLen(right.map((s) => s[0]).join("")) + 1 : 0), 1)
  if (rows)
    return (
      <box
        flexDirection="column"
        flexShrink={0}
        minWidth={1}
        onSizeChange={function (this: Renderable) {
          setWidth(this.width)
        }}
      >
        {(width ? fitRows(parts ?? [], room) : [[]]).map((row, i) => (
          <Line key={i} segs={row} base={base} focus={focus && `${focus}-${i}`} />
        ))}
      </box>
    )
  return (
    <box
      flexDirection="row"
      height={1}
      flexGrow={flexGrow}
      flexShrink={flexGrow ? 1 : 0}
      minWidth={1}
      onSizeChange={function (this: Renderable) {
        setWidth(this.width)
      }}
    >
      <Line segs={width ? fit(parts ?? [], room) : []} base={base} flexGrow={1} focus={focus} />
      {right ? <Line segs={right} /> : null}
    </box>
  )
}

/** A line of badges, with what badges are under it while the mouse is on it. The line is drawn after the boxes beside
 * it (zIndex 1): a zIndex only orders a box among its siblings, so otherwise a chart under the line drew over the
 * pop-up and left only its top edge showing. */
export function BadgeLine({ parts, how, bg, fg, marginTop }: { parts: Parts; how: string; bg: string; fg: string; marginTop?: number }) {
  const [hover, setHover] = useState(false)
  return (
    <box
      height={1}
      marginTop={marginTop}
      paddingLeft={1}
      paddingRight={1}
      flexShrink={0}
      zIndex={1}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
    >
      <Fitted parts={parts} />
      {hover ? (
        <box position="absolute" top={1} left={2} width={70} zIndex={40} backgroundColor={bg} border borderColor={fg} paddingLeft={1} paddingRight={1}>
          <text fg={fg} wrapMode="word">
            {how}
          </text>
        </box>
      ) : null}
    </box>
  )
}

/** Text that wraps at spaces to the width it gets (plain words, one style). */
export function Para({ children, fg, bold }: { children: ReactNode; fg?: string; bold?: boolean }) {
  return (
    <text fg={fg} wrapMode="word" attributes={bold ? TextAttributes.BOLD : undefined} flexShrink={0}>
      {children}
    </text>
  )
}
