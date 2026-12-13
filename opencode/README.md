# OpenCode config

Personal OpenCode (V2) configuration: agent routing between the OpenCode Go
subscription and OpenRouter, compaction settings, and four small plugins.

## Layout

```
opencode/
  opencode.jsonc        # global server config (agents, providers, MCP, policies)
  AGENTS.md             # global agent instructions (routing rules)
  cli.json              # CLI-only settings (plugins, session UI)
  agents/               # custom agents (auditor, grader)
  skills/subagent-routing/SKILL.md
  plugins/
    go-usage/           # TUI footer: Go 5h/weekly/monthly allowance
    worktree/           # TUI: linked-worktree label + /worktree dialog
    route-audit/        # logs model request metadata (NDJSON)
    go-throttle/        # Go RPM sliding window + 429 backoff
bin/
  oc-route-monitor      # tail/check the route audit against policy
  oc-go-budget          # fast pre-flight for the Go request window
```

Not tracked here: `service.json` (background service password), the OpenCode
database, credentials, logs, and TUI state. The `cli.json` entry pointing at the
Orca status plugin is machine-local and can be removed if that plugin is absent.

## Two usage patterns

**Cruising** — one or a few sessions, no subagents. Everything runs on the Go
subscription:

- `build` / `plan`: session model (`opencode-go/deepseek-v4.1-flash`)
- `title`, `summary`: `opencode-go/deepseek-v4.1-flash#low`
- `compaction`: `opencode-go/deepseek-v4-pro#high`
- `general` / `explore`: unpinned, inherit the session model (Go)

**Subagent fan-out** — split work across explicit lanes:

| Agent | Model | Billing | Purpose |
|---|---|---|---|
| `go-high` | `opencode-go/deepseek-v4.1-flash#high` | Go allowance (50 RPM) | complex work, few lanes |
| `go-low` | `opencode-go/deepseek-v4.1-flash#low` | Go allowance (50 RPM) | simple work, few lanes |
| `or-high` | `openrouter/deepseek/deepseek-v4.1-flash-1017#high` | OpenRouter | wide fan-out, complex |
| `or-low` | `openrouter/deepseek/deepseek-v4.1-flash-1017#low` | OpenRouter | wide fan-out, quick |

Rules: never pass `model` to the `subagent` tool; pick an agent. Nested subagents
(`experimental.subagent_depth: 2`) inherit their immediate parent's model, so a
child stays in its parent's lane unless it names another lane's agent.

Before starting Go lanes: `oc-go-budget --need <n>`. On a Go 429, keep the lane;
`go-throttle` retries in place with exponential backoff.

## Compaction

```jsonc
"compaction": {
  "auto": true,
  "background": true,
  "keep": { "tokens": 48000 }
}
```

- `auto` triggers near the context limit.
- `background` writes the summary ahead of time so the session does not pause.
- `keep.tokens` retains 48k of recent conversation verbatim beside the summary.
- `buffer` is unset, so the default 15% applies: on a 1M window, compaction
  starts around 850k tokens.

## Plugins and tools

- **go-usage** — reads `/api/experimental/usage/limits` and shows remaining Go
  allowance in the TUI footer; `/go-usage` opens a detail dialog.
- **worktree** — shows `wt <name> @ <branch>` above the composer for linked git
  worktrees, and `/worktree` shows the full path plus the project's worktrees.
- **route-audit** — server hook that appends one NDJSON line per model request
  and response to `~/.local/state/opencode/route-audit.jsonl`. Metadata only
  (session, agent, kind, model, URL, decoded body subset), never message content.
- **go-throttle** — process-wide sliding window for `opencode-go` requests
  (`OPENCODE_GO_RPM`, default 45), and a `retry` hook that backs off 1s/2s/4s…
  capped at 30s on rate limits.
- **oc-route-monitor** — checks the audit against the lane policy and flags wrong
  providers, missing OpenRouter routing, and non-2xx responses.
- **oc-go-budget** — reads the throttle's window state; `--need N` exits 0 when N
  Go slots are free now, 1 otherwise.

## Install / sync

Copy or symlink the pieces you want under `~/.config/opencode`:

```bash
DOTFILES="$HOME/Developer/Personal/dotfiles"
mkdir -p ~/.config/opencode
ln -sf "$DOTFILES/opencode/opencode.jsonc" ~/.config/opencode/opencode.jsonc
ln -sf "$DOTFILES/opencode/AGENTS.md"     ~/.config/opencode/AGENTS.md
ln -sf "$DOTFILES/opencode/cli.json"      ~/.config/opencode/cli.json
ln -sfn "$DOTFILES/opencode/agents"       ~/.config/opencode/agents
ln -sfn "$DOTFILES/opencode/skills"       ~/.config/opencode/skills
ln -sfn "$DOTFILES/opencode/plugins"      ~/.config/opencode/plugins
ln -sf "$DOTFILES/bin/oc-route-monitor" ~/.local/bin/
ln -sf "$DOTFILES/bin/oc-go-budget"     ~/.local/bin/
```

Symlinking the `plugins` directory replaces any locally installed plugins; the
Orca status plugin lives outside it and is referenced directly from `cli.json`.

## Security notes

- No credentials are stored here. `service.json`, provider keys, OAuth tokens,
  and state are intentionally excluded.
- `opencode.jsonc` contains machine-local absolute paths and non-secret workspace
  identifiers (a Supabase project ref and Slack channel IDs). They grant nothing
  without the matching credentials; replace them for a different workspace.
- `route-audit` writes request metadata only, no prompts or assistant text.
