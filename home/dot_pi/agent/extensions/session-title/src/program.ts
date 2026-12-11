import { defineProgram, PiApi, PiContext } from "@vh/pi-effect/program"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { cleanTitle, firstExchange, promptOf, SYSTEM_PROMPT, textOf, TITLE_MODEL } from "./core.ts"
import { spec } from "./spec.ts"

export class TitleRequestFailed extends Schema.TaggedError<TitleRequestFailed>()("TitleRequestFailed", {
  cause: Schema.Defect()
}) {}

/** A failed title request is dropped; the next `agent_settled` asks again. */
const retryOnNextSettledRun = Effect.void

/**
 * Titles the session at most once at a time: a call while a request is in
 * flight does nothing. One model request per attempt; attempts happen on
 * session start and after each settled run, until the session has a name.
 */
export class Titler extends Context.Service<Titler, {
  readonly title: Effect.Effect<void, never, PiApi | PiContext>
}>()("session-title/Titler") {
  static readonly layer = Layer.effect(
    Titler,
    Effect.gen(function*() {
      const inFlight = yield* Semaphore.make(1)

      const request = Effect.fn("session-title.request")(function*() {
        const pi = yield* PiApi
        const ctx = yield* PiContext
        if (ctx.mode !== "tui" || pi.getSessionName() !== undefined || ctx.model === undefined) return
        const exchange = firstExchange(ctx.sessionManager.getBranch())
        if (exchange === undefined) return

        const model = ctx.modelRegistry.find(ctx.model.provider, TITLE_MODEL) ?? ctx.model
        const timestamp = yield* Clock.currentTimeMillis
        const reply = yield* Effect.tryPromise({
          try: (signal) =>
            ctx.modelRegistry.complete(model, {
              systemPrompt: SYSTEM_PROMPT,
              messages: [{ role: "user", content: [{ type: "text", text: promptOf(exchange) }], timestamp }]
            }, { signal }),
          catch: (cause) => new TitleRequestFailed({ cause })
        })
        const name = cleanTitle(textOf(reply.content))
        const stillUnnamed = pi.getSessionName() === undefined
        if (name !== undefined && stillUnnamed) pi.setSessionName(name)
      })

      const title = request().pipe(
        inFlight.withPermitsIfAvailable(1),
        Effect.catchTag("TitleRequestFailed", () => retryOnNextSettledRun),
        Effect.asVoid
      )
      return Titler.of({ title })
    })
  )
}

const title = () => Titler.use((titler) => titler.title)

export default defineProgram(spec, Titler.layer, {
  events: {
    session_start: title,
    agent_settled: title
  },
  commands: {},
  tools: {},
  wraps: {}
})
