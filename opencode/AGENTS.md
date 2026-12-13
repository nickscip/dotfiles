# Routing

- Keep the session on its selected model. Do not switch a session's model unless the user asks for a different model explicitly.
- When calling the `subagent` tool, do not pass `model`. Pick an agent; its configuration (or the session) decides the model.
- Lanes:
  - `go-high` — OpenCode Go, DeepSeek Flash `#high` (cheapest, shares the 50 RPM Go budget)
  - `go-low` — OpenCode Go, DeepSeek Flash `#low` (cheapest, simple work)
  - `or-high` — OpenRouter, DeepSeek Flash 1017 `#high` (no Go RPM cost, complex work)
  - `or-low` — OpenRouter, DeepSeek Flash 1017 `#low` (no Go RPM cost, quick lookups)
  - `general` and `explore` have no pinned model: they inherit the session model. Use them for ad-hoc work in a session that is already on the right model.
- Pick lanes by provider budget and task complexity. Do not pass a model or variant to express a thinking level; the agent sets it.
- Before spawning Go lanes, run `oc-go-budget --need <lanes>` (fast). If it exits non-zero, use `or-high`/`or-low` or wait for the reported slot.
- For wide fan-out or when Go is saturated, use `or-high`/`or-low`. While Go lanes are alive or waiting on the budget, send any additional lanes to OpenRouter.
- On a Go 429 do **not** replace the lane with another agent — a new subagent starts with fresh context. Retry in place; the go-throttle plugin applies exponential backoff (1s, 2s, 4s … capped at 30s).
- A subagent spawned from inside a lane inherits that lane's model; one spawned from `general`/`explore` inherits whatever that parent resolved to.
- The Go budget is shared across every session on this machine, not just the current one.
- Load the `subagent-routing` skill for the full lane policy, budget math, and fallback steps.
