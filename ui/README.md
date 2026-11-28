# ReelForge's window

Everything ReelForge shows in a terminal after setup's first box (the ReelForge window, the first-run screens and
first-time setup) is this [OpenTUI](https://github.com/anomalyco/opentui) app: TypeScript with React, run by
[Bun](https://bun.com). The numbers, the stats reads and every button's work stay in Python; the window starts
`python -m studio.bridge` and talks to it in lines of JSON over stdin and stdout.

```
reelforge ──▶ studio/ui.py ──▶ bun ui/src/main.tsx dashboard '{"tab": "publish"}'
                                        │   ▲
                         calls (JSON)   ▼   │   views (JSON): what to draw
                               python -m studio.bridge
                                 ├─ dashboard/service.py      the ReelForge window
                                 └─ studio/setup_service.py   the first-run screens and the channel's questions
```

The Python side sends each piece of the window as a view (`cards`, `trends`, `videos`, `notes`, …) whenever it
changes, as styled text (`dashboard/view.py`: segments of `[text, style, action]`) and plain numbers. The window
keeps the newest of each and draws it: the layout, the tables and lists, the charts (`src/lib/chart.ts`), fitting
titles and cards to the room they get, the mouse, the keys and the dialogs.

## Running it

Setup puts Bun in `tools/bun` and the packages in `node_modules` (`python -m studio.ui install`); `studio/ui.py`
checks both each time ReelForge opens. To work on the window, from this folder (with a Bun of your own, or
`../tools/bun/bun`):

```
bun install                                    the packages, dev ones included
bun src/main.tsx dashboard '{"demo": true}'    the window on made-up stats
bun src/main.tsx setup '{"start": "onboard"}'  the channel's questions (it writes your answers when you press Create)
bun x tsc --noEmit -p .                        the types
bun test                                       the tests
```

The window finds the kit's Python by itself (`REELFORGE_PYTHON`, else `../.venv`). The Python side's stderr goes to
`dashboard/data/window-log.txt` when ReelForge opens the window.

## What's where

| Path | What it is |
|---|---|
| `src/main.tsx` | Starts the renderer and the Python side, mounts the window or the first-run screens, quits cleanly |
| `src/root.tsx` | The window round the profiles (one per channel): switching starts a Python side on the profile picked (`REELFORGE_PROFILE`) and lets the old one finish; New profile shows the channel's questions inside the window |
| `src/bridge.ts` | The link to `studio/bridge.py`: calls, replies and views |
| `src/dashboard/` | The ReelForge window: `App.tsx` (the header with its sliding tab marker, the green Publish button, the bell, the status bar, keys), a file per tab, `Drawer.tsx`, `Dialogs.tsx`, `Profiles.tsx` (the profile button and its menu), `Posting.tsx` (where each post stands on the Publish tab, the question before a post, and the browser extension's dialog), `YouTubeApi.tsx` (posting to YouTube through its own API: its line on the Publish tab, the connection's dialog, the question before a post) |
| `src/setup/` | The first-run screens (`App.tsx`), the channel's questions (`Onboard.tsx`) and the steps, logo and mascot round them (`Frame.tsx`) |
| `src/theme.ts` | The colours, and `restyle`: the Python side's colours mapped to them as its messages arrive |
| `src/ui/` | The pieces: buttons, tables and lists, charts, fields, panels, dialogs, pop-ups, block art (the big numbers, sparklines, the bell), the mascot (`Mascot.tsx`; his frames in `mascot/`, copied from `../assets/mascot/opentui`), and `Motion.tsx` (counting up, growing in, sliding, fading) |
| `src/lib/` | Charts in cells, styled text, fitting parts to a width, number formats, keyboard focus |
| `test/` | `bun test`: the charts and cards on their own, and the window and first-run screens drawn without a terminal, clicked through on demo data with the real Python side |
| `scripts/headless.tsx` | The window on OpenTUI's test renderer (the tests and screenshots use it) |
| `scripts/shots.tsx` | The README's screenshots as SVGs; `scripts/screenshots.py` (in the ReelForge folder) turns them into PNGs |

## How it looks

Calm and dark: panels a step lighter than the window instead of boxes, the app's own chrome in white and greys, so
the colours that show are the platforms' (TikTok cyan, YouTube red, Instagram purple, X white), green and red for up
and down, amber for the marks where a video went up, and the forge's red-to-ember gradient on the buttons that do the
main thing. The Python side's views carry the colours it always has; `restyle` (`src/theme.ts`) puts them in this
palette, so nothing on that side changes.

Things move, briefly: the numbers on the Overview's tiles count up, the charts grow in (again on a new range), the
marker under the tabs slides and the tab you open slides in, the drawer slides in from the right, dialogs fade in,
and pop-ups slide in and fade out. It all runs on OpenTUI's timeline engine, which keeps the renderer drawing only
while something moves; `REELFORGE_MOTION=0` turns it off.

## Keys and the mouse

Every button, list, table and field works with either. Tab and Shift+Tab move between them in reading order (a
dialog keeps Tab inside itself and gives the keyboard back when it closes, and a control that is scrolled out of
sight scrolls into view); Enter or Space presses a button, the arrows move through a list or table, Enter (or a
click on the highlighted row) opens it. Page Up and Page Down scroll a tab or a dialog that is longer than the
window. In the ReelForge window 1-7 open the tabs in the order they're shown (the Settings tab's Tab order changes
it), u opens Publish (the green button at the right of the header), r / R refresh, n opens the notifications, p
the profile menu and ? the help, except while a text field has the keyboard; Esc leaves the field, closes a dialog
or the drawer. Ctrl+Q quits. A line of chips (a chart's ranges and its key, Show on the Videos tab, Remove,
Disconnect, Mark all read) is one stop for Tab, and so are a sorting table's headings: Left and Right pick a chip or a
heading, Enter or Space presses it (sorts by it). n puts the keyboard in the notifications drawer and Esc gives it
back; a window with room keeps the tab beside the open drawer, laid out again in what's left.

## Posting to YouTube through its API

YouTube has a second way to post, its own API ([docs/YOUTUBE-API.md](../docs/YOUTUBE-API.md) is the page for the
person; the Python side is `dashboard/youtube_api_tab.py`). In the window it is `src/dashboard/YouTubeApi.tsx`:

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

Its tests (`test/youtube_api.test.tsx`) run against a stand-in for Google that listens inside the Python side
(`test/youtube_api_preload.py`). Nothing in them reaches Google, and this way of posting has never been run
against YouTube itself: the window says so wherever it offers a post.

## Small windows, and nothing to show yet

The window is drawn for 80 columns by 24 rows and up. Under about 96 columns the header puts the profile button and
Refresh, Help and Quit over the tabs (`headerFit` in `src/dashboard/App.tsx`); narrower than 80, the tabs that fit
show whole with ‹ and › for the rest. A tab too tall for the window scrolls.

Until a tab's view arrives it shows one line, "Reading your stats…" (`Reading` in `src/ui/Panels.tsx`), which says
what to do if nothing has come after ten seconds. A table with no rows shows the `empty` words the Python side sends
with it. A call the Python side fails is a pop-up (`Bridge.send`, `Bridge.ask`, `Bridge.failed`): never await a bare
`bridge.call` without a catch.
