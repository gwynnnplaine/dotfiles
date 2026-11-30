/**
 * The startup half of an extension: what it subscribes to and registers, with
 * no Effect import. Pi loads every extension entry before its first paint, and
 * a static `effect` import there costs ~110 ms of startup; this module keeps it
 * at ~0. The Effect program (./program.ts) is loaded with `import()` on its
 * first callback, never before.
 *
 * Pi awaits each event handler in turn, `session_start` included, before it
 * finishes starting. An event dispatched `"detached"` resolves at once and runs
 * on a later macrotask, so loading its program never holds Pi's startup chain.
 *
 * `test/startup.test.ts` fails if an extension entry imports anything heavy.
 */
import type {
  AfterProviderResponseEvent,
  AgentEndEvent,
  AgentSettledEvent,
  AgentStartEvent,
  AgentToolResult,
  BeforeAgentStartEvent,
  BeforeAgentStartEventResult,
  ContextEvent,
  ContextEventResult,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ExtensionToolContext,
  InputEvent,
  InputEventResult,
  MessageEndEvent,
  MessageEndEventResult,
  ModelSelectEvent,
  SessionCompactEvent,
  SessionShutdownEvent,
  SessionStartEvent,
  SessionTreeEvent,
  ToolCallEvent,
  ToolCallEventResult,
  ToolResultEvent,
  ToolResultEventResult,
  TurnEndEvent,
  TurnEndEventResult,
  TurnStartEvent
} from "@earendil-works/pi-coding-agent"
import type { Schema } from "@earendil-works/pi-schema"

/** Pi events an extension can subscribe to: the event payload and what a handler may return. */
export interface EventMap {
  readonly session_start: { readonly event: SessionStartEvent; readonly result: undefined }
  readonly session_shutdown: { readonly event: SessionShutdownEvent; readonly result: undefined }
  readonly session_tree: { readonly event: SessionTreeEvent; readonly result: undefined }
  readonly session_compact: { readonly event: SessionCompactEvent; readonly result: undefined }
  readonly context: { readonly event: ContextEvent; readonly result: ContextEventResult }
  readonly before_agent_start: { readonly event: BeforeAgentStartEvent; readonly result: BeforeAgentStartEventResult }
  readonly agent_start: { readonly event: AgentStartEvent; readonly result: undefined }
  readonly agent_end: { readonly event: AgentEndEvent; readonly result: undefined }
  readonly agent_settled: { readonly event: AgentSettledEvent; readonly result: undefined }
  readonly after_provider_response: { readonly event: AfterProviderResponseEvent; readonly result: undefined }
  readonly turn_start: { readonly event: TurnStartEvent; readonly result: undefined }
  readonly turn_end: { readonly event: TurnEndEvent; readonly result: TurnEndEventResult }
  readonly message_end: { readonly event: MessageEndEvent; readonly result: MessageEndEventResult }
  readonly model_select: { readonly event: ModelSelectEvent; readonly result: undefined }
  readonly tool_call: { readonly event: ToolCallEvent; readonly result: ToolCallEventResult }
  readonly tool_result: { readonly event: ToolResultEvent; readonly result: ToolResultEventResult }
  readonly input: { readonly event: InputEvent; readonly result: InputEventResult }
}

export type EventName = keyof EventMap

/**
 * How Pi waits on a handler. `"awaited"`: Pi waits for it and uses its result.
 * `"detached"`: Pi gets `undefined` at once; the handler runs after Pi's emit chain
 * returns. Only events whose result is `undefined` may be detached.
 */
export type Dispatch = "awaited" | "detached"

export type DispatchOf<K extends EventName> = undefined extends EventMap[K]["result"]
  ? [EventMap[K]["result"]] extends [undefined] ? Dispatch : "awaited"
  : "awaited"

export type EventsSpec = { readonly [K in EventName]?: DispatchOf<K> }

export interface CommandSpec {
  readonly description: string
  /** Fixed argument values offered by tab completion. */
  readonly completions: ReadonlyArray<string>
}

export interface ToolSpec<P extends Schema = Schema> {
  readonly label: string
  readonly description: string
  readonly promptSnippet: string
  readonly parameters: P
}

/** Everything Pi must know at load time. Handlers live in the program, keyed by these names. */
export interface Spec {
  readonly name: string
  readonly events: EventsSpec
  readonly commands: Readonly<Record<string, CommandSpec>>
  readonly tools: Readonly<Record<string, ToolSpec>>
}

export const defineSpec = <const S extends Spec>(spec: S): S => spec

/** The event names `S` subscribes to. */
export type SpecEvent<S extends Spec> = keyof S["events"] & EventName

/**
 * A started program: one dispatcher per callback kind over one Effect runtime.
 * Each takes the spec name it was registered under; the program owns the typed handlers.
 */
export interface Started<S extends Spec> {
  readonly event: (name: SpecEvent<S>, payload: unknown, ctx: ExtensionContext) => Promise<unknown>
  readonly command: (name: keyof S["commands"] & string, args: string, ctx: ExtensionCommandContext) => Promise<void>
  readonly tool: (
    name: keyof S["tools"] & string,
    params: unknown,
    signal: AbortSignal | undefined,
    ctx: ExtensionToolContext
  ) => Promise<AgentToolResult<unknown>>
  readonly dispose: () => Promise<void>
}

export interface Program<S extends Spec> {
  readonly start: (pi: ExtensionAPI) => Started<S>
}

export type LoadProgram<S extends Spec> = () => Promise<{ readonly default: Program<S> }>

type AnyHandler = (event: unknown, ctx: ExtensionContext) => Promise<unknown>

/**
 * The Pi extension factory. Registers the spec synchronously; the program is
 * imported once, on its first callback, and its runtime is disposed on
 * `session_shutdown`. Detached handlers queued before shutdown are dropped.
 */
export const defineExtension = <S extends Spec>(spec: S, load: LoadProgram<S>) => (pi: ExtensionAPI): void => {
  let started: Promise<Started<S>> | undefined
  const program = (): Promise<Started<S>> => (started ??= load().then((module) => module.default.start(pi)))

  let shutDown = false
  const detach = (name: SpecEvent<S>, event: unknown, ctx: ExtensionContext): void => {
    setTimeout(() => {
      if (shutDown) return
      program().then(
        (started) => started.event(name, event, ctx),
        (error: unknown) => ctx.ui.notify(`${spec.name}: loading failed:\n${String(error)}`, "error")
      )
    }, 0)
  }

  // SAFETY: ExtensionAPI.on has one overload per event name; EventMap mirrors them, so Pi passes `name`'s payload.
  const on = pi.on.bind(pi) as unknown as (name: EventName, handler: AnyHandler) => void
  // SAFETY: Object.entries widens keys to string; `spec.events` is keyed by SpecEvent<S>.
  const events = Object.entries(spec.events) as ReadonlyArray<[SpecEvent<S>, Dispatch]>
  for (const [name, dispatch] of events) {
    switch (dispatch) {
      case "awaited":
        on(name, async (event, ctx) => (await program()).event(name, event, ctx))
        break
      case "detached":
        on(name, async (event, ctx) => detach(name, event, ctx))
        break
    }
  }

  for (const [name, command] of Object.entries(spec.commands)) {
    pi.registerCommand(name, {
      description: command.description,
      getArgumentCompletions: (prefix) =>
        command.completions.filter((value) => value.startsWith(prefix)).map((value) => ({ value, label: value })),
      handler: async (args, ctx) => (await program()).command(name, args, ctx)
    })
  }

  for (const [name, tool] of Object.entries(spec.tools)) {
    pi.registerTool({
      name,
      label: tool.label,
      description: tool.description,
      promptSnippet: tool.promptSnippet,
      parameters: tool.parameters,
      execute: async (_toolCallId, params, signal, _onUpdate, ctx) => (await program()).tool(name, params, signal, ctx)
    })
  }

  pi.on("session_shutdown", async () => {
    shutDown = true
    if (started !== undefined) await (await started).dispose()
  })
}
