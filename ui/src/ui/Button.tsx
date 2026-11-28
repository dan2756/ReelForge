// A button: a one-row pill, a raised block with half-block ends, the main one in the forge's red to ember gradient.
// Click it, or give it the keyboard (Tab) and press Enter or Space.

import { TextAttributes, type KeyEvent } from "@opentui/core"
import { useState } from "react"
import { useFocus, useTheme } from "../lib/focus"
import { cellLen } from "../lib/styled"
import { along, mix } from "../theme"

/** A cell of the screen: where the pointer was when it pressed a button. */
export interface Cell {
  x: number
  y: number
}

export interface ButtonProps {
  id: string
  label: string
  /** at: the cell the pointer pressed it at; nothing when the keyboard did. */
  onPress: (at?: Cell) => void
  /** error: the red that does it (a dialog's Delete, Disconnect); danger: a quiet button in red words that opens the
   * question first, so it never looks like the main one beside it. */
  variant?: "primary" | "default" | "error" | "danger" | "ghost"
  disabled?: boolean
  /** Columns wide; by default the label and two spaces either side. */
  width?: number
  minWidth?: number
  marginRight?: number
  marginLeft?: number
  autoFocus?: boolean
  flexShrink?: number
  /** A colour for the pill's left end: the platform a button is for. */
  accent?: string
}

export function Button(props: ButtonProps) {
  const theme = useTheme()
  const { id, label, onPress, variant = "default", disabled = false } = props
  const [hover, setHover] = useState(false)
  const [down, setDown] = useState(false)
  const press = (at?: Cell) => {
    if (!disabled) onPress(at)
  }
  const { ref, focused, focus } = useFocus(id, {
    disabled,
    autoFocus: props.autoFocus,
    onKey: (key: KeyEvent) => {
      if (key.name === "return" || key.name === "enter" || key.name === "space") {
        press()
        key.preventDefault()
        return true
      }
      return false
    },
  })
  const width = props.width ?? Math.max(cellLen(label) + 4, props.minWidth ?? 0)
  // The fill: a gradient for the main button, one colour for the others. White words stay readable (4.5:1) all the way
  // along it: the ember end is taken darker under them, and red ones a shade deeper than the red that marks a fall.
  const quiet = variant === "default" || variant === "ghost" || variant === "danger"
  const stops: string[] =
    variant === "primary"
      ? [theme.accent[0], mix(theme.accent[1], "#000000", 0.3)]
      : variant === "error"
        ? [mix(theme.bad, "#000000", 0.25), mix(theme.bad, "#000000", 0.25)]
        : variant === "ghost"
          ? [theme.bg, theme.bg]
          : [theme.button, theme.button]
  const lift = (c: string) => {
    if (disabled) return mix(c, theme.bg, 0.55)
    if (down) return mix(c, "#000000", 0.2)
    // lit a step under the mouse or the keyboard, never so far that the words on it drop under 4.5:1 (the filled
    // ones only darken: lighter, white on red was 4.2:1)
    if (hover || focused) return variant === "danger" ? mix(c, "#ffffff", 0.04) : quiet ? mix(c, "#ffffff", 0.08) : mix(c, "#000000", 0.08)
    return c
  }
  const fill = stops.map(lift)
  const fg =
    variant === "default"
      ? theme.buttonText
      : variant === "ghost"
        ? hover || focused
          ? theme.text
          : theme.muted
        : variant === "danger"
          ? theme.bad
          : variant === "primary"
            ? theme.primaryText
            : "#ffffff"
  const accent = props.accent ?? (variant === "danger" ? theme.bad : undefined)
  const textFg = disabled ? mix(fg, fill[0]!, 0.55) : fg
  const attributes = TextAttributes.BOLD | (focused && !disabled ? TextAttributes.UNDERLINE : 0)
  const events = {
    onMouseDown: (e: { button: number; stopPropagation: () => void }) => {
      if (e.button !== 0 || disabled) return
      e.stopPropagation()
      focus()
      setDown(true)
    },
    onMouseUp: (e: { button: number; x: number; y: number }) => {
      if (!down) return
      setDown(false)
      if (e.button === 0) press({ x: e.x, y: e.y })
    },
    onMouseOver: () => setHover(true),
    onMouseOut: () => {
      setHover(false)
      setDown(false)
    },
  }
  // One row: the half-block ends in the fill's colour round the label, centred in the width.
  const inner = Math.max(width - 2, cellLen(label))
  const before = Math.floor((inner - cellLen(label)) / 2)
  const text = " ".repeat(before) + label + " ".repeat(inner - before - cellLen(label))
  const chars = [...text]
  const ghost = variant === "ghost"
  return (
    <box ref={ref} height={1} width={inner + 2} flexShrink={props.flexShrink ?? 0} marginRight={props.marginRight} marginLeft={props.marginLeft} {...events}>
      <text wrapMode="none">
        {accent && !ghost ? (
          <span fg={disabled ? mix(accent, theme.bg, 0.55) : accent} bg={fill[0]}>
            ▎
          </span>
        ) : (
          <span fg={ghost ? undefined : fill[0]}>{ghost ? " " : "▐"}</span>
        )}
        {chars.map((ch, i) => (
          <span key={i} fg={textFg} bg={ghost && !(hover || focused) ? undefined : along(fill, chars.length > 1 ? i / (chars.length - 1) : 0)} attributes={attributes}>
            {ch}
          </span>
        ))}
        <span fg={ghost ? undefined : fill[fill.length - 1]}>{ghost ? " " : "▌"}</span>
      </text>
    </box>
  )
}
