// ReelForge's first run (being ported to tui: see git show main:ui/src/setup/).

import type { Frame, Key } from "tui"
import type { Bridge } from "../bridge"
import { put } from "../kit/clip"
import type { Exit, Screen } from "../screen"

export interface SetupInit {
  start: string
  kit: string
  test: boolean
  root: string
  big: [string, string | null, string | null][][]
  anvil: [string, string | null, string | null][][]
  quadrants: boolean
  steps: [string, string][]
  check: string
  cross: string
  fancy: boolean
  onboarded: boolean
  new?: boolean // making a new profile (one for each channel)
  embedded?: boolean // inside the ReelForge window: the last screen goes back to it
  profile?: string // the profile it's for (or, for a new one, opened from)
  several?: boolean
}

export class SetupApp implements Screen {
  constructor(
    readonly bridge: Bridge,
    readonly init: SetupInit,
    readonly quit: Exit,
    readonly options: Record<string, unknown>,
    readonly redraw: () => void,
  ) {}

  view = (frame: Frame) => {
    put(frame, 2, 1, "First-time setup is being drawn again.", { fg: "#a1a1a1" })
  }

  keys = (_key: Key, _frame: Frame) => false

  close() {}
}
