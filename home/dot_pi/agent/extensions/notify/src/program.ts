import { Markdown, type MarkdownTheme } from "@earendil-works/pi-tui"
import { defineProgram } from "@vh/pi-effect/program"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { formatNotification, lastAssistantText, osc777 } from "./core.ts"
import { spec } from "./spec.ts"

/** Renders markdown as bare text: every decoration is dropped. */
const plainTheme: MarkdownTheme = {
  heading: (text) => text,
  link: (text) => text,
  linkUrl: () => "",
  code: (text) => text,
  codeBlock: (text) => text,
  codeBlockBorder: () => "",
  quote: (text) => text,
  quoteBorder: () => "",
  hr: () => "",
  listBullet: () => "",
  bold: (text) => text,
  italic: (text) => text,
  strikethrough: (text) => text,
  underline: (text) => text
}

const RENDER_WIDTH = 80

const plainText = (markdown: string): string =>
  new Markdown(markdown, 0, 0, plainTheme).render(RENDER_WIDTH).join("\n")

export default defineProgram(spec, Layer.empty, {
  events: {
    agent_end: (event) =>
      Effect.sync(() => {
        const text = lastAssistantText(event.messages)
        process.stdout.write(osc777(formatNotification(text === undefined ? "" : plainText(text))))
      })
  },
  commands: {},
  tools: {},
  wraps: {}
})
