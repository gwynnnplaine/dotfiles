/**
 * Typed fixtures for extension tests: complete Pi messages and session entries
 * with neutral metadata, so tests state only the fields under test.
 */
import type { CustomEntry, SessionMessageEntry } from "@earendil-works/pi-coding-agent"
import type { AssistantMessage, SystemMessage, ToolResultMessage, Usage, UserMessage } from "@earendil-works/pi-ai"

const usage: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
}

export const userMessage = (content: UserMessage["content"]): UserMessage => ({ role: "user", content, timestamp: 0 })

export const assistantMessage = (content: AssistantMessage["content"]): AssistantMessage => ({
  role: "assistant",
  content,
  api: "anthropic-messages",
  provider: "anthropic",
  model: "fixture",
  usage,
  stopReason: "stop",
  timestamp: 0
})

export const toolResultMessage = (
  fields: Pick<ToolResultMessage, "toolCallId" | "toolName"> & Partial<ToolResultMessage>
): ToolResultMessage => ({ role: "toolResult", content: [], isError: false, timestamp: 0, ...fields })

export const systemMessage = (fields: Omit<SystemMessage, "role" | "content" | "timestamp">): SystemMessage => ({
  role: "system",
  content: "",
  timestamp: 0,
  ...fields
})

export const customEntry = (customType: string, data: unknown, id = "fixture"): CustomEntry => ({
  type: "custom",
  id,
  parentId: null,
  timestamp: "1970-01-01T00:00:00.000Z",
  customType,
  data
})

export const messageEntry =(message: SessionMessageEntry["message"], id = "fixture"): SessionMessageEntry => ({
  type: "message",
  id,
  parentId: null,
  timestamp: "1970-01-01T00:00:00.000Z",
  message
})
