import type { AgentEndEvent } from "@earendil-works/pi-coding-agent"
import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai"

type AgentMessage = AgentEndEvent["messages"][number]

export interface Notification {
  readonly title: string
  readonly body: string
}

/** Longest body, in characters, including the ellipsis. */
export const MAX_BODY = 200

const isAssistant = (message: AgentMessage): message is AssistantMessage =>
  "role" in message && message.role === "assistant"

const isText = (part: AssistantMessage["content"][number]): part is TextContent => part.type === "text"

/** The text of the last assistant message; undefined when it has none (only tool calls or thinking). */
export const lastAssistantText = (messages: ReadonlyArray<AgentMessage>): string | undefined => {
  const last = messages.findLast(isAssistant)
  const text = last?.content.filter(isText).map((part) => part.text).join("\n").trim()
  return text === undefined || text === "" ? undefined : text
}

/**
 * The notification for a reply rendered to plain text. Control characters (C0,
 * DEL and C1) are dropped: BEL, ESC or ST in the body would end the OSC
 * sequence early.
 */
export const formatNotification = (plain: string): Notification => {
  const normalized = plain.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim()
  if (normalized === "") return { title: "Ready for input", body: "" }
  const body = normalized.length > MAX_BODY ? `${normalized.slice(0, MAX_BODY - 1)}…` : normalized
  return { title: "π", body }
}

/** OSC 777: ESC ] 777 ; notify ; title ; body BEL */
export const osc777 = ({ title, body }: Notification): string => `\x1b]777;notify;${title};${body}\x07`
