import { assert, describe, it } from "@effect/vitest"
import { type BashCall, LONG_POLL_LIMIT_SECONDS, violations } from "../src/rules.ts"

const bash = (command: string, timeout?: number): BashCall => ({ command, timeout })

const ruleIds = (call: BashCall) => violations(call).map((violation) => violation.rule)

describe("long-poll", () => {
  it("passes a short wait and a bounded retry loop", () => {
    assert.deepStrictEqual(ruleIds(bash("sleep 2 && curl -s localhost:3000")), [])
    assert.deepStrictEqual(ruleIds(bash("for i in $(seq 1 20); do curl -sf localhost && break; sleep 3; done")), [])
  })

  it(`blocks a single sleep over ${LONG_POLL_LIMIT_SECONDS} s`, () => {
    assert.deepStrictEqual(violations(bash("sleep 10m; gh run view 42")), [
      { rule: "long-poll", reason: "the command sleeps up to 600 s; the limit is 300 s" }
    ])
  })

  it("blocks a sleep in an unbounded loop", () => {
    assert.deepStrictEqual(violations(bash("while ! test -f done.txt; do sleep 5; done")), [
      { rule: "long-poll", reason: "the command sleeps in a loop with no bound; the limit is 300 s" }
    ])
  })

  it("passes an unbounded loop that a timeout or the tool timeout bounds", () => {
    assert.deepStrictEqual(ruleIds(bash("timeout 120 bash -c 'until curl -sf localhost; do sleep 1; done'")), [])
    assert.deepStrictEqual(ruleIds(bash("while true; do sleep 5; done", 60)), [])
  })

  it("adds up the sleeps across loop iterations", () => {
    assert.deepStrictEqual(ruleIds(bash("for i in {1..40}; do sleep 10; done")), ["long-poll"])
  })
})

describe("hook-bypass", () => {
  it("passes git commands that run their hooks", () => {
    assert.deepStrictEqual(ruleIds(bash(`git commit -am "feat: notes" && git push -n origin main`)), [])
  })

  it("blocks --no-verify on any git subcommand, after global options", () => {
    assert.deepStrictEqual(ruleIds(bash("git -C ~/repo push --no-verify")), ["hook-bypass"])
    assert.deepStrictEqual(ruleIds(bash("cd repo && git commit --no-verify -m wip")), ["hook-bypass"])
  })

  it("blocks commit -n, alone or in a flag cluster, but not inside a message", () => {
    assert.deepStrictEqual(ruleIds(bash("git commit -n -m wip")), ["hook-bypass"])
    assert.deepStrictEqual(ruleIds(bash("git commit -anm wip")), ["hook-bypass"])
    assert.deepStrictEqual(ruleIds(bash("git commit -mnote")), [])
  })

  it("blocks a hooks path override and the hook managers' skip variables", () => {
    assert.deepStrictEqual(violations(bash("git -c core.hooksPath=/dev/null commit -m wip")), [
      { rule: "hook-bypass", reason: "git -c core.hooksPath=/dev/null skips the repo's git hooks" }
    ])
    assert.deepStrictEqual(violations(bash("HUSKY=0 git push")), [
      { rule: "hook-bypass", reason: "HUSKY=0 skips the repo's git hooks" }
    ])
    assert.deepStrictEqual(ruleIds(bash("env LEFTHOOK=0 git commit -m wip")), ["hook-bypass"])
  })
})

describe("violations", () => {
  it("reports one violation per rule, in rule order", () => {
    assert.deepStrictEqual(ruleIds(bash("git push --no-verify; sleep 900; HUSKY=0 git push")), [
      "long-poll",
      "hook-bypass"
    ])
  })
})
