import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { Show, createEffect, createSignal } from "solid-js"

// Shows the checkout a session runs in: the worktree name (when the directory
// is a linked git worktree rather than the main checkout) and the branch.
//
// Read straight from git metadata on disk instead of the VCS service so the
// indicator is correct for every session location, including worktrees that
// were created after the TUI started:
//
//   <dir>/.git is a directory -> main checkout, HEAD lives in .git/HEAD
//   <dir>/.git is a file      -> linked worktree, HEAD lives in the gitdir
//                                named inside that file
//
// Footer text:
//   wt <dir-name> @ <branch>   linked worktree
//   @ <branch>                 main checkout (path is already in the footer)
//   (nothing)                  not a git repository

type GitInfo = {
  branch: string
  linked: boolean
}

const base = (p: string) => p.split("/").filter(Boolean).pop() ?? p

// Keep the footer one line on narrow terminals. The go meter shares this row,
// so cap the worktree name and branch rather than letting the row wrap.
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

async function gitInfo(directory: string): Promise<GitInfo | undefined> {
  try {
    const fs = await import("node:fs/promises")
    const path = await import("node:path")
    const gitPath = path.join(directory, ".git")

    let linked = false
    let headFile = path.join(gitPath, "HEAD")

    try {
      const stat = await fs.stat(gitPath)
      if (stat.isFile()) {
        // Linked worktree: ".git" contains "gitdir: /path/to/.git/worktrees/<name>".
        linked = true
        const contents = await fs.readFile(gitPath, "utf8")
        const match = /^gitdir:\s*(.+)$/m.exec(contents)
        if (!match) return { branch: "?", linked }
        headFile = path.join(match[1].trim(), "HEAD")
      }
    } catch {
      // No .git at all: might be a subdirectory of a repository. Walk up.
      let current = directory
      for (let depth = 0; depth < 25; depth++) {
        const parent = path.dirname(current)
        if (parent === current) return undefined
        current = parent
        try {
          const stat = await fs.stat(path.join(current, ".git"))
          if (stat.isFile()) {
            linked = true
            const contents = await fs.readFile(path.join(current, ".git"), "utf8")
            const match = /^gitdir:\s*(.+)$/m.exec(contents)
            if (!match) return { branch: "?", linked }
            headFile = path.join(match[1].trim(), "HEAD")
          } else {
            headFile = path.join(current, ".git", "HEAD")
          }
          break
        } catch {
          continue
        }
      }
      if (headFile === path.join(gitPath, "HEAD")) return undefined
    }

    const head = (await fs.readFile(headFile, "utf8")).trim()
    const ref = "ref: refs/heads/"
    if (head.startsWith(ref)) return { branch: head.slice(ref.length), linked }
    // Detached HEAD: show the short commit hash.
    return { branch: head.slice(0, 7), linked }
  } catch {
    return undefined
  }
}

function label(info: GitInfo | undefined, directory: string | undefined) {
  if (!info || !directory) return ""
  const branch = clip(info.branch, 32)
  if (info.linked) return `wt ${clip(base(directory), 24)} @ ${branch}`
  return `@ ${branch}`
}

function WorktreeStatus(props: { sessionID?: string; linkedOnly?: boolean }) {
  const context = usePlugin()
  const [info, setInfo] = createSignal<GitInfo | undefined>(undefined)

  const directory = () => {
    const id = props.sessionID
    if (id) {
      const session = context.data.session.get(id)
      if (session?.location?.directory) return session.location.directory
    }
    return context.location?.directory
  }

  createEffect(() => {
    const dir = directory()
    setInfo(undefined)
    if (!dir) return
    let cancelled = false
    void gitInfo(dir).then((next) => {
      if (!cancelled) setInfo(next)
    })
    return () => {
      cancelled = true
    }
  })

  return (
    <Show when={!props.linkedOnly || info()?.linked}>
      <text fg={info()?.linked ? context.theme.text.base : context.theme.text.muted}>{label(info(), directory())}</text>
    </Show>
  )
}

export default Plugin.define({
  id: "opencode.worktree-status",
  async setup(context) {
    const unregisterPrompt = context.ui.slot({
      append: "session.composer.top",
      // Only linked worktrees get their own row: for a main checkout the
      // built-in composer footer already shows "<path>:<branch>".
      render: (input: any) => <WorktreeStatus sessionID={input?.sessionID} linkedOnly />,
    })

    const unregisterHome = context.ui.slot({
      append: "home.footer.status",
      render: () => <WorktreeStatus />,
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "opencode.worktree.show",
          title: "Session worktree",
          group: "OpenCode",
          palette: true,
          slash: { name: "worktree" },
          run: async () => {
            const route: any = context.ui.router.current()
            const sessionID = route?.type === "session" ? route.sessionID : undefined
            const session: any = sessionID ? context.data.session.get(sessionID) : undefined
            const directory: string | undefined = session?.location?.directory ?? context.location?.directory
            const projectID: string | undefined = session?.projectID

            const git = directory ? await gitInfo(directory) : undefined

            let worktrees: { directory: string; strategy?: string }[] = []
            if (projectID) {
              try {
                const res = await context.client.worktree.list({ projectID })
                worktrees = (res as any)?.data ?? []
              } catch {
                worktrees = []
              }
            }

            context.ui.dialog.show(
              () => (
                <box flexDirection="column" gap={1} padding={1}>
                  <text fg={context.theme.text.base}>
                    {git?.linked ? "Git worktree" : git ? "Main checkout" : "Not a git repository"}
                  </text>
                  <box flexDirection="column">
                    <text fg={context.theme.text.muted}>directory</text>
                    <text fg={context.theme.text.base} wrapMode="word">
                      {directory ?? "-"}
                    </text>
                  </box>
                  <text fg={context.theme.text.base}>branch {git?.branch ?? "-"}</text>
                  {worktrees.length > 0 ? (
                    <box flexDirection="column">
                      <text fg={context.theme.text.muted}>OpenCode worktrees ({worktrees.length})</text>
                      {worktrees.map((wt) => (
                        <text fg={wt.directory === directory ? context.theme.text.base : context.theme.text.muted}>
                          {wt.directory === directory ? "• " : "- "}
                          {wt.directory}
                          {wt.strategy ? ` (${wt.strategy})` : ""}
                        </text>
                      ))}
                    </box>
                  ) : undefined}
                </box>
              ),
              () => {},
            )
            context.ui.dialog.set({ size: "xlarge", centered: true })
          },
        },
      ],
    }))

    return () => {
      unregisterPrompt()
      unregisterHome()
    }
  },
})
