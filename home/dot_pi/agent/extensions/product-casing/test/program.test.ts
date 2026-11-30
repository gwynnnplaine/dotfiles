import { assert, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { DriftReported, rewrite } from "../src/program.ts"

layer(DriftReported.layer)("rewrite", (it) => {
  it.effect("reports drift once per session, and not for a matching prompt", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* rewrite("I am pi, an agent"), { systemPrompt: "I am PI, an agent" })
      const first = yield* rewrite("no name here")
      assert.strictEqual("message" in first && first.message.customType, "product-casing")
      assert.deepStrictEqual(yield* rewrite("still none"), { systemPrompt: "still none" })
    }))
})
