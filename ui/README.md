# ReelForge's window

Everything ReelForge shows in a terminal after setup's first box (the ReelForge window, the first-run screens and
first-time setup) is this [tui](https://github.com/vercel-labs/tui) app: TypeScript, run by [Bun](https://bun.com).
The numbers, the stats reads and every button's work stay in Python; the window starts `python -m studio.bridge` and
talks to it in lines of JSON over stdin and stdout.

```
reelforge ──▶ studio/ui.py ──▶ bun ui/src/main.ts dashboard '{"tab": "publish"}'
                                        │   ▲
                         calls (JSON)   ▼   │   views (JSON): what to draw
                               python -m studio.bridge
                                 ├─ dashboard/service.py      the ReelForge window
                                 └─ studio/setup_service.py   the first-run screens and the channel's questions
```

The Python side sends each piece of the window as a view (`cards`, `trends`, `videos`, `notes`, …) whenever it
changes, as styled text (`dashboard/view.py`: segments of `[text, style, action]`) and plain numbers. The window keeps
the newest of each, and every one that arrives draws the window again.

## How it's drawn

tui draws the whole screen from a `view` function every time something changes, and writes only the cells that
changed. There are no components that keep themselves: each tab is a function (`overview(frame, rect, state)`) that
draws itself from the views and the window's own state (`src/dashboard/state.ts`) each frame. What must last between
frames (a highlighted row, what's typed in a field) lives in that state, or with tui under a stable id.

Everything but the words is drawn in pixels, two to a character cell (the upper and lower half of `▀`), into one
picture of the screen (`src/kit/pixels.ts`): the panels with their corners cut a pixel, the big numbers in a 3x5
pixel font, the charts' areas (each layer brightest along its edge and fading toward its foot, dithered between the
32 levels a colour channel gets), their glow under the pointer, the thin bars. A part draws its pixels, writes its
rect of them to the cells, then draws its words on top on the panel's own colour.

## Running it

Setup puts Bun in `tools/bun` and the package in `node_modules` (`python -m studio.ui install`); `studio/ui.py`
checks both each time ReelForge opens. To work on the window, from this folder (with a Bun of your own, or
`../tools/bun/bun`):

```
bun install                                    the package, and the dev ones
bun src/main.ts dashboard '{"demo": true}'     the window on made-up stats
bun src/main.ts setup '{"start": "onboard"}'   the channel's questions (it writes your answers when you press Create)
bun x tsc --noEmit -p .                        the types
bun test                                       the tests
bun scripts/headless.ts dashboard '{"demo": true, "tab": "videos"}' 120 34      a tab, printed as text
```

The window finds the kit's Python by itself (`REELFORGE_PYTHON`, else `../.venv`). The Python side's stderr goes to
`dashboard/data/window-log.txt` when ReelForge opens the window.

## What's where

| Path | What it is |
|---|---|
| `src/main.ts` | Starts the Python side and `runApp`, quits cleanly (finishing a stats read first) |
| `src/root.ts` | The window round the profiles (one per channel): switching starts a Python side on the profile picked (`REELFORGE_PROFILE`) and lets the old one finish; New profile shows the channel's questions inside the window |
| `src/bridge.ts` | The link to `studio/bridge.py`: calls, replies and views |
| `src/dashboard/` | The ReelForge window: `app.ts` (the header, the status bar, the keys, the tabs), a file per tab, `drawer.ts`, `dialogs.ts` (which dialog is open, drawn by the file it belongs to), `profiles.ts`, `posting.ts` (where each post stands, the question before a post, the browser extension), `youtube_api.ts` (posting to YouTube through its own API) |
| `src/setup/` | The first-run screens (`app.ts`), the channel's questions (`onboard.ts`) and the steps, logo and mascot round them (`frame.ts`) |
| `src/kit/` | What the window is drawn with: `pixels.ts` (the picture), `clip.ts` (`put`: every word goes through it, kept inside the part being drawn and on its colour), `control.ts` (anything that can be pressed: buttons, the chips in a line of styled text, the keyboard and the mouse), `fields.ts`, `lists.ts` (tables and lists), `panel.ts` (panels, dialogs, a view that scrolls, pop-ups), `area.ts` (the area charts), `motion.ts`, `mascot.ts` |
| `src/lib/` | Charts in cells, styled text, fitting parts to a width, number formats |
| `src/theme.ts` | The colours, and `restyle`: the Python side's colours mapped to them as its messages arrive |
| `test/` | `bun test`: the window and first-run screens drawn without a terminal, clicked through on demo data with the real Python side |
| `scripts/headless.ts` | The window on tui's test app (the tests and screenshots use it) |
| `scripts/shots.ts` | The README's screenshots as SVGs; `scripts/screenshots.py` (in the ReelForge folder) turns them into PNGs |

## How it looks

Black, with panels a step lighter whose corners are cut, so there are no boxes; white bold headings, greys for
everything that's the app's own, and a few colours that each mean one thing: the platforms' (TikTok cyan, YouTube
red, Instagram purple, X white), green and red for up and down, amber for the marks where a video went up and for
what's under way, and the forge's red-to-ember gradient on the buttons that do the main thing. The Python side's
views carry the colours they always have; `restyle` (`src/theme.ts`) puts them in this palette.

Things move, briefly: the numbers on the Overview's tiles count up, the charts grow in (again on a new range), the
tab you open slides in, dialogs fade in, and pop-ups slide in. Each is a number moving to its target (`src/kit/motion.ts`,
tui's transitions), and tui keeps drawing only while one moves; `REELFORGE_MOTION=0` puts everything where it's going
at once.

## Keys and the mouse

Every button, list, table and field works with either. Nothing has the keyboard until Tab (or a click) gives it to
something; Tab and Shift+Tab then move between them in the order they're drawn (a dialog keeps Tab inside itself, and
a control scrolled out of sight scrolls into view). Enter or Space presses a button, the arrows move through a list
or table, Enter (or a click on the highlighted row) opens it. Page Up and Page Down scroll a tab or a dialog that is
longer than the window. In the ReelForge window 1-7 open the tabs in the order they're shown (the Settings tab's Tab
order changes it), u opens Publish, r / R refresh, n opens the notifications, p the profile menu and ? the help,
except while a text field has the keyboard; Esc closes a dialog or the drawer. Ctrl+Q quits. A line of chips (a
chart's ranges and its key, Show on the Videos tab, Remove, Disconnect, Mark all read) is one stop for Tab, and so are
a sorting table's headings: Left and Right pick a chip or a heading, Enter or Space presses it. The pointer over a
chart reads out the bucket under it.

## Posting to YouTube through its API

YouTube has a second way to post, its own API ([docs/YOUTUBE-API.md](../docs/YOUTUBE-API.md) is the page for the
person; the Python side is `dashboard/youtube_api_tab.py`). In the window it is `src/dashboard/youtube_api.ts`:

- **YouTube API…**, on the Publish tab in the row above Post…, opens the connection's dialog. With no client
  file given yet, that button is all there is. The dialog takes the path of the client file from the person's own
  Google Cloud project (**Connect with this file**). Later it has **Connect**, **Disconnect** (which asks first)
  and the two choices for posts to come: who can see a new post, and the made-for-kids answer.
- Every window connects again when it opens: the sign-in is kept by the window's Python side and never in a file.
  Until then the YouTube row has **Connect API**, which opens the dialog and Google's page in one press.
- **Post with API…** on the YouTube row opens a question built from `youtube_api_info`: exactly what will be
  sent, and who can see this one post. Its **Post to YouTube** calls `post_with_api` with what the question showed
  (the video, its file's SHA-256 and the made-for-kids answer), and the Python side starts nothing when one of
  them is another by then.
- No press on a row uploads anything. A row whose try through the API ended without a post has Post with API…
  again and no Try again: a new try is a new question, about the form and the choices as they are then.

Its tests (`test/youtube_api.test.ts`) run against a stand-in for Google that listens inside the Python side
(`test/youtube_api_preload.py`). Nothing in them reaches Google, and this way of posting has never been run
against YouTube itself: the window says so wherever it offers a post.

## Small windows, and nothing to show yet

The window is drawn for 80 columns by 24 rows and up. The header gives up the wordmark, then turns Refresh, Help and
Quit into signs, then brings the tabs closer (`headerFit` in `src/dashboard/app.ts`); narrower still, the tabs that
fit show whole with ‹ and › for the rest. A tab too tall for the window scrolls.

Until a tab's view arrives it shows one line, "Reading your stats…" (`reading` in `src/kit/panel.ts`), which says
what to do if nothing has come after ten seconds. A table with no rows shows the `empty` words the Python side sends
with it. A call the Python side fails is a pop-up (`Bridge.send`, `Bridge.ask`, `Bridge.failed`): never await a bare
`bridge.call` without a catch.
