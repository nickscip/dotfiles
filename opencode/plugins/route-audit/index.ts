import { Plugin } from "@opencode/plugin"
import { appendFileSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { homedir } from "node:os"
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib"

// Route audit: records model HTTP request/response metadata as NDJSON, with no
// conversation content. The http.request hook runs for every session request,
// including hidden maintenance flows, so it is the ground truth for which
// model/agent/variant/provider routing each request actually used.
//
// Bodies may be compressed (the Go provider uses zstd), so decode by
// content-encoding before parsing. Read the log with
// ~/.local/bin/oc-route-monitor.
const LOG =
  process.env.OPENCODE_ROUTE_AUDIT ??
  `${homedir()}/.local/state/opencode/route-audit.jsonl`

type Body = {
  model?: unknown
  provider?: unknown
  reasoning?: unknown
  reasoning_effort?: unknown
  reasoningEffort?: unknown
  stream?: unknown
  max_tokens?: unknown
  max_completion_tokens?: unknown
  [key: string]: unknown
}

function pick(body: Body | undefined) {
  if (!body) return undefined
  return {
    model: body.model,
    provider: body.provider,
    reasoning: body.reasoning,
    reasoning_effort: body.reasoning_effort,
    reasoningEffort: body.reasoningEffort,
    stream: body.stream,
    max_tokens: body.max_tokens ?? body.max_completion_tokens,
  }
}

function decode(buf: Buffer, encoding: string) {
  const enc = encoding.toLowerCase()
  try {
    if (enc.includes("zstd")) {
      const bun = (globalThis as any).Bun
      if (bun?.zstdDecompressSync) return Buffer.from(bun.zstdDecompressSync(buf)).toString("utf8")
      return undefined
    }
    if (enc.includes("gzip")) return gunzipSync(buf).toString("utf8")
    if (enc.includes("deflate")) return inflateSync(buf).toString("utf8")
    if (enc.includes("br")) return brotliDecompressSync(buf).toString("utf8")
    return buf.toString("utf8")
  } catch {
    return undefined
  }
}

export default Plugin.define({
  id: "opencode.route-audit",
  async setup(context) {
    mkdirSync(dirname(LOG), { recursive: true })

    await context.session.hook("http.request", async (event: any) => {
      try {
        const encoding = event.request?.headers?.get?.("content-encoding") ?? ""
        let body: Body | undefined
        let bodyError: string | undefined
        try {
          const clone = event.request.clone()
          const buf = Buffer.from(await clone.arrayBuffer())
          const text = decode(buf, encoding)
          if (text === undefined) bodyError = `undecodable body (${encoding || "no encoding"})`
          else body = JSON.parse(text) as Body
        } catch (err) {
          bodyError = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
        }

        appendFileSync(
          LOG,
          `${JSON.stringify({
            at: Date.now(),
            event: "request",
            sessionID: event.sessionID,
            agent: event.agent,
            kind: event.kind,
            model: event.model,
            url: event.request?.url,
            encoding: encoding || undefined,
            hasBody: Boolean(event.request?.body),
            bodyError,
            body: pick(body),
          })}\n`,
        )
      } catch {
        // Never break a model request because auditing failed.
      }
    })

    await context.session.hook("http.response", async (event: any) => {
      try {
        appendFileSync(
          LOG,
          `${JSON.stringify({
            at: Date.now(),
            event: "response",
            sessionID: event.sessionID,
            agent: event.agent,
            kind: event.kind,
            model: event.model,
            url: event.request?.url ?? event.response?.url,
            status: event.response?.status,
            retryAfter: event.response?.headers?.get?.("retry-after") ?? undefined,
          })}\n`,
        )
      } catch {
        // ignore
      }
    })
  },
})
