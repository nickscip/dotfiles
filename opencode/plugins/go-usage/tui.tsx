import { Plugin } from "@opencode/plugin/tui"
import { createSignal } from "solid-js"

// OpenCode Go allowance meters returned by the server route
// /api/experimental/usage/limits (data.go).
//
//   rolling  -> the 5-hour window
//   weekly   -> resets Monday 00:00 UTC
//   monthly  -> resets with the paid period
//
// `percent` is how much of the limit is USED, so the remaining amount is
// 100 - percent. `limited` flips once the window is exhausted.
// `resetsAt` is epoch milliseconds.

type Meter = {
  percent: number
  limited: boolean
  resetsAt: number
}

type Go = {
  rolling?: Meter
  weekly?: Meter
  monthly?: Meter
}

const WINDOWS = [
  { key: "rolling", label: "5-hour", short: "5h" },
  { key: "weekly", label: "weekly", short: "wk" },
  { key: "monthly", label: "monthly", short: "mo" },
] as const

type WindowKey = (typeof WINDOWS)[number]["key"]

function remaining(meter?: Meter) {
  if (!meter) return "-"
  if (meter.limited) return "limit reached"
  return `${100 - meter.percent}% left`
}

function used(meter?: Meter) {
  if (!meter) return "-"
  return `${meter.percent}% used`
}

function resets(meter?: Meter) {
  if (!meter) return "-"
  return new Date(meter.resetsAt).toLocaleString()
}

function pick(go: Go | undefined, key: WindowKey) {
  return go?.[key]
}

export default Plugin.define({
  id: "opencode.go-usage",
  async setup(context) {
    const [workspace, setWorkspace] = createSignal<string | undefined>(undefined)
    const [go, setGo] = createSignal<Go | undefined>(undefined)
    const [error, setError] = createSignal<string | undefined>(undefined)

    const load = async () => {
      try {
        const res = await context.client.experimental.usage.limits({
          location: context.location,
        })
        // The route answers { location, data } where data is
        // { workspace, go?, budgets }. Tolerate a bare payload too.
        const payload = (res as any)?.data ?? res
        setWorkspace(payload?.workspace?.name)
        setGo(payload?.go)
        setError(payload?.go ? undefined : "not subscribed")
      } catch (err) {
        setGo(undefined)
        setError(err instanceof Error ? err.message : "unavailable")
      }
    }

    await load()
    const timer = setInterval(() => void load(), 60_000)

    // Refresh when the server publishes new limits. Guarded because an
    // unknown event name makes data.on throw, and a throwing setup would
    // disable the whole plugin.
    let stopListening: (() => void) | undefined
    try {
      stopListening = context.data.on("server.usage.limits" as any, () => void load())
    } catch {
      stopListening = undefined
    }

    // Keep the footer readable: only the remaining allowance, one field per
    // window, so it stays short on narrow terminals.
    const summary = () => {
      const current = go()
      if (!current) return error() === "not subscribed" ? "go: not subscribed" : ""
      const parts = WINDOWS.map((w) => {
        const meter = pick(current, w.key)
        if (!meter) return undefined
        if (meter.limited) return `${w.short} LIMITED`
        return `${w.short} ${100 - meter.percent}%`
      }).filter(Boolean)
      return parts.length > 0 ? `go ${parts.join(" ")}` : ""
    }

    const worst = () => {
      const current = go()
      if (!current) return undefined
      const meters = WINDOWS.map((w) => pick(current, w.key)).filter(Boolean) as Meter[]
      if (meters.length === 0) return undefined
      if (meters.some((m) => m.limited)) return "limited" as const
      const min = Math.min(...meters.map((m) => 100 - m.percent))
      if (min <= 20) return "low" as const
      return "ok" as const
    }

    const color = () => {
      const state = worst()
      if (state === "limited") return context.theme.text.feedback.error.base
      if (state === "low") return context.theme.text.feedback.warning.base
      return context.theme.text.muted
    }

    const unregisterFooter = context.ui.slot({
      append: "prompt.footer.status",
      render: () => <text fg={color()}>{summary()}</text>,
    })

    const unregisterHome = context.ui.slot({
      append: "home.footer.status",
      render: () => <text fg={color()}>{summary()}</text>,
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "opencode.go-usage.show",
          title: "OpenCode Go usage",
          group: "OpenCode",
          palette: true,
          slash: { name: "go-usage" },
          run: async () => {
            await load()
            const current = go()
            context.ui.dialog.show(
              () => (
                <box flexDirection="column" gap={1} padding={1}>
                  <text fg={context.theme.text.base}>
                    OpenCode Go usage{workspace() ? ` — ${workspace()}` : ""}
                  </text>
                  {current ? (
                    WINDOWS.map((w) => {
                      const meter = pick(current, w.key)
                      return (
                        <box flexDirection="column">
                          <text fg={meter?.limited ? context.theme.text.feedback.error.base : context.theme.text.base}>
                            {w.label}: {remaining(meter)} ({used(meter)})
                          </text>
                          <text fg={context.theme.text.muted}>resets {resets(meter)}</text>
                        </box>
                      )
                    })
                  ) : (
                    <text fg={context.theme.text.muted}>
                      {error() === "not subscribed"
                        ? "No Go allowance for this account."
                        : `Usage unavailable: ${error() ?? "unknown error"}`}
                    </text>
                  )}
                </box>
              ),
              () => {},
            )
            context.ui.dialog.set({ size: "medium", centered: true })
          },
        },
      ],
    }))

    return () => {
      clearInterval(timer)
      stopListening?.()
      unregisterFooter()
      unregisterHome()
    }
  },
})
