import { Plugin } from "@opencode/plugin"

// Server part. The usage data comes from the OpenCode server's
// /api/experimental/usage/limits route, so there is nothing to do here.
// This file exists so the package is a valid plugin package: the CLI loads
// the "./tui" export for the terminal UI.
export default Plugin.define({
  id: "opencode.go-usage",
  setup() {},
})
