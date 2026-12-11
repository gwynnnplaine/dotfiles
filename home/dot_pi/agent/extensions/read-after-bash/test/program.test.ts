import { assert, describe, it } from "@effect/vitest"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as TestClock from "effect/testing/TestClock"
import { MAX_WAIT_MS } from "../src/core.ts"
import { awaitWriters, RunningBashes } from "../src/program.ts"

const dir = "/work"

/** A filesystem holding only /work/exists.png, answering at once so a forked read reaches its wait in one yield. */
const files = FileSystem.layerNoop({ exists: (path) => Effect.succeed(path === `${dir}/exists.png`) })

/** The program's services, built fresh per test so no bash leaks between tests. */
const fresh = <A, E>(effect: Effect.Effect<A, E, RunningBashes | FileSystem.FileSystem | Path.Path>) =>
  Effect.provide(effect, Layer.mergeAll(files, Path.layer, RunningBashes.layer))

describe("awaitWriters", () => {
  it.effect("holds a read of a missing file until the batch's bash calls end", () =>
    fresh(Effect.gen(function*() {
      const bashes = yield* RunningBashes
      yield* bashes.started("shot", `screencapture ${dir}/missing.png`)

      const read = yield* Effect.forkChild(awaitWriters("missing.png", dir))
      yield* Effect.yieldNow
      assert.isUndefined(read.pollUnsafe())

      yield* bashes.ended("shot")
      assert.deepStrictEqual(yield* Fiber.join(read), { awaited: ["shot"], timedOut: false })
    })))

  it.effect("does not hold a read of an existing file that no running bash names", () =>
    fresh(Effect.gen(function*() {
      const bashes = yield* RunningBashes
      yield* bashes.started("tests", "pnpm test")
      assert.deepStrictEqual(yield* awaitWriters("exists.png", dir), { awaited: [], timedOut: false })
    })))

  it.effect(`gives up after ${MAX_WAIT_MS} ms and lets the read run`, () =>
    fresh(Effect.gen(function*() {
      const bashes = yield* RunningBashes
      yield* bashes.started("server", "pnpm dev")

      const read = yield* Effect.forkChild(awaitWriters("missing.png", dir))
      yield* TestClock.adjust(Duration.millis(MAX_WAIT_MS))
      assert.deepStrictEqual(yield* Fiber.join(read), { awaited: ["server"], timedOut: true })
    })))
})
