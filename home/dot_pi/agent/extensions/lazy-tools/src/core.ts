import type { AgentEndEvent } from "@earendil-works/pi-coding-agent"
import type { SystemMessage } from "@earendil-works/pi-ai"
import type { Group } from "./groups.ts"

type AgentMessage = AgentEndEvent["messages"][number]

const isToolChange = (message: AgentMessage): message is SystemMessage =>
  "role" in message && message.role === "system" && ("toolsAdded" in message || "toolsRemoved" in message)

/** Tool names the branch has declared, replayed from Pi's tool-change records; undefined when it has none. */
export const declaredTools = (messages: ReadonlyArray<AgentMessage>): ReadonlySet<string> | undefined => {
  let tools: Set<string> | undefined
  for (const message of messages.filter(isToolChange)) {
    tools ??= new Set()
    for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name)
    for (const tool of message.toolsAdded ?? []) tools.add(tool.name)
  }
  return tools
}

export interface Branch {
  /** Tools registered in this session, by any extension. */
  readonly installed: ReadonlySet<string>
  /** Tools currently declared to the model. */
  readonly active: ReadonlyArray<string>
  readonly history: History
}

/** What a branch's transcript says about its tools. */
export type History =
  /** No messages yet. */
  | { readonly _tag: "Fresh" }
  /** Tool-change records declared exactly these tools. */
  | { readonly _tag: "Declared"; readonly tools: ReadonlySet<string> }
  /** Messages but no tool-change records: a branch from before lazy-tools. */
  | { readonly _tag: "Unrecorded" }

export const historyOf = (messages: ReadonlyArray<AgentMessage>): History => {
  if (messages.length === 0) return { _tag: "Fresh" }
  const tools = declaredTools(messages)
  return tools === undefined ? { _tag: "Unrecorded" } : { _tag: "Declared", tools }
}

/**
 * The active tool list for a branch, or undefined to leave it alone.
 *
 * - A fresh branch starts with each installed group behind its loader.
 * - A branch with tool-change records keeps what it declared: a group it
 *   enabled stays enabled and its loader stays hidden.
 * - An old branch without records keeps every tool, so resuming it does not
 *   rewrite its prompt cache.
 * - A group with none of its tools installed hides its loader.
 */
export const selectTools = (groups: ReadonlyArray<Group>, branch: Branch): ReadonlyArray<string> | undefined => {
  if (branch.history._tag === "Unrecorded") return undefined
  const declared = branch.history._tag === "Declared" ? branch.history.tools : undefined
  const hidden = new Set<string>()
  const loaders: Array<string> = []
  for (const group of groups) {
    const tools = group.tools.filter((name) => branch.installed.has(name))
    const isEnabled = tools.length > 0 && tools.every((name) => declared?.has(name) === true)
    if (tools.length === 0 || isEnabled) {
      hidden.add(group.loader)
    } else {
      for (const name of tools) hidden.add(name)
      loaders.push(group.loader)
    }
  }
  return [...new Set([...branch.active.filter((name) => !hidden.has(name)), ...loaders])]
}

export type Enable =
  | { readonly _tag: "Missing"; readonly missing: ReadonlyArray<string> }
  | { readonly _tag: "Enabled"; readonly active: ReadonlyArray<string> }

/** Declares a group's tools in place of its loader, if every tool is installed. */
export const enableGroup = (group: Group, installed: ReadonlySet<string>, active: ReadonlyArray<string>): Enable => {
  const missing = group.tools.filter((name) => !installed.has(name))
  if (missing.length > 0) return { _tag: "Missing", missing }
  return { _tag: "Enabled", active: [...new Set([...active.filter((name) => name !== group.loader), ...group.tools])] }
}
