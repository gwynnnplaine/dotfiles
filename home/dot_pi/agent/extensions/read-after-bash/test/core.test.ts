import { assert, describe, it } from "@effect/vitest"
import { bashToAwait, type RunningBash } from "../src/core.ts"

const screenshot: RunningBash = { id: "shot", command: "screencapture -x /tmp/shots/page.png" }
const tests: RunningBash = { id: "tests", command: "pnpm test 2>&1 | tail -20" }

describe("bashToAwait", () => {
  it("waits for every running bash when the file is missing: any of them may create it", () => {
    assert.deepStrictEqual(bashToAwait("/tmp/shots/page.png", false, [screenshot, tests]), ["shot", "tests"])
  })

  it("waits only for the bash calls naming the file when it exists", () => {
    assert.deepStrictEqual(bashToAwait("/tmp/shots/page.png", true, [screenshot, tests]), ["shot"])
  })

  it("waits for nothing when no bash is running", () => {
    assert.deepStrictEqual(bashToAwait("/tmp/shots/page.png", false, []), [])
  })
})
