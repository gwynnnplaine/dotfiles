import { assert, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { layer as programLayer, review } from "../src/program.ts"

layer(programLayer)("review", (it) => {
  const project = (hasAgentsMd: boolean) =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const dir = yield* fs.makeTempDirectoryScoped()
      if (hasAgentsMd) yield* fs.writeFileString(`${dir}/AGENTS.md`, "# rules")
      yield* fs.makeDirectory(`${dir}/src`)
      yield* fs.writeFileString(`${dir}/src/a.ts`, "// note\n")
      return dir
    })

  it.effect("reports a write inside an AGENTS.md project, with the line", () =>
    Effect.gen(function*() {
      const dir = yield* project(true)
      const report = yield* review({ path: "src/a.ts", content: "// note\n" }, dir)
      assert.isTrue(report?.includes("src/a.ts:1  comment"))
    }))

  it.effect("reads edits[].newText and ignores unrelated input keys", () =>
    Effect.gen(function*() {
      const dir = yield* project(true)
      const report = yield* review({ file_path: `${dir}/src/a.ts`, edits: [{ oldText: "x", newText: "// note" }] }, dir)
      assert.isDefined(report)
    }))

  it.effect("stays quiet outside a guarded project, for other files, and for malformed input", () =>
    Effect.gen(function*() {
      const dir = yield* project(false)
      assert.isUndefined(yield* review({ path: "src/a.ts", content: "// note" }, dir))
      assert.isUndefined(yield* review({ path: "README.md", content: "// note" }, dir))
      assert.isUndefined(yield* review({ path: 42 }, dir))
    }))
})
