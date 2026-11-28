// ReelForge's first run, under the logo, in the window's own calm colours: the tools it needs (one list, one yes),
// the downloads with their progress, a health check, the channel's questions, then what to do next (the prompt for
// your AI, with a button that copies it), with the mascot beside each screen when the window has room for him. The
// Python side is studio/setup_service.py.

import { TextAttributes, type KeyEvent } from "@opentui/core"
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react"
import { useEffect, useMemo, useState } from "react"
import { useView, type Bridge } from "../bridge"
import { FocusContext, FocusManager, ThemeContext, useFocus, useFocusManager, useTheme } from "../lib/focus"
import { cellLen, type Segs } from "../lib/styled"
import { SETUP } from "../theme"
import { Button } from "../ui/Button"
import { ProgressBar } from "../ui/Graphics"
import { Line } from "../ui/Line"
import { Mascot } from "../ui/Mascot"
import { DialogButtons, Modal, Scroll, ToastStack, toasts, useTick, Wrapped } from "../ui/Panels"
import { Frame, frameLayout } from "./Frame"
import { Onboard } from "./Onboard"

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

type Screen = "tools" | "work" | "onboard" | "done"

/** The tools' screens show the full logo from this many rows (they size what they show by the same layout). */
const TOOLS_BIG_MIN = 30

export interface SetupProps {
  bridge: Bridge
  init: SetupInit
  quit: (code?: number, result?: object) => void
  options: Record<string, unknown>
}

export function SetupApp(props: SetupProps) {
  const focus = useMemo(() => new FocusManager(), [])
  const [screen, setScreen] = useState<Screen>(
    props.init.start === "onboard" ? "onboard" : props.init.start === "done" ? "done" : "tools",
  )
  const [chosen, setChosen] = useState<string[]>([])
  const renderer = useRenderer()
  useEffect(() => props.bridge.on("toast", (t) => toasts.add(t)), [props.bridge])
  // The Copy button's fallback when the system clipboard can't be reached: the terminal's own (OSC 52).
  useEffect(() => props.bridge.on("clipboard", (d) => void renderer.copyToClipboardOSC52(d.text)), [props.bridge, renderer])
  const go = (next: Screen) => {
    focus.blur()
    setScreen(next)
  }
  return (
    <ThemeContext.Provider value={SETUP}>
      <FocusContext.Provider value={focus}>
        <Keys focus={focus} />
        {screen === "tools" && (
          <Tools
            {...props}
            onGo={(keys) => {
              setChosen(keys)
              go("work")
            }}
          />
        )}
        {screen === "work" && (
          <Work
            {...props}
            keys={chosen}
            onNext={async () => {
              // (a call that failed has said so in a pop-up: this screen stays, with its button to press again)
              const to = await props.bridge.ask<string>("after_tools")
              if (to !== null) go(to === "done" ? "done" : "onboard")
            }}
            onAgain={() => go("tools")}
          />
        )}
        {screen === "onboard" && <Onboard {...props} onDone={() => go("done")} />}
        {screen === "done" && <Done {...props} />}
        <ToastStack />
      </FocusContext.Provider>
    </ThemeContext.Provider>
  )
}

/** Tab moves, Enter presses (whatever has the keyboard handles the rest; each screen adds Esc). */
function Keys({ focus }: { focus: FocusManager }) {
  useKeyboard((key: KeyEvent) => {
    focus.handleKey(key)
  })
  return null
}

function useEscape(fn: () => void) {
  useKeyboard((key: KeyEvent) => {
    if (key.name === "escape" || (key.ctrl && (key.name === "q" || key.name === "c"))) fn()
  })
}

/** A line that starts with its indent and mark ("  1. ", "  ✓"): what follows wraps under its own first word, not
 * under the mark. Any other line wraps as it is. */
function Hanging({ segs }: { segs: Segs }) {
  const [head, first, ...rest] = segs
  if (!head || !first || head[0].trim().length > 2) return <Wrapped segs={segs} flexGrow={0} />
  const lead = first[0].match(/^ */)![0] // the text's own leading spaces join the margin
  return (
    <box flexDirection="row" flexShrink={0}>
      <box width={cellLen(head[0]) + lead.length} flexShrink={0}>
        <Wrapped segs={[head]} flexGrow={0} />
      </box>
      <Wrapped segs={[[first[0].slice(lead.length), first[1]], ...rest]} />
    </box>
  )
}

interface Item {
  key: string
  name: string
  why: string
  ready: boolean
  detail: string
  size_mb: number
  can_install: boolean
  default: boolean
}

/** A box to tick, [✓] or [ ], so a choice never looks like the bare green tick of what's already there. The whole
 * row it's on presses it (see Tools). */
function Tick({ id, on, onChange, check }: { id: string; on: boolean; onChange: (on: boolean) => void; check: string }) {
  const theme = useTheme()
  const { ref, focused } = useFocus(id, {
    onKey: (key) => {
      if (key.name !== "space" && key.name !== "return" && key.name !== "enter") return false
      onChange(!on)
      return true
    },
  })
  return (
    <box
      ref={ref}
      width={4}
      marginRight={2}
      flexShrink={0}
      backgroundColor={focused ? theme.cursor : undefined}
    >
      <text wrapMode="none" attributes={TextAttributes.BOLD}>
        <span fg={theme.muted}>[</span>
        <span fg={on ? theme.good : theme.muted}>{on ? check : " "}</span>
        <span fg={theme.muted}>]</span>
      </text>
    </box>
  )
}

/** Step 1: what ReelForge needs, ticked, and one button to set it all up. */
function Tools({ bridge, init, quit, onGo }: SetupProps & { onGo: (keys: string[]) => void }) {
  const theme = useTheme()
  const fm = useFocusManager()
  const view = useView<{ intro: Segs; items: Item[]; todo: string[]; note: string }>(bridge, "items")
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  // Each item on one line when they all fit beside the ticks and the names (34 cells), else on two: the name with where
  // it comes from, then what it's for (rather than lines broken anywhere, beside the mascot or in a narrow window).
  const { width, height } = useTerminalDimensions()
  const room = frameLayout(init, width, height, TOOLS_BIG_MIN, true).content - 34
  const stacked = (view?.items ?? []).some((i) => cellLen(`${i.why}  ·  ${i.detail}`) > room)
  useEffect(() => {
    bridge.send("plan")
  }, [bridge])
  useEffect(() => {
    if (view) setTicked(Object.fromEntries(view.items.map((i) => [i.key, i.default])))
  }, [view])
  useEscape(() => quit(0))
  const picked = (view?.items ?? []).filter((i) => view?.todo.includes(i.key) && ticked[i.key])
  let label = "Checking…"
  if (view) {
    if (!view.todo.length) label = "Continue"
    else if (picked.length) {
      const mb = picked.reduce((n, i) => n + i.size_mb, 0)
      label = mb ? `Set up (about ${mb} MB)` : "Set up"
    } else label = "Continue without these"
  }
  return (
    <Frame init={init} step="tools" bigMinHeight={TOOLS_BIG_MIN} mascot={<Mascot once="wink" animation="idle" />}>
      <box flexDirection="column" flexGrow={1}>
        <Scroll flexGrow={1} scrollY>
          <box flexDirection="column" flexShrink={0} backgroundColor={theme.surface} paddingLeft={3} paddingRight={3} paddingTop={1} paddingBottom={1}>
            {view ? (
              <Wrapped segs={view.intro} flexGrow={0} />
            ) : (
              <Line segs={[["Let's get ReelForge ready. ", "bold"], ["Checking what's already on this computer…", ""]]} />
            )}
            <box flexDirection="column" paddingTop={1} flexShrink={0}>
              {(view?.items ?? []).map((i) => (
                <box
                  key={i.key}
                  flexDirection="row"
                  flexShrink={0}
                  onMouseDown={
                    !i.ready && i.can_install
                      ? (e) => {
                          if (e.button !== 0) return
                          fm.focus(`cb-${i.key}`)
                          setTicked((t) => ({ ...t, [i.key]: !t[i.key] }))
                        }
                      : undefined
                  }
                >
                  {!i.ready && i.can_install ? (
                    <Tick id={`cb-${i.key}`} on={Boolean(ticked[i.key])} check={init.check} onChange={(on) => setTicked((t) => ({ ...t, [i.key]: on }))} />
                  ) : (
                    <text width={6} flexShrink={0} fg={i.ready ? theme.good : theme.warn} attributes={TextAttributes.BOLD} wrapMode="none">
                      {i.ready ? ` ${init.check}` : " !"}
                    </text>
                  )}
                  {stacked ? (
                    <box flexDirection="column" flexGrow={1} flexShrink={1}>
                      <text wrapMode="word">
                        <span attributes={TextAttributes.BOLD}>{i.name}</span>
                        <span fg={theme.muted}>{"  ·  "}</span>
                        <span fg={i.ready ? theme.good : !i.can_install ? theme.warn : theme.muted}>{i.detail}</span>
                      </text>
                      <text fg={theme.muted} wrapMode="word">
                        {i.why}
                      </text>
                    </box>
                  ) : (
                    <>
                      <text width={26} flexShrink={0} attributes={TextAttributes.BOLD} wrapMode="none">
                        {i.name}
                      </text>
                      <text flexGrow={1} flexShrink={1} wrapMode="word">
                        <span fg={theme.muted}>{i.why + "  ·  "}</span>
                        <span fg={i.ready ? theme.good : !i.can_install ? theme.warn : theme.muted}>{i.detail}</span>
                      </text>
                    </>
                  )}
                </box>
              ))}
            </box>
            {view ? (
              <box paddingTop={1} flexShrink={0}>
                <text fg={theme.muted} wrapMode="word">
                  {view.note}
                </text>
              </box>
            ) : null}
          </box>
        </Scroll>
        <box flexDirection="row" flexWrap="wrap" flexShrink={0} marginTop={1} marginBottom={1}>
          <Button
            id="go"
            label={label}
            variant="primary"
            minWidth={28}
            marginRight={2}
            disabled={!view}
            autoFocus={Boolean(view)}
            onPress={() => onGo(picked.map((i) => i.key))}
          />
          {view?.todo.length ? <Button id="skip" label="Skip for now" minWidth={20} onPress={() => onGo([])} /> : null}
        </box>
      </box>
    </Frame>
  )
}

interface Job {
  key: string
  name: string
  percent?: boolean
}

/** Step 1, continued: each download with its progress, then the health check. Esc (or Ctrl+Q, Ctrl+C) leaves, as on
 * the other screens; while something is still under way it asks first, since its one button can't be pressed then and
 * a download that stalls would leave no way out but closing the terminal. */
function Work({ bridge, init, quit, keys, onNext, onAgain }: SetupProps & { keys: string[]; onNext: () => void; onAgain: () => void }) {
  const theme = useTheme()
  const [leaving, setLeaving] = useState(false)
  const jobs = useView<{ jobs: Job[] }>(bridge, "jobs")
  const checks = useView<{ rows?: Segs[]; bad?: boolean; warning?: string; next?: string; checking?: boolean }>(bridge, "checks")
  const [state, setState] = useState<Record<string, { text: string; done: number; total: number; state: string }>>({})
  useEffect(() => {
    bridge.emit("checks", undefined)
    const off = bridge.on("job", (j) => setState((s) => ({ ...s, [j.key]: j })))
    bridge.send("run_setup", keys)
    return off
  }, [bridge])
  const working = Object.values(state).some((j) => j.state === "busy")
  const tick = useTick(working || !checks?.rows, 120)
  const spin = init.fancy ? "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏" : "-\\|/"
  const finished = Boolean(checks?.rows)
  useEscape(() => (finished ? quit(0) : setLeaving((asked) => !asked))) // (Esc again: keep going)
  // The bars get what the screen has left after the names, the percentages and 28 cells for each one's status, from
  // 10 up to 44 cells.
  const { width, height } = useTerminalDimensions()
  const bar = Math.min(Math.max(frameLayout(init, width, height, TOOLS_BIG_MIN, true).content - 62, 10), 44)
  // He hammers while it all downloads, thinks while the health check runs, then hops (or frowns at what failed).
  const mascot = finished ? (
    <Mascot once={checks!.bad ? "error" : "success"} animation="idle" />
  ) : (
    <Mascot animation={checks?.checking ? "think" : "forge"} />
  )
  return (
    <Frame init={init} step="tools" bigMinHeight={TOOLS_BIG_MIN} mascot={mascot}>
      <box flexDirection="column" flexGrow={1}>
        <Scroll flexGrow={1} scrollY>
          {(jobs?.jobs ?? []).map((j) => {
            const st = state[j.key]
            const mark =
              !st ? "·" : st.state === "ok" ? init.check : st.state === "failed" ? init.cross : spin[tick % spin.length]!
            const color = !st ? theme.muted : st.state === "ok" ? theme.good : st.state === "failed" ? theme.bad : theme.text
            return (
              <box key={j.key} flexDirection="row" minHeight={2} flexShrink={0}>
                <text width={4} paddingLeft={1} flexShrink={0} fg={color} attributes={TextAttributes.BOLD}>
                  {mark}
                </text>
                <text width={24} flexShrink={0} attributes={TextAttributes.BOLD} wrapMode="none">
                  {j.name}
                </text>
                <box width={bar + 6} flexShrink={0} flexDirection="row">
                  <ProgressBar
                    width={bar}
                    done={st?.state === "ok" ? 1 : (st?.done ?? 0)}
                    total={st?.state === "ok" || st?.state === "failed" ? 1 : st?.total || null}
                    color={st?.state === "failed" ? theme.bad : st?.state === "ok" ? theme.good : theme.primary}
                    stops={st?.state === "failed" || st?.state === "ok" ? undefined : theme.accent}
                    track={theme.border}
                    tick={st ? tick : 0}
                  />
                  {j.percent !== false && st?.total && st.state === "busy" ? (
                    <text fg={theme.muted} marginLeft={1} width={4}>{`${Math.floor((100 * st.done) / st.total)}%`}</text>
                  ) : null}
                </box>
                <text flexGrow={1} flexShrink={1} wrapMode="word" fg={st?.state === "ok" ? theme.good : st?.state === "failed" ? theme.bad : theme.muted}>
                  {st?.text ?? "waiting"}
                </text>
              </box>
            )
          })}
          {checks?.checking ? (
            <text fg={theme.muted} marginTop={1}>
              Checking everything…
            </text>
          ) : null}
          {checks?.rows ? (
            <box flexDirection="column" paddingTop={1} flexShrink={0}>
              <text attributes={TextAttributes.BOLD}>Health check</text>
              {checks.rows.map((r, i) => (
                <Hanging key={i} segs={r} />
              ))}
              {checks.warning ? (
                <box marginTop={1}>
                  <text fg={theme.warn} wrapMode="word">
                    {checks.warning}
                  </text>
                </box>
              ) : null}
            </box>
          ) : null}
        </Scroll>
        <box flexDirection="row" flexWrap="wrap" flexShrink={0} marginBottom={1} marginTop={1}>
          <Button
            id="next"
            label={finished ? (checks!.next ?? "Continue") : "Working…"}
            variant="primary"
            minWidth={20}
            marginRight={2}
            disabled={!finished}
            autoFocus={finished}
            onPress={onNext}
          />
          {checks?.bad ? <Button id="again" label="Check again" minWidth={20} onPress={onAgain} /> : null}
        </box>
      </box>
      {leaving && !finished ? (
        <Modal name="stop" title="Stop setting up?" width={64}>
          <text wrapMode="word" flexShrink={0}>
            What has finished stays. A download that is under way stops, and setup carries on from there the next time you run it.
          </text>
          <DialogButtons>
            <Button id="work-stay" label="Keep going" autoFocus onPress={() => setLeaving(false)} />
            <Button id="work-stop" label="Stop" variant="error" onPress={() => quit(0)} />
          </DialogButtons>
        </Modal>
      ) : null}
    </Frame>
  )
}

/** Step 3: what to do next, first: copy the prompt for your AI (it has the ReelForge folder's path in it, so nothing
 * needs dragging in; after setup is run again, it's the update prompt), paste it, and the video turns up on Publish.
 * Then what was made and what runs in the background. The prompt itself isn't shown: its Copy prompt button sits
 * right under step 1, near the top, so it's on screen at any window size (it says so for a moment once it has
 * copied). */
function Done({ bridge, init, quit }: SetupProps) {
  const theme = useTheme()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 3000)
    return () => clearTimeout(t)
  }, [copied])
  const [info, setInfo] = useState<{
    head: Segs[]
    written: string
    steps: Segs[]
    prompt: string
    then: Segs[]
    login: string
    open: string
    tab: string
    profile?: string
    back?: string
  } | null>(null)
  const system = useView<{ rows: Segs[] }>(bridge, "system")
  useEffect(() => {
    void bridge.ask("done_info").then((said) => said && setInfo(said))
  }, [bridge])
  useEscape(() => quit(0))
  return (
    <Frame init={init} step="ready" bigMinHeight={32} mascot={<Mascot once="success" animation="idle" />}>
      <box flexDirection="column" flexGrow={1}>
        <Scroll flexGrow={1} scrollY>
          {info ? (
            <box flexDirection="column" flexShrink={0} backgroundColor={theme.surface} paddingLeft={3} paddingRight={3} paddingTop={1} paddingBottom={1}>
              {info.head.map((l, i) => (
                <Wrapped key={i} segs={l} flexGrow={0} />
              ))}
              <text attributes={TextAttributes.BOLD} marginTop={1}>
                What's next
              </text>
              {info.steps.map((l, i) => (
                <Hanging key={i} segs={l} />
              ))}
              {info.prompt ? (
                <box flexDirection="row" flexWrap="wrap" marginLeft={5} marginTop={1} marginBottom={1} flexShrink={0} columnGap={2}>
                  <Button
                    id="copy"
                    label={copied ? `${init.check} Copied` : "Copy prompt"}
                    variant="primary"
                    minWidth={24}
                    autoFocus
                    onPress={() => {
                      bridge.send("copy_prompt")
                      setCopied(true)
                    }}
                  />
                  {copied ? <text fg={theme.muted}>Now paste it into your AI.</text> : null}
                </box>
              ) : null}
              {info.then.map((l, i) => (
                <Hanging key={i} segs={l} />
              ))}
              {info.login ? (
                <box marginTop={1}>
                  <text fg={theme.warn} wrapMode="word">
                    {info.login}
                  </text>
                </box>
              ) : null}
              {info.written ? (
                <text fg={theme.muted} marginTop={1}>{`Written:  ${info.written}`}</text>
              ) : null}
              <box flexDirection="column" marginTop={1} flexShrink={0}>
                {(system?.rows ?? [[["  Setting up your background stats…", theme.muted]]]).map((l, i) => (
                  <Hanging key={i} segs={l} />
                ))}
              </box>
            </box>
          ) : null}
        </Scroll>
        <box flexDirection="row" flexWrap="wrap" flexShrink={0} marginTop={1} marginBottom={1} columnGap={2}>
          <Button
            id="open"
            label={info?.open ?? "Open ReelForge"}
            minWidth={20}
            onPress={() => quit(0, { open: "dashboard", tab: info?.tab ?? "overview", ...(info?.profile ? { profile: info.profile } : {}) })}
          />
          <Button id="close" label={info?.back || "Close"} minWidth={20} onPress={() => quit(0)} />
        </box>
      </box>
    </Frame>
  )
}
