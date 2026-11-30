import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent"
import { assert, describe, it } from "@effect/vitest"
import { defineExtension, defineSpec, type Started } from "../src/manifest.ts"

type Handler = (event: unknown, ctx: ExtensionContext) => Promise<unknown>

const fakePi = () => {
  const handlers = new Map<string, Array<Handler>>()
  const api = {
    on: (name: string, handler: Handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
    registerCommand: () => {},
    registerTool: () => {}
  }
  const emit = async (name: string) => {
    for (const handler of handlers.get(name) ?? []) await handler({ type: name }, ctx)
  }
  // SAFETY: defineExtension calls only on, registerCommand and registerTool, which the fake implements.
  return { pi: api as unknown as ExtensionAPI, emit }
}

// SAFETY: the fake program below never reads the context.
const ctx = { ui: { notify: () => {} } } as unknown as ExtensionContext

const spec = defineSpec({
  name: "fixture",
  events: { session_start: "detached", agent_end: "awaited" },
  commands: {},
  tools: {}
})

const recordingProgram = (log: Array<string>) => () => {
  log.push("load")
  const started: Started<typeof spec> = {
    event: async (name) => void log.push(name),
    command: async () => {},
    tool: async () => ({ content: [], details: undefined }),
    dispose: async () => void log.push("dispose")
  }
  return Promise.resolve({ default: { start: () => started } })
}

const nextMacrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe("defineExtension", () => {
  it("returns from a detached session_start before loading the program", async () => {
    const log: Array<string> = []
    const { pi, emit } = fakePi()
    defineExtension(spec, recordingProgram(log))(pi)

    await emit("session_start")
    assert.deepStrictEqual(log, [])

    await nextMacrotask()
    await nextMacrotask()
    assert.deepStrictEqual(log, ["load", "session_start"])
  })

  it("loads the program on an awaited event and awaits its handler", async () => {
    const log: Array<string> = []
    const { pi, emit } = fakePi()
    defineExtension(spec, recordingProgram(log))(pi)

    await emit("agent_end")
    assert.deepStrictEqual(log, ["load", "agent_end"])
  })

  it("drops a detached event queued before session_shutdown, and loads nothing", async () => {
    const log: Array<string> = []
    const { pi, emit } = fakePi()
    defineExtension(spec, recordingProgram(log))(pi)

    await emit("session_start")
    await emit("session_shutdown")
    await nextMacrotask()
    assert.deepStrictEqual(log, [])
  })

  it("rejects detaching an event whose result Pi uses", () => {
    defineSpec({
      name: "invalid",
      // @ts-expect-error tool_result returns a ToolResultEventResult, so Pi must await it.
      events: { tool_result: "detached" },
      commands: {},
      tools: {}
    })
  })
})
