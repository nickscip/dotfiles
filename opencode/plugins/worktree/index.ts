import { Plugin } from "@opencode/plugin"

// Server part. Worktree and branch data is read straight from the session's
// directory (git metadata on disk), so the server has nothing to do here.
// This file only makes the directory a valid plugin package; the CLI loads
// the "./tui" export.
export default Plugin.define({
  id: "opencode.worktree-status",
  setup() {},
})
