// The notifications drawer: it slides in from the right over the tab, under the bell. Newest first, each with its
// unread dot and icon, its title, the start of its body and how long ago, and a small × on its right that deletes it
// (red under the mouse). Click one to go to what it's about (with the keyboard: the arrows, then Enter); Delete (or
// Backspace, a Mac's delete) deletes the highlighted one; Mark all read and Clear all are at the top.

import { TextAttributes, type Renderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/react"
import { useEffect, useRef, useState } from "react"
import { useView } from "../bridge"
import { FocusScope, LaneContext, useFocusManager } from "../lib/focus"
import { cellLen, plain, segsLen, truncate, type Segs } from "../lib/styled"
import { DASH, mix } from "../theme"
import { Line } from "../ui/Line"
import { OptionList, type Option } from "../ui/Lists"
import { Asleep } from "../ui/Mascot"
import { MOTION, useTween } from "../ui/Motion"
import { Reading } from "../ui/Panels"
import { TOP_ROWS, useDash } from "./state"
import type { NotesView } from "./types"

export const DRAWER_WIDTH = 52
const BESIDE = 100 // columns the tab keeps beside the open drawer; a narrower window has the drawer over the tab

/** Whether the open drawer sits beside the tab (which makes room for it) rather than over it. */
export function drawerBeside(windowWidth: number): boolean {
  return windowWidth - (DRAWER_WIDTH + 2) >= BESIDE
}
const CLOSE: Segs = [[" Close ", `${DASH.text} on ${DASH.raised}`, ["close_drawer"]]]
const BODY_LINES = 3 // a notification shows at most this many lines of its body
const X = 3 // the ×'s column, and a space either side

/** Plain text wrapped at spaces to `width` columns (a word longer than that is cut). Columns, not characters: a
 * title in Chinese or with an emoji in it takes two for each of those, and would run past the drawer's edge. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of text.split("\n")) {
    let line = ""
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word
      else if (cellLen(line) + 1 + cellLen(word) <= width) line += " " + word
      else {
        out.push(line)
        line = word
      }
      while (cellLen(line) > width) {
        const head = plain(truncate([[line]], width)) || [...line][0]! // (a column narrower than one wide character)
        out.push(head)
        line = line.slice(head.length)
      }
    }
    out.push(line)
  }
  return out
}

/** The drawer, sliding in while it's open and out when it closes. */
export function Drawer() {
  const s = useDash()
  const shown = useTween(s.drawer ? 1 : 0, { ms: s.drawer ? 220 : 160, ease: "outCirc" })
  const notes = useView<NotesView>(s.bridge, "notes")
  const { width: screen } = useTerminalDimensions()
  // The keyboard goes into the drawer as it opens, on the newest notification (or Close until there's one: the list may
  // come a moment later, and the keyboard moves onto its newest then), so n then Enter opens it; and back to what had
  // it when it closes. Over the tab (a narrow window), Tab stays in the drawer: what it would reach under it can't be
  // seen. A window resized across that line while the drawer is open keeps the keyboard in the drawer.
  const fm = useFocusManager()
  const back = useRef<string | null>(null)
  const placed = useRef(false) // this opening has put the keyboard on the newest one
  const entered = useRef(false) // ... or anywhere in the drawer
  const first = notes?.items[0]?.id
  const over = !drawerBeside(screen)
  const wasOver = useRef(over)
  useEffect(() => {
    if (s.drawer) {
      back.current = s.drawerBack ?? (fm.focused?.startsWith("notes") ? null : fm.focused)
      return
    }
    placed.current = false
    entered.current = false
    if (fm.focused?.startsWith("notes")) fm.focus(back.current && fm.has(back.current) ? back.current : null)
  }, [s.drawer, fm])
  useEffect(() => {
    if (!s.drawer) return
    const resized = wasOver.current !== over
    wasOver.current = over
    const t = setTimeout(() => {
      const ids = fm.order().map((f) => f.id)
      // the newest, as the drawer opens, or when its list comes while the keyboard is still waiting on Close (not after
      // you've gone back to the tab beside it)
      const waiting = !entered.current || fm.focused === null || fm.focused === "notes-close"
      if (!placed.current && first !== undefined && ids.includes("notes") && waiting) {
        s.set({ note: String(first) })
        fm.focus("notes")
        placed.current = true
      } else if (!fm.focused?.startsWith("notes")) {
        // (only when it was in the drawer: a new notification coming in while you're on the tab beside it leaves you there)
        if (placed.current && resized && ids.includes("notes")) fm.focus("notes")
        else if (!placed.current && !entered.current && ids.includes("notes-close")) fm.focus("notes-close")
      }
      if (fm.focused?.startsWith("notes")) entered.current = true
    }, 30)
    return () => clearTimeout(t)
  }, [s.drawer, first, over, fm])
  if (!s.drawer && (shown <= 0.01 || !MOTION)) return null
  return (
    <box position="absolute" top={TOP_ROWS} bottom={1} right={Math.round((shown - 1) * (DRAWER_WIDTH + 2))} width={DRAWER_WIDTH + 2} zIndex={30} flexDirection="row">
      <Shadow />
      {over && s.drawer ? (
        <FocusScope name="drawer">
          <Notes />
        </FocusScope>
      ) : (
        <LaneContext.Provider value={1}>
          <Notes />
        </LaneContext.Provider>
      )}
    </box>
  )
}

/** A soft shadow down the drawer's left edge, two columns fading into the window. */
function Shadow() {
  const near = mix(DASH.bg, "#000000", 0.55)
  const far = mix(DASH.bg, "#000000", 0.25)
  return (
    <box width={2} flexShrink={0} flexDirection="row">
      <box width={1} backgroundColor={far} />
      <box width={1} backgroundColor={near} />
    </box>
  )
}

function Notes() {
  const s = useDash()
  const { width: screen } = useTerminalDimensions()
  const fm = useFocusManager()
  const notes = useView<NotesView>(s.bridge, "notes")
  const [width, setWidth] = useState(DRAWER_WIDTH - 4)
  const bg = DASH.surface
  const markW = 4
  // 3: the highlighted one's edge, and the list's scrollbar column. (With that column counted as room, a line that
  // exactly filled it lost its last letter: "…doubled in size ever" for "every".)
  const textW = Math.max(width - 3 - markW - X, 8)
  const items: Option[] = (notes?.items ?? []).map((n) => {
    const title = wrap(n.title.map((t) => t[0]).join(""), textW)
    const body = n.body ? wrap(n.body, textW).slice(0, BODY_LINES) : []
    const indent: Segs[number] = [" ".repeat(segsLen(n.mark)), ""]
    const titleStyle = `bold ${n.read ? DASH.muted : DASH.text}`
    const lines: Segs[] = [
      [...n.mark, [title[0] ?? "", titleStyle]],
      ...title.slice(1).map((t): Segs => [indent, [t, titleStyle]]),
      ...body.map((b): Segs => [indent, [b, n.read ? DASH.faint : DASH.muted]]),
      [indent, [n.ago, DASH.faint]],
    ]
    return { id: String(n.id), lines }
  })
  // Clear all (or deleting the last one) leaves nothing in the list: the keyboard goes to Close, not nowhere
  const none = notes !== undefined && !notes.items.length
  useEffect(() => {
    if (none && (fm.focused === "notes" || fm.focused?.startsWith("notes-tools"))) fm.focus("notes-close")
  }, [none, fm])
  const del = (id: string) => {
    // the highlight moves on to the one after it (or before, at the end), so Delete again deletes that one
    const at = items.findIndex((it) => it.id === id)
    if (s.note === id) s.set({ note: items[at + 1]?.id ?? items[at - 1]?.id ?? null })
    s.bridge.send("delete_note", Number(id))
  }
  return (
    <box
      flexDirection="column"
      flexGrow={1}
      backgroundColor={bg}
      paddingLeft={2}
      paddingRight={1}
      onSizeChange={function (this: Renderable) {
        setWidth(this.width - 3)
      }}
    >
      {notes ? null : (
        <box marginTop={1} flexShrink={0}>
          <Reading what="your notifications" inside stats={false} again="Press n twice: closing the notifications and opening them again reads them again." />
        </box>
      )}
      <box flexDirection="row" height={1} marginTop={1} flexShrink={0}>
        <box flexGrow={1}>
          <Line segs={notes?.head} />
        </box>
        {/* (drawn by the window itself until the list comes: a drawer still reading has Close for the keyboard too) */}
        <Line segs={notes?.close ?? CLOSE} focus="notes-close" />
      </box>
      <box height={1} marginTop={1} marginBottom={1} flexShrink={0}>
        <Line segs={notes?.tools} focus="notes-tools" />
      </box>
      <OptionList
        id="notes"
        items={items}
        spaced
        selected={s.note}
        clickOpens
        bg={bg}
        onSelect={(id) => s.set({ note: id })}
        onActivate={(id) => {
          s.bridge.send("open_note", Number(id))
          // over the tab, the drawer would hide what the notification opens: it steps aside
          if (!drawerBeside(screen)) s.toggleDrawer(false)
        }}
        onDelete={del}
        aside={(it, lines) => <Cross id={it.id} lines={lines} onPress={() => del(it.id)} />}
        empty={
          <Asleep>
            <text fg={DASH.muted} wrapMode="word">
              {notes?.empty ?? ""}
            </text>
          </Asleep>
        }
      />
    </box>
  )
}

/** A notification's ×, beside its title: faint, red under the mouse. */
function Cross({ id, lines, onPress }: { id: string; lines: number; onPress: () => void }) {
  const [hover, setHover] = useState(false)
  return (
    <box
      key={id}
      width={X}
      height={lines}
      flexShrink={0}
      alignItems="center"
      backgroundColor={hover ? mix(DASH.surface, DASH.bad, 0.18) : undefined}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(e) => {
        e.stopPropagation()
        if (e.button === 0) onPress()
      }}
    >
      <text fg={hover ? DASH.bad : DASH.faint} attributes={hover ? TextAttributes.BOLD : undefined}>
        ×
      </text>
    </box>
  )
}
