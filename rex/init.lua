-- Translated from ghostty/config so the same keys work after the Ghostty -> Rex migration.
rex.bind("ctrl+shift+r", "client.config.reload")

rex.bind("ctrl+shift+h", "pane.split", { direction = "left" })
rex.bind("ctrl+shift+l", "pane.split", { direction = "right" })
rex.bind("ctrl+shift+k", "pane.split", { direction = "up" })
rex.bind("ctrl+shift+j", "pane.split", { direction = "down" })

rex.bind("ctrl+h", "pane.focus", { direction = "left" })
rex.bind("ctrl+l", "pane.focus", { direction = "right" })
rex.bind("ctrl+k", "pane.focus", { direction = "up" })
rex.bind("ctrl+j", "pane.focus", { direction = "down" })

-- Ghostty moved splits by 15 cells; Rex resizes by a percentage of the split.
rex.bind("alt+cmd+h", "pane.resize", { direction = "left", amount = 15 })
rex.bind("alt+cmd+l", "pane.resize", { direction = "right", amount = 15 })
rex.bind("alt+cmd+k", "pane.resize", { direction = "up", amount = 15 })
rex.bind("alt+cmd+j", "pane.resize", { direction = "down", amount = 15 })
rex.bind("alt+cmd+e", "pane.balance")

rex.bind("cmd+enter", "pane.zoom")

-- Bring panes back after a restart. Claude Code resumes through Rex's built-in rule
-- (needs the hook from `rex skill setup`); the two rules below cover OpenCode and Neovim.

-- OpenCode doesn't report a resume command yet, so detect it and reopen its last session.
rex.set("resume.trust.opencode_continue", {
  command = { "opencode" },
  run     = { "opencode", "--yolo", "--continue" },
  -- "drop" allows these flags when detecting; run above decides what comes back, so a
  -- resumed `opencode --yolo --continue` is detected again after the next restart.
  flags   = { ["--yolo"] = "drop", ["--continue"] = "drop", ["-c"] = "drop" },
  detect  = true,
})

-- Neovim reports `nvim -S <session>` itself (see ~/.config/nvim/init.lua). Only trust
-- session files in this folder, since -S runs the file as a script.
rex.set("resume.trust.nvim", {
  command = { "nvim", "-S", rex.match.under("~/.local/state/nvim/sessions") },
})
