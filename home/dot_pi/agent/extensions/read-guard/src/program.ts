import { isToolCallEventType } from "@earendil-works/pi-coding-agent"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { defineProgram, PiContext } from "@vh/pi-effect/program"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import { homedir } from "node:os"
import { type Block, catTargets, expandHome, verdict } from "./core.ts"
import { spec } from "./spec.ts"

/** Size of a regular file; 0 for a directory, a missing path, or a stat error (cat reports those itself). */
const sizeOf = Effect.fn("read-guard.sizeOf")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.stat(file).pipe(
    Effect.map((info) => (info.type === "File" ? Number(info.size) : 0)),
    Effect.orElseSucceed(() => 0)
  )
})

/**
 * The block for a bash command, if it is a `cat` of more than LIMIT_BYTES.
 * Cost: one stat per file named in the command (~10 µs each, local disk).
 */
export const check = Effect.fn("read-guard.check")(function*(command: string, cwd: string, home: string) {
  const targets = catTargets(command)
  if (targets === undefined) return undefined
  const path = yield* Path.Path
  const base = path.resolve(cwd, expandHome(targets.dir ?? ".", home))
  const sized = yield* Effect.forEach(
    targets.files,
    (file) => Effect.map(sizeOf(path.resolve(base, file)), (bytes) => ({ file, bytes })),
    { concurrency: 8 }
  )
  return verdict(sized)
})

export const layer = Layer.mergeAll(NodeFileSystem.layer, Path.layer)

export default defineProgram(spec, layer, {
  events: {
    tool_call: (event) =>
      Effect.gen(function*() {
        if (!isToolCallEventType("bash", event)) return undefined
        const ctx = yield* PiContext
        const block: Block | undefined = yield* check(event.input.command, ctx.cwd, homedir())
        return block
      })
  },
  commands: {},
  tools: {},
  wraps: {}
})
