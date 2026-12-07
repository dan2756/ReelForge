// Words that run on: styled text from the Python side drawn wrapped at its spaces to a width (markdown.ts lays it out),
// a row at a time, its chips clickable.

import type { Frame } from "tui"
import type { Segs } from "../lib/styled.ts"
import { segs } from "./control.ts"
import { wrapStyled } from "./markdown.ts"

/** Styled text wrapped to `width` from (x, y), in `base` where a segment has no style of its own; returns the row
 * after it. Its newlines start new rows. */
export function wrapped(frame: Frame, x: number, y: number, width: number, list: Segs | undefined, base?: string): number {
  let row = y
  for (const line of wrapStyled(list, width)) segs(frame, x, row++, line, { width, base })
  return row
}

/** Rows styled text takes wrapped to `width`. */
export function wrappedRows(list: Segs | undefined, width: number): number {
  return wrapStyled(list, width).length
}
