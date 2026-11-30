import type { AssistantMessage, TextContent, UserMessage } from "@earendil-works/pi-ai"
import type { SessionEntry } from "@earendil-works/pi-coding-agent"

export const TITLE_MODEL = "claude-haiku-5-5"

export const SYSTEM_PROMPT = `You title coding-agent conversations for a sidebar.
Reply with the title only: 2 to 5 words, sentence case, no quotes, no trailing period.
Name the task (what is being changed, fixed or investigated), not the tools or the agent.`

/** Characters of each side of the exchange sent to the model: ~900 tokens at most. */
export const MAX_USER_CHARS = 2000
export const MAX_ASSISTANT_CHARS = 1500
export const MAX_TITLE_CHARS = 60

export interface Exchange {
  readonly user: string
  readonly assistant: string
}

type Content = UserMessage["content"] | AssistantMessage["content"]

const isText = (part: Content[number] | string): part is TextContent =>
  typeof part !== "string" && part.type === "text"

export const textOf = (content: Content): string =>
  typeof content === "string" ? content : content.filter(isText).map((part) => part.text).join("\n")

/** Expanded skills and prompt templates bury the ask; keep the person's words. */
export const stripBlobs = (text: string): string =>
  text.replace(/<(skill|file|context)[^>]*>[\s\S]*?<\/\1>/g, " ").replace(/\s+/g, " ").trim()

/** The first user message and the assistant reply after it; undefined until both have text. */
export const firstExchange = (entries: ReadonlyArray<SessionEntry>): Exchange | undefined => {
  let user = ""
  for (const entry of entries) {
    if (entry.type !== "message" || !("role" in entry.message)) continue
    const message = entry.message
    if (user === "" && message.role === "user") user = stripBlobs(textOf(message.content))
    else if (user !== "" && message.role === "assistant") {
      const assistant = textOf(message.content).trim()
      if (assistant !== "") {
        return { user: user.slice(0, MAX_USER_CHARS), assistant: assistant.slice(0, MAX_ASSISTANT_CHARS) }
      }
    }
  }
  return undefined
}

export const promptOf = ({ user, assistant }: Exchange): string => `Request:\n${user}\n\nFirst reply:\n${assistant}`

/** The model's first line without quotes, heading marks or a trailing period; undefined if nothing is left. */
export const cleanTitle = (reply: string): string | undefined => {
  const title = (reply.split("\n")[0] ?? "").replace(/^["'`#\s]+|["'`.\s]+$/g, "").slice(0, MAX_TITLE_CHARS)
  return title === "" ? undefined : title
}
