import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { defineProgram, PiContext } from "@vh/pi-effect/program"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { formatReport, isSupportedFile, locate, PROJECT_MARKERS, scanStandards } from "./core.ts"
import { spec } from "./spec.ts"

/** The parts of an `edit` or `write` input this guard reads; other keys are ignored. */
const WriteInput = Schema.Struct({
  path: Schema.optionalKey(Schema.String),
  filePath: Schema.optionalKey(Schema.String),
  file_path: Schema.optionalKey(Schema.String),
  content: Schema.optionalKey(Schema.String),
  edits: Schema.optionalKey(Schema.Array(Schema.Struct({ newText: Schema.String })))
})
const decodeWriteInput = Schema.decodeUnknownOption(WriteInput)

type WriteInput = typeof WriteInput.Type

const targetOf = (input: WriteInput): string | undefined =>
  [input.path, input.filePath, input.file_path].find((p) => p !== undefined && p !== "")

const writtenText = (input: WriteInput): string =>
  [...(input.content === undefined ? [] : [input.content]), ...(input.edits ?? []).map((edit) => edit.newText)].join("\n")

/**
 * Whether a project marker sits in `dir` or an ancestor. Cost: up to 3 stats
 * per level (~10 µs each); ~10 levels deep is ~0.3 ms per guarded edit.
 */
const isGuardedProject = Effect.fn("standards-guard.isGuardedProject")(function*(dir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  for (let current = dir;; current = path.dirname(current)) {
    for (const marker of PROJECT_MARKERS) {
      if (yield* fs.exists(path.join(current, marker)).pipe(Effect.orElseSucceed(() => false))) return true
    }
    if (path.dirname(current) === current) return false
  }
})

/** The report to append for a successful edit/write tool result, if the written text trips a rule. */
export const review = Effect.fn("standards-guard.review")(function*(rawInput: unknown, cwd: string) {
  const input = Option.getOrUndefined(decodeWriteInput(rawInput))
  const target = input === undefined ? undefined : targetOf(input)
  if (input === undefined || target === undefined) return undefined
  const path = yield* Path.Path
  const absolute = path.resolve(cwd, target)
  if (!isSupportedFile(absolute)) return undefined
  const findings = scanStandards(writtenText(input))
  if (findings.length === 0 || !(yield* isGuardedProject(path.dirname(absolute)))) return undefined

  const fs = yield* FileSystem.FileSystem
  const fileText = yield* fs.readFileString(absolute).pipe(Effect.orElseSucceed(() => undefined))
  return formatReport(path.relative(cwd, absolute) || absolute, locate(fileText, findings))
})

export const layer = Layer.mergeAll(NodeFileSystem.layer, Path.layer)

export default defineProgram(spec, layer, {
  events: {
    tool_result: (event) =>
      Effect.gen(function*() {
        if ((event.toolName !== "edit" && event.toolName !== "write") || event.isError) return undefined
        const ctx = yield* PiContext
        const report = yield* review(event.input, ctx.cwd)
        if (report === undefined) return undefined
        return { content: [...event.content, { type: "text" as const, text: report }] }
      })
  },
  commands: {},
  tools: {},
  wraps: {}
})
