import { assert, describe, it } from "@effect/vitest"
import { type Invocation, invocations } from "../src/shell.ts"

/** The fields a test states; the rest take their top-level defaults. */
const call = (args: ReadonlyArray<string | undefined>, fields: Partial<Invocation> = {}): Invocation => ({
  args,
  env: {},
  repeats: 1,
  deadline: undefined,
  ...fields
})

describe("invocations", () => {
  it("lists each simple command of a list, pipeline and and-or chain", () => {
    assert.deepStrictEqual(invocations("cd /tmp && ls -la | head; echo done"), [
      call(["cd", "/tmp"]),
      call(["ls", "-la"]),
      call(["head"]),
      call(["echo", "done"])
    ])
  })

  it("unquotes literal words and marks expanded ones unknown", () => {
    assert.deepStrictEqual(invocations(`git commit -m "fix: it" $FLAGS "$HOME/x"`), [
      call(["git", "commit", "-m", "fix: it", undefined, undefined])
    ])
  })

  it("keeps prefix assignments as the command's env", () => {
    assert.deepStrictEqual(invocations("HUSKY=0 git push"), [call(["git", "push"], { env: { HUSKY: "0" } })])
  })

  it("repeats a while or until body without bound", () => {
    assert.deepStrictEqual(invocations("until curl -s localhost; do sleep 5; done"), [
      call(["curl", "-s", "localhost"], { repeats: Infinity }),
      call(["sleep", "5"], { repeats: Infinity })
    ])
  })

  it("repeats a for body once per word, brace range or seq count", () => {
    assert.deepStrictEqual(invocations("for i in a b c; do sleep 1; done"), [call(["sleep", "1"], { repeats: 3 })])
    assert.deepStrictEqual(invocations("for i in {1..20}; do sleep 1; done"), [call(["sleep", "1"], { repeats: 20 })])
    assert.deepStrictEqual(invocations("for i in $(seq 5 14); do sleep 1; done"), [
      call(["seq", "5", "14"]),
      call(["sleep", "1"], { repeats: 10 })
    ])
  })

  it("multiplies nested loops, and counts a word list it cannot size as unbounded", () => {
    assert.deepStrictEqual(invocations("for a in x y; do for f in *.log; do sleep 1; done; done"), [
      call(["sleep", "1"], { repeats: Infinity })
    ])
    assert.deepStrictEqual(invocations("for a in x y; do for b in 1 2 3; do sleep 1; done; done"), [
      call(["sleep", "1"], { repeats: 6 })
    ])
  })

  it("looks through timeout, env, nohup and command wrappers, and bounds what timeout runs", () => {
    assert.deepStrictEqual(invocations("timeout -s KILL 2m env A=1 nohup sleep 900"), [
      call(["sleep", "900"], { env: { A: "1" }, deadline: 120 })
    ])
  })

  it("parses the script of bash -c and of a command substitution", () => {
    assert.deepStrictEqual(invocations(`timeout 60 bash -c 'while true; do sleep 2; done'`), [
      call(["true"], { repeats: Infinity, deadline: 60 }),
      call(["sleep", "2"], { repeats: Infinity, deadline: 60 })
    ])
    assert.deepStrictEqual(invocations("echo $(git rev-parse HEAD)"), [
      call(["echo", undefined]),
      call(["git", "rev-parse", "HEAD"])
    ])
  })

  it("returns nothing for a script that does not parse", () => {
    assert.deepStrictEqual(invocations("if then fi (("), [])
  })
})
