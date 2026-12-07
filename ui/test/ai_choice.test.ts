// First-time setup's "Which AI will make your videos?": tick Claude Code, Codex or both, like the platforms.

import { afterEach, expect, test } from "bun:test"
import { setup, until, closeAll } from "./helpers.ts"

afterEach(closeAll)

// ■ ticked, □ not (kit/fields.ts checkList).
const ticked = (label: string) => `■ ${label}`
const unticked = (label: string) => `□ ${label}`

test("your AI is a tick list: Claude Code, Codex or both, and none is a question still to answer", async () => {
  const h = await setup("onboard", [120, 40], { preview: true })
  expect(await until(h, "Which AI will make your videos? *")).toBe(true)
  expect(h.text()).toContain("Pick one or both.")
  expect(h.text()).toContain(ticked("Claude Code")) // the saved answer: Claude Code
  expect(h.text()).toContain(unticked("Codex"))
  await h.click(unticked("Codex"), 2)
  expect(await until(h, ticked("Codex"))).toBe(true)
  expect(h.text()).toContain(ticked("Claude Code")) // both ticked
  await h.click("Next", 1)
  expect(await until(h, "2/8  Your channel")).toBe(true)
  await h.click("Back", 1)
  expect(await until(h, "1/8  You")).toBe(true)
  expect(h.text()).toContain(ticked("Claude Code"))
  expect(h.text()).toContain(ticked("Codex")) // kept
  await h.click(ticked("Claude Code"), 2)
  await h.click(ticked("Codex"), 2)
  expect(await until(h, unticked("Codex"))).toBe(true)
  await h.click("Next", 1)
  expect(await until(h, "Please answer this one.")).toBe(true)
  expect(h.text()).toContain("1/8  You") // none ticked: it stays, asking for one
  expect(h.exits).toEqual([])
})
