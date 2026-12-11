import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { defineProgram, PiToolContext } from "@vh/pi-effect/program"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { homedir } from "node:os"
import { bashToAwait, MAX_WAIT_MS, type RunningBash } from "./core.ts"
import { spec } from "./spec.ts"

interface Running {
  readonly command: string
  readonly done: Deferred.Deferred<void>
}

/**
 * The bash calls of this session that have started and not ended, fed by
 * Pi's tool_execution_start/end events. Pi emits every start of a batch
 * before it executes any call, so a read sees all of its batch's bash calls.
 */
export class RunningBashes extends Context.Service<RunningBashes, {
  readonly started: (id: string, command: string) => Effect.Effect<void>
  readonly ended: (id: string) => Effect.Effect<void>
  readonly running: Effect.Effect<ReadonlyArray<RunningBash>>
  /** Waits until every bash in `ids` has ended; one that already ended is not waited for. */
  readonly awaitEnded: (ids: ReadonlyArray<string>) => Effect.Effect<void>
}>()("read-after-bash/RunningBashes") {
  static readonly layer = Layer.effect(
    RunningBashes,
    Effect.gen(function*() {
      const running = yield* Ref.make<ReadonlyMap<string, Running>>(new Map())
      return RunningBashes.of({
        started: (id, command) =>
          Effect.flatMap(Deferred.make<void>(), (done) =>
            Ref.update(running, (map) => new Map([...map, [id, { command, done }]]))),
        ended: (id) =>
          Effect.flatMap(Ref.modify(running, (map) => {
            const rest = new Map(map)
            rest.delete(id)
            return [map.get(id), rest] as const
          }), (call) => call === undefined ? Effect.void : Deferred.succeed(call.done, undefined)),
        running: Effect.map(Ref.get(running), (map) => [...map].map(([id, call]) => ({ id, command: call.command }))),
        awaitEnded: (ids) =>
          Effect.flatMap(Ref.get(running), (map) =>
            Effect.forEach(
              ids.flatMap((id) => map.get(id)?.done ?? []),
              Deferred.await,
              { discard: true }
            ))
      })
    })
  )
}

/** The absolute path a `read` resolves, as Pi resolves it: `@` stripped, `~` expanded, relative to cwd. */
const readPath = (input: string, cwd: string) =>
  Effect.map(Path.Path, (path) => path.resolve(cwd, input.replace(/^@/, "").replace(/^~(?=\/|$)/, homedir())))

/**
 * Waits for the running bash calls that may write the file a read of `input`
 * reads (see bashToAwait), at most MAX_WAIT_MS. Cost when no bash runs: one
 * stat (~10 µs).
 */
export const awaitWriters = Effect.fn("read-after-bash.awaitWriters")(function*(input: string, cwd: string) {
  const fs = yield* FileSystem.FileSystem
  const bashes = yield* RunningBashes
  const file = yield* readPath(input, cwd)
  const exists = yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))
  const awaited = bashToAwait(file, exists, yield* bashes.running)
  if (awaited.length === 0) return { awaited, timedOut: false }
  const waited = yield* bashes.awaitEnded(awaited).pipe(Effect.timeoutOption(Duration.millis(MAX_WAIT_MS)))
  return { awaited, timedOut: Option.isNone(waited) }
})

/** The part of a bash call's args this extension reads. */
const BashArgs = Schema.Struct({ command: Schema.String })
const decodeBashArgs = Schema.decodeUnknownOption(BashArgs)

export const layer = Layer.mergeAll(NodeFileSystem.layer, Path.layer, RunningBashes.layer)

export default defineProgram(spec, layer, {
  events: {
    tool_execution_start: (event) =>
      Effect.gen(function*() {
        if (event.toolName !== "bash") return
        const args = decodeBashArgs(event.args)
        if (Option.isNone(args)) return
        yield* (yield* RunningBashes).started(event.toolCallId, args.value.command)
      }),
    tool_execution_end: (event) =>
      Effect.gen(function*() {
        if (event.toolName !== "bash") return
        yield* (yield* RunningBashes).ended(event.toolCallId)
      })
  },
  commands: {},
  tools: {},
  wraps: {
    read: (params, builtin) =>
      Effect.gen(function*() {
        const ctx = yield* PiToolContext
        yield* awaitWriters(params.path, ctx.cwd)
        return yield* builtin
      })
  }
})
