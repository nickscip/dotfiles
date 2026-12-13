---
name: Subagent Routing
description: Plan parallel subagent lanes across OpenCode Go (50 RPM budget) and OpenRouter, with low/high thinking levels. Use when a task should be split into several subagents, fanned out, or run in parallel lanes, and when deciding which lanes go on the Go subscription versus OpenRouter.
---

# Subagent routing

Use this whenever work is split into subagents or parallel lanes. The goal is to
spend Go allowance where it is cheapest, keep the 50 RPM Go budget under the cap,
and pick the thinking level per lane.

## Lanes

| Agent     | Provider / model                                | Effort | Billing           | RPM                     |
| --------- | ----------------------------------------------- | ------ | ----------------- | ----------------------- |
| `go-low`  | `opencode-go/deepseek-v4.1-flash`               | low    | Go allowance      | shares 50 RPM           |
| `go-high` | `opencode-go/deepseek-v4.1-flash`               | high   | Go allowance      | shares 50 RPM           |
| `or-low`  | `openrouter/deepseek/deepseek-v4.1-flash-1017`  | low    | OpenRouter credit | none (provider limits)  |
| `or-high` | `openrouter/deepseek/deepseek-v4.1-flash-1017`  | high   | OpenRouter credit | none (provider limits)  |

`general` and `explore` have no pinned model: they inherit the session model. Use
them for ad-hoc work inside a session that is already on the model you want.

Never pass `model` to the `subagent` tool. The agent above already sets provider,
model, and effort, and an explicit model override breaks the routing policy (the
`opencode` Console provider is denied, so such an override fails or lands on the
wrong lane).

Also on Go: `build`/`plan` (session default), `title` and `summary`
(`opencode-go/deepseek-v4.1-flash#low`), and `compaction`
(`opencode-go/deepseek-v4-pro#high`).

## RPM budget

- The cap is 50 requests per minute for the whole Go provider — the main agent,
  every Go subagent (in every session), and compaction all share it.
- One **request** is one model step, not one subagent. A lane that reads a file,
  runs a command, and writes a patch is ~4 requests. A 10-step lane is 10.
- Budget 10 RPM for the main agent and compaction, leaving ~30 RPM for Go lanes.
  The `go-throttle` plugin smooths actual Go traffic to `OPENCODE_GO_RPM`
  (default 45), so bursts queue instead of returning 429. Its window is shared by
  every session on this machine.

Pre-flight (milliseconds, run it before spawning Go lanes):

```bash
oc-go-budget --need 2     # exit 0 = 2 slots free now; exit 1 = not enough
oc-go-budget             # human-readable used/free and next-slot time
```

If `--need` fails, put the new lanes on `or-high`/`or-low` or wait for the
reported slot. Do not start Go lanes just to have them queue behind the window.

Rules of thumb:

| Situation                                   | Lane choice                                  |
| ------------------------------------------- | -------------------------------------------- |
| 1–3 lanes, budget matters                    | `go-high` / `go-low`                         |
| 4+ lanes in parallel, or uncertain duration  | `or-high` / `or-low` (OpenRouter)            |
| Complex reasoning, needs quality             | `go-high` or `or-high`                       |
| Mechanical edit, search, extraction          | `go-low` or `or-low`                         |
| Long run with many tool steps                | OpenRouter (does not consume Go RPM)         |
| Mixed                                         | 1–2 Go lanes + the rest OpenRouter           |

Wide fan-out belongs on OpenRouter. Go lanes are for a handful of parallel tasks
where the dollar saving is worth the shared RPM budget.

## Workflow

1. Decompose the work into independent lanes and number them.
2. For each lane, pick an agent from the table (complexity + budget), not a model.
3. Before Go lanes, check the budget with `oc-go-budget --need <n>`. If it fails,
   put those lanes on `or-high`/`or-low`, or wait for the reported slot.
4. Launch all lanes in one turn with the `subagent` tool, `agent` set per lane and
   no `model` field.
5. If a Go lane hits 429 / rate-limit / "overloaded": **keep the lane**. Do not
   replace it with another agent — a new subagent starts with fresh context and
   loses its work. The go-throttle plugin retries the same request in place with
   exponential backoff (1s, 2s, 4s … capped at 30s). Send a follow-up to the same
   subagent if it went idle, and avoid tight manual retries.
6. While Go lanes are alive or waiting on the budget, launch any **additional**
   lanes on OpenRouter. Never migrate an existing lane.
7. Subagents spawned from inside a lane inherit that lane's model; ones spawned
   from `general`/`explore` inherit what that parent resolved to. Keep children in
   the lane the parent was started on.
8. Verify routing when it matters:
   `~/.local/bin/oc-route-monitor --since 10`
   Expect `go-*` lanes as `opencode-go`, `or-*` as `openrouter`, and no
   `opencode/…` lines.

## Prompt pattern

Say this rather than describing thinking levels:

> Split into lanes 1–N and run them in parallel with subagents:
> `go-high` for lanes 1–2 (complex), `go-low` for lane 3, `or-high` for lanes 4–5
> (complex), `or-low` for lane 6. Do not pass a model; the agents are preconfigured.

If the user asks for "higher/lower thinking", translate it into the agent choice
above. Do not pass a model or variant to achieve it.
