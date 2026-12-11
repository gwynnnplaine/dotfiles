import { createReadToolDefinition } from "@earendil-works/pi-coding-agent"
import { assert, describe, it } from "@effect/vitest"
import {
  defineSpec,
  type EventHandler,
  type EventMap,
  type EventName,
  type Host,
  type Notifies,
  register,
  type Started
} from "../src/manifest.ts"

/** The context events carry in these tests: only what a failed load reports through. */
const ctx: Notifies = { ui: { notify: () => {} } }

/** Events to emit, each keyed by its name so its payload type is that event's. */
type Emitted = { readonly [K in EventName]?: EventMap[K]["event"] }

/**
 * A Host that records each handler with its event name; `emit` calls, in
 * registration order, those whose event it was given, as Pi does.
 */
const fakeHost = () => {
  const calls: Array<(emitted: Emitted) => Promise<void>> = []
  const host: Host<Notifies> = {
    on: <K extends EventName>(name: K, handler: EventHandler<K, Notifies>) => {
      calls.push(async (emitted) => {
        const event = emitted[name]
        if (event !== undefined) await handler(event, ctx)
      })
    },
    registerCommand: () => {},
    registerTool: () => {}
  }
  const emit = async (emitted: Emitted) => {
    for (const call of calls) await call(emitted)
  }
  return { host, emit }
}

const sessionStart: EventMap["session_start"]["event"] = { type: "session_start", reason: "startup" }
const sessionShutdown: EventMap["session_shutdown"]["event"] = { type: "session_shutdown", reason: "quit" }
const agentEnd: EventMap["agent_end"]["event"] = { type: "agent_end", messages: [] }

const spec = defineSpec({
  name: "fixture",
  events: { session_start: "detached", agent_end: "awaited" },
  commands: {},
  tools: {},
  wraps: {}
})

const recordingProgram = (log: Array<string>) => () => {
  log.push("load")
  const started: Started<typeof spec, Notifies> = {
    event: async (name) => void log.push(name),
    command: async () => {},
    tool: async () => ({ content: [], details: undefined }),
    wrap: async (_name, _params, builtin) => builtin(),
    dispose: async () => void log.push("dispose")
  }
  return Promise.resolve(started)
}

const nextMacrotask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe("register", () => {
  it("returns from a detached session_start before loading the program", async () => {
    const log: Array<string> = []
    const { host, emit } = fakeHost()
    register(spec, host, recordingProgram(log))

    await emit({ session_start: sessionStart })
    assert.deepStrictEqual(log, [])

    await nextMacrotask()
    await nextMacrotask()
    assert.deepStrictEqual(log, ["load", "session_start"])
  })

  it("loads the program on an awaited event and awaits its handler", async () => {
    const log: Array<string> = []
    const { host, emit } = fakeHost()
    register(spec, host, recordingProgram(log))

    await emit({ agent_end: agentEnd })
    assert.deepStrictEqual(log, ["load", "agent_end"])
  })

  it("drops a detached event queued before session_shutdown, and loads nothing", async () => {
    const log: Array<string> = []
    const { host, emit } = fakeHost()
    register(spec, host, recordingProgram(log))

    await emit({ session_start: sessionStart })
    await emit({ session_shutdown: sessionShutdown })
    await nextMacrotask()
    assert.deepStrictEqual(log, [])
  })

  it("rejects detaching an event whose result Pi uses", () => {
    const invalid = defineSpec({
      name: "invalid",
      // @ts-expect-error tool_result returns a ToolResultEventResult, so Pi must await it.
      events: { tool_result: "detached" },
      commands: {},
      tools: {},
      wraps: {}
    })
    assert.strictEqual(invalid.name, "invalid") // the type error above is the real check
  })

  it("replaces a wrapped built-in with Pi's own definition of it", () => {
    const wrapping = defineSpec({ name: "wrapping", events: {}, commands: {}, tools: {}, wraps: { read: true } })
    const registered: Array<{ readonly name: string; readonly parameters: unknown; readonly description: string }> = []
    const host: Host<Notifies> = {
      on: () => {},
      registerCommand: () => {},
      registerTool: ({ name, parameters, description }) => void registered.push({ name, parameters, description })
    }
    register(wrapping, host, () => Promise.reject(new Error("registration loads no program")))

    const { name, parameters, description } = createReadToolDefinition("/")
    assert.deepStrictEqual(registered, [{ name, parameters, description }])
  })
})
