import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Random from "effect/Random"
import { messages } from "../src/messages.ts"
import { pick } from "../src/program.ts"

describe("pick", () => {
  it.effect("returns a message from the list, deterministically for a seed", () =>
    Effect.gen(function*() {
      const first = yield* pick.pipe(Random.withSeed("whimsical"))
      const again = yield* pick.pipe(Random.withSeed("whimsical"))
      assert.include(messages, first)
      assert.strictEqual(first, again)
    }))
})
