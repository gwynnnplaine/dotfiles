import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { check, layer as programLayer } from "../src/program.ts"

layer(programLayer)("check", (it) => {
  const fixture = Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const dir = yield* fs.makeTempDirectoryScoped()
    yield* fs.writeFileString(`${dir}/small.ts`, "x".repeat(1024))
    yield* fs.writeFileString(`${dir}/big.log`, "x".repeat(40 * 1024))
    return dir
  })

  it.effect("passes a small file", () =>
    Effect.gen(function*() {
      const dir = yield* fixture
      assert.isUndefined(yield* check("cat small.ts", dir, "/home"))
    }))

  it.effect("blocks a large file, resolved through a leading cd", () =>
    Effect.gen(function*() {
      const dir = yield* fixture
      const block = yield* check(`cd ${dir} && cat big.log`, "/", "/home")
      assert.isTrue(block?.reason.includes("big.log (40KB)"))
    }))

  it.effect("counts a missing file or a directory as 0 bytes", () =>
    Effect.gen(function*() {
      const dir = yield* fixture
      assert.isUndefined(yield* check("cat missing.ts .", dir, "/home"))
    }))
})

describe("check without a cat", () => {
  it.effect("returns undefined before touching the filesystem", () =>
    Effect.gen(function*() {
      assert.isUndefined(yield* check("ls -la", "/", "/home").pipe(Effect.provide(programLayer)))
    }))
})
