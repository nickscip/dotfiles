import { Plugin } from "@opencode/plugin"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { homedir } from "node:os"

// Keeps OpenCode Go traffic under its request-per-minute budget and retries
// rate-limited requests in place, with exponential backoff, so a subagent keeps
// its context instead of being replaced by a fresh one on another provider.
//
// The Go plan shares one 50 RPM allowance across the main agent, every Go
// subagent (in every session), and compaction. State lives on globalThis so all
// plugin instances and sessions share one window.
//
// Configuration:
//   OPENCODE_GO_RPM    requests per minute (default 45, headroom under 50)
//   OPENCODE_GO_STATE  state file read by ~/.local/bin/oc-go-budget
const configured = Number(process.env.OPENCODE_GO_RPM ?? 45)
const LIMIT = Number.isFinite(configured) && configured >= 1 ? Math.floor(configured) : 45
const WINDOW = 60_000
const STATE = process.env.OPENCODE_GO_STATE ?? `${homedir()}/.local/state/opencode/go-throttle.json`

type Shared = { sent: number[]; tail: Promise<void> }

const key = Symbol.for("opencode.go-throttle")
const shared: Shared = ((globalThis as Record<symbol, unknown>)[key] ??= {
  sent: [],
  tail: Promise.resolve(),
} as Shared)

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function persist() {
  try {
    mkdirSync(dirname(STATE), { recursive: true })
    writeFileSync(
      STATE,
      JSON.stringify({ updatedAt: Date.now(), limit: LIMIT, window: WINDOW, sent: shared.sent }),
    )
  } catch {
    // Budget reporting is best effort; never fail a request over it.
  }
}

async function acquire() {
  let release: (() => void) | undefined
  const previous = shared.tail
  shared.tail = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  try {
    for (;;) {
      const now = Date.now()
      while (shared.sent.length > 0 && now - shared.sent[0] >= WINDOW) shared.sent.shift()
      if (shared.sent.length < LIMIT) {
        shared.sent.push(Date.now())
        persist()
        return
      }
      persist()
      // Window is full: wait until the oldest request ages out.
      await sleep(Math.max(25, WINDOW - (now - shared.sent[0]) + 25))
    }
  } finally {
    release?.()
  }
}

export default Plugin.define({
  id: "opencode.go-throttle",
  async setup(context) {
    await context.session.hook(
      "http.request",
      async () => {
        await acquire()
      },
      { providerID: "opencode-go" },
    )

    // Retry a rate-limited Go request in place. Replacing the subagent would
    // start a fresh session and lose its context, so back off instead:
    // 1s, 2s, 4s, 8s ... capped at 30s, with jitter.
    await context.session.hook(
      "retry",
      (event: any) => {
        const status = event.error?.status
        const text = `${event.error?.type ?? ""} ${event.error?.message ?? ""}`
        const limited = status === 429 || /rate.?limit|overloaded|too many requests/i.test(text)
        if (!limited) return
        const attempt = Math.max(1, Number(event.attempt) || 1)
        const base = Math.min(30_000, 1_000 * 2 ** (attempt - 1))
        const delay = Math.round(base * (0.8 + Math.random() * 0.4))
        event.decision = { retry: true, delay }
      },
      { providerID: "opencode-go" },
    )
  },
})
