import { buildSessionContext } from "@earendil-works/pi-coding-agent"
import { defineProgram, PiApi, PiContext } from "@vh/pi-effect/program"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { absurd } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { enableGroup, enableTriggered, historyOf, selectTools } from "./core.ts"
import { GITHUB, type Group, GROUPS, RECALL, REX, UI } from "./groups.ts"
import { spec } from "./spec.ts"

const installedTools = PiApi.useSync((pi) => new Set(pi.getAllTools().map((tool) => tool.name)))

/** Puts the branch's groups behind their loaders (see selectTools). One transcript replay per call. */
const select = () =>
  Effect.gen(function*() {
    const pi = yield* PiApi
    const ctx = yield* PiContext
    const { messages } = buildSessionContext(ctx.sessionManager.getBranch())
    const tools = selectTools(GROUPS, {
      installed: yield* installedTools,
      active: pi.getActiveTools(),
      history: historyOf(messages)
    })
    if (tools !== undefined) pi.setActiveTools([...tools])
  })

/**
 * Selection runs before the session's first agent run, not at `session_start`,
 * so loading this program never holds Pi's startup. Pi applies a
 * `setActiveTools` made in `before_agent_start` to that same run.
 */
export class FirstRun extends Context.Service<FirstRun, {
  readonly select: Effect.Effect<void, never, PiApi | PiContext>
}>()("lazy-tools/FirstRun") {
  static readonly layer = Layer.effect(
    FirstRun,
    Effect.gen(function*() {
      const selected = yield* Ref.make(false)
      const selectOnce = Effect.gen(function*() {
        const alreadySelected = yield* Ref.getAndSet(selected, true)
        if (!alreadySelected) yield* select()
      })
      return FirstRun.of({ select: selectOnce })
    })
  )
}

/** Enables the groups a user prompt triggers (see enableTriggered); Pi applies it to the run starting now. */
const trigger = (prompt: string) =>
  Effect.gen(function*() {
    const pi = yield* PiApi
    const tools = enableTriggered(GROUPS, prompt, yield* installedTools, pi.getActiveTools())
    if (tools !== undefined) pi.setActiveTools([...tools])
  })

const enable = (group: Group) => () =>
  Effect.gen(function*() {
    const pi = yield* PiApi
    const result = enableGroup(group, yield* installedTools, pi.getActiveTools())
    switch (result.kind) {
      case "Missing":
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Not installed in this session: ${result.missing.join(", ")}.` }],
          details: { missing: result.missing }
        }
      case "Enabled":
        pi.setActiveTools([...result.active])
        return {
          content: [{ type: "text" as const, text: `Enabled: ${group.tools.join(", ")}.` }],
          details: { enabled: group.tools }
        }
      default:
        return absurd<never>(result)
    }
  })

export default defineProgram(spec, FirstRun.layer, {
  events: {
    // Select first: on a fresh branch it would put a just-triggered group back behind its loader.
    before_agent_start: (event) =>
      Effect.gen(function*() {
        yield* FirstRun.use((firstRun) => firstRun.select)
        if (event.messageType === "user") yield* trigger(event.prompt)
      }),
    session_tree: select
  },
  commands: {},
  tools: {
    [UI.loader]: enable(UI),
    [GITHUB.loader]: enable(GITHUB),
    [RECALL.loader]: enable(RECALL),
    [REX.loader]: enable(REX)
  },
  wraps: {}
})
