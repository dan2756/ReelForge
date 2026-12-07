// A demo window's stats database in a scratch folder of its own (scratch_data_preload.py): every demo window writes
// dashboard/data/demo.db as it starts, and windows started side by side found it open in another one.

import { join } from "node:path"
import { ROOT } from "../src/bridge.ts"

/** What to give window() (helpers.ts) for a demo on its own database, after `preload` (the screenshots' sample data
 * unless given: a file in ui/test, or a path from the ReelForge folder). */
export function ownData(preload = "scripts/shots_preload.py"): Record<string, string> {
  return {
    REELFORGE_BRIDGE_PRELOAD: join(ROOT, "ui", "test", "scratch_data_preload.py"),
    REELFORGE_INNER_PRELOAD: preload.includes("/") ? join(ROOT, preload) : join(ROOT, "ui", "test", preload),
  }
}
