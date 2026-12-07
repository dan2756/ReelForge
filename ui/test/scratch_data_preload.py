"""For the window's tests on the demo (ui/test/accounts.test.ts, drawer.test.ts, dialogs.test.ts, states.test.ts,
errors.test.ts): the preload named in REELFORGE_INNER_PRELOAD (scripts/shots_preload.py, notes_preload.py,
failing_preload.py), then the demo's stats database in a scratch folder of its own. Every demo window deletes and
writes dashboard/data/demo.db as it starts, and two windows started at once (tests run side by side) found it open in
the other one: on Windows that is an error. Run inside the window's Python side before it starts
(REELFORGE_BRIDGE_PRELOAD)."""

import os
import runpy
import tempfile
from pathlib import Path

runpy.run_path(os.environ["REELFORGE_INNER_PRELOAD"], run_name="preload")

from dashboard import config  # noqa: E402

config.DATA_DIR = Path(tempfile.mkdtemp(prefix="reelforge-demo-data-"))
