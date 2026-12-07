"""The Settings tab's FAQ (dashboard/faq.py): the honest answer about your AI's model and how hard it thinks (your AI
app decides, and ReelForge offers no setting for it), answers that fit the channel and its AI, folders named the way
you'd find them, and the demo naming nothing on this computer. Opening the answers is tested in
ui/test/settings.test.tsx."""

from __future__ import annotations

import re
import tempfile
import unittest
from pathlib import Path

from dashboard import config, db, demo, faq
from dashboard.tests.window import Window

ROOT = Path(tempfile.gettempdir()) / "ReelForge"


def items(**over) -> list[dict]:
    args = dict(assistant=["claude"], root=ROOT, episodes=ROOT / "episodes", completed=ROOT / "completed videos",
                channel="Night Physics", main=True, several=False, refresh_minutes=30)
    return faq.items(**{**args, **over})


def answer(question: str, **over) -> str:
    return next(i["a"] for i in items(**over) if i["q"].startswith(question))


class FaqTest(unittest.TestCase):
    def test_the_first_answer_says_your_ai_app_decides_and_where_reelforge_cant_control_it(self):
        first = items()[0]
        self.assertEqual(first["q"], "Which model does my AI use, and how hard does it think?")
        a = first["a"]
        self.assertTrue(a.startswith("Your AI app decides that, not ReelForge."))
        for said in ("**Opus at high effort**", "`.claude/settings.local.json`", "never changes it after that",
                     "can't control it everywhere", "Claude desktop app", "already open", "usage limits",
                     "`/model`", "`/effort`", "uses more of your plan"):
            self.assertIn(said, a)
        self.assertNotIn("Codex", a)

    def test_codex_gets_codexs_answers(self):
        a = answer("Which model", assistant=["codex"])
        self.assertTrue(a.startswith("Your AI app decides that, not ReelForge. ReelForge's `.codex/config.toml`"))
        self.assertNotIn("Claude", a)
        made = answer("How do I make a video?", assistant=["codex"])
        self.assertIn("paste it into Codex (`codex` in a terminal) or any other AI", made)
        self.assertNotIn("Claude desktop app", made)
        self.assertIn("`AGENTS.md` for any other AI", answer("My AI doesn't know", assistant=["codex"]))
        unset = answer("Which model", assistant=[])  # a channel not set up yet: both
        self.assertIn("With Codex: ReelForge's `.codex/config.toml`", unset)

    def test_both_ais_get_both_answers(self):
        both = dict(assistant=["claude", "codex"])
        a = answer("Which model", **both)
        self.assertIn("**Opus at high effort**", a)
        self.assertIn("With Codex: ReelForge's `.codex/config.toml`", a)
        self.assertIn("paste it into Claude Code (the **Code** tab in the Claude desktop app, or `claude` in a "
                      "terminal), Codex (`codex` in a terminal) or any other AI", answer("How do I make a video?", **both))
        self.assertIn("your own Claude Code or Codex plan", " ".join(i["a"] for i in items(**both)))

    def test_no_answer_offers_a_setting_for_it(self):
        for assistant in (["claude"], ["codex"], ["claude", "codex"], []):
            text = "\n".join(f"{i['q']}\n{i['a']}" for i in items(assistant=assistant))
            for gone in ("Advanced settings", "**Max**", "**High**", "**Fast**", "Max, High", "the standard",
                         "ultracode", "onboarding", "Settings tab (7) picks"):
                self.assertNotIn(gone, text)
            self.assertIsNone(re.search(r"\b(Max|Fast)\b", text))

    def test_every_question_is_one_line_with_an_answer(self):
        qs = [i["q"] for i in items()]
        self.assertEqual(len(qs), len(set(qs)))
        for i in items():
            self.assertLessEqual(len(i["q"]), 60)
            self.assertNotIn("\n", i["q"])
            self.assertTrue(i["a"].strip())

    def test_folders_are_named_from_the_reelforge_folder_or_in_full(self):
        a = answer("Where are my videos?")
        self.assertIn("in `episodes`", a)
        self.assertIn("goes to `completed videos`", a)
        elsewhere = ROOT.parent / "my videos" / "episodes"
        self.assertIn(f"It names the ReelForge folder (`{ROOT}`)", answer("How do I make a video?"))
        self.assertIn(f"where the ReelForge folder is (`{ROOT}`)", answer("My AI doesn't know"))

    def test_your_ai_starts_from_the_prompt_this_tab_copies_with_nothing_to_drag_in(self):
        made = answer("How do I make a video?")
        self.assertTrue(made.startswith("Press **Copy prompt for your AI** on this tab, under the channel's answers, "
                                        "and paste it into Claude Code (the **Code** tab in the Claude desktop app, "
                                        "or `claude` in a terminal) or any other AI that can work with files on this "
                                        "computer."))
        self.assertIn("so there's nothing to drag in or open first, and asks your AI for your next video", made)
        self.assertIn("**make today's videos** makes the next ones. Each finished video waits on **Publish**.", made)
        unknown = answer("My AI doesn't know")
        self.assertTrue(unknown.startswith("Start it with the prompt from **Copy prompt for your AI** on this tab"))
        self.assertIn("(`CLAUDE.md` for Claude, `AGENTS.md` for any other AI)", unknown)
        self.assertIn("describe your channel in the chat, or give it the path of a file about it", unknown)
        for a in (made, unknown):
            self.assertNotIn("drag a file", a)
            self.assertNotIn("here's my channel", a)
        # a channel not set up yet has no prompt: setting it up comes first
        self.assertTrue(answer("How do I make a video?", assistant=[]).startswith(
            "Set this channel up first (**Set it up** on this tab)."))

    def test_another_channel_asks_for_its_own_next_video_and_brief(self):
        name = "Cool *Epic* Facts"
        made = answer("How do I make a video?", channel=name, main=False, several=True)
        self.assertIn(r"asks your AI for the next Cool \*Epic\* Facts video (the first one, on a new channel)", made)
        self.assertIn("for every channel that posts regularly", made)
        self.assertIn(r"describe Cool \*Epic\* Facts in the chat", answer("My AI doesn't know", channel=name,
                                                                          main=False))

    def test_how_often_an_open_reelforge_reads_the_stats(self):
        self.assertIn("every 30 minutes", answer("Do my stats update"))
        self.assertIn("every 5 minutes", answer("Do my stats update", refresh_minutes=5))
        self.assertNotIn("every 0 minutes", answer("Do my stats update", refresh_minutes=0))

    def test_the_answers_name_this_tabs_background_refresh_switch_and_restart(self):
        self.assertTrue(answer("Do my stats update").startswith("Yes, while **Background refresh** on this tab is on"))
        self.assertTrue(answer("Something isn't working.").startswith("Try **Restart** on this tab first"))
        self.assertIn("`reelforge doctor`", answer("Something isn't working."))

    def test_the_posting_answers_say_who_presses_and_how_far_each_way_is_tested(self):
        # Nothing is posted without your press. The two optional ways are said to be optional and to be tested on
        # copies and a stand-in only, as their own pages say: no answer claims they work on the live sites.
        post = answer("Does ReelForge post for me?")
        self.assertTrue(post.startswith("Not by itself, and never without your press."))
        self.assertIn("Under **BY HAND**, each platform's button opens its upload page", post)
        self.assertIn("Your AI never posts.", post)
        extension = answer("What does the browser extension do?")
        self.assertTrue(extension.startswith("It is optional."))
        self.assertIn("then stops for you to check it", extension)
        self.assertIn("tested against copies of the upload pages, not yet on the live sites", extension)
        self.assertIn("`docs/EXTENSION.md`", extension)
        who = answer("Who presses Post?")
        self.assertTrue(who.startswith("You do."))
        # A post started in ReelForge's question and one started in the extension's popup: each has its own
        # switch for the press, and the answer names both.
        for said in ("**Press Post for me**", "**Stop before the Post button** switched off in ReelForge's question",
                     "your yes in your browser", "**Press Post for me on …** ticked in the extension's popup",
                     "Never on X.", "ReelForge has no command for it", "your AI is told never to post"):
            self.assertIn(said, who)
        api = answer("Can ReelForge upload to YouTube through its API?")
        self.assertIn("a Google Cloud project you make yourself", api)
        self.assertIn("when you press it on **Publish**", api)
        self.assertIn("tested against a stand-in for Google and has never uploaded to YouTube itself", api)
        self.assertIn("`docs/YOUTUBE-API.md`", api)
        text = "\n".join(i["a"] for i in items())
        for gone in ("never posts, uploads or sends", "posts for you", "posted for you", "\u2014"):
            self.assertNotIn(gone, text)
        # The words are the window's own: the Publish tab's heading and button, and the question's switch.
        from dashboard import posting_tab

        window = Path(faq.__file__).resolve().parent.parent / "ui" / "src" / "dashboard"
        drawn = "".join((window / name).read_text("utf-8") for name in ("posting.ts", "publish.ts"))
        for words in ("BY HAND", '"post-go", x, y, "Post…"', "Stop before the Post button"):
            self.assertIn(words, drawn)
        self.assertIn("Press Post for me", posting_tab.HOW_PRESS)
        popup = (window.parent.parent.parent / "extension" / "popup" / "popup.js").read_text("utf-8")
        self.assertIn("`Press Post for me on ${", popup)
        # What an update and a move leave to do in the browser, as docs/EXTENSION.md has it.
        self.assertIn("press Reload on its card on your browser's extensions page", answer("How do I update"))
        self.assertIn("load it again from the new folder afterwards", answer("Can I move the ReelForge folder?"))

    def test_the_demo_names_nothing_on_this_computer(self):
        text = "\n".join(i["a"] for i in items(demo=True))
        self.assertNotIn(str(ROOT), text)
        self.assertRegex(text, r"`(C:\\Users\\you\\ReelForge|~/ReelForge)`")


class SettingsViewTest(unittest.TestCase):
    def test_the_settings_tab_gets_the_faq_and_no_setting_for_your_ais_reasoning(self):
        tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        self.addCleanup(setattr, db, "_path", db._path)
        db.init(Path(tmp.name) / "demo.db")
        demo.seed()
        w = Window(config.load_config(), demo.platforms(), tab="settings")
        self.addCleanup(w.close)
        self.assertTrue(w.until(lambda: w.view("settings") is not None))
        view = w.view("settings")
        self.assertEqual([i["q"] for i in view["faq"]], [i["q"] for i in items()])
        self.assertNotIn("ai", view)
        self.assertFalse(hasattr(w.svc, "set_reasoning") or hasattr(w.svc, "advanced_info"))


if __name__ == "__main__":
    unittest.main()
