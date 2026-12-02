import { assert, describe, it } from "@effect/vitest"
import { declaredTools, enableGroup, enableTriggered, selectTools } from "../src/core.ts"
import { type Group, REX } from "../src/groups.ts"
import { systemMessage, userMessage } from "@vh/pi-effect/testing"

const A: Group = { loader: "a_enable", tools: ["a1", "a2"], label: "a", when: "" }
const B: Group = { loader: "b_enable", tools: ["b1"], label: "b", when: "" }
const groups = [A, B]
const installed = new Set(["read", "a1", "a2", "b1", "a_enable", "b_enable"])
const active = ["read", "a1", "a2", "b1", "a_enable", "b_enable"]

describe("selectTools", () => {
  it("puts every installed group behind its loader on a fresh branch", () => {
    assert.deepStrictEqual(
      selectTools(groups, { installed, active, history: { kind: "Fresh" } }),
      ["read", "a_enable", "b_enable"]
    )
  })

  it("keeps a group the branch enabled, and hides its loader", () => {
    assert.deepStrictEqual(
      selectTools(groups, { installed, active, history: { kind: "Declared", tools: new Set(["read", "a1", "a2"]) } }),
      ["read", "a1", "a2", "b_enable"]
    )
  })

  it("leaves an old branch without tool-change records alone", () => {
    assert.isUndefined(selectTools(groups, { installed, active, history: { kind: "Unrecorded" } }))
  })

  it("hides the loader of a group with nothing installed", () => {
    assert.deepStrictEqual(
      selectTools(groups, {
        installed: new Set(["read", "a1", "a2"]),
        active: ["read", "a1", "a2", "a_enable", "b_enable"],
        history: { kind: "Fresh" }
      }),
      ["read", "a_enable"]
    )
  })
})

describe("enableGroup", () => {
  it("swaps the loader for the group's tools", () => {
    assert.deepStrictEqual(enableGroup(A, installed, ["read", "a_enable", "b_enable"]), {
      kind: "Enabled",
      active: ["read", "b_enable", "a1", "a2"]
    })
  })

  it("reports tools that are not installed", () => {
    assert.deepStrictEqual(enableGroup(A, new Set(["a1"]), ["a_enable"]), { kind: "Missing", missing: ["a2"] })
  })
})

describe("enableTriggered", () => {
  const T: Group = { ...B, trigger: /\bbee\b/i }

  it("enables a group whose trigger the prompt matches", () => {
    assert.deepStrictEqual(enableTriggered([A, T], "ask the Bee", installed, ["read", "a_enable", "b_enable"]), [
      "read",
      "a_enable",
      "b1"
    ])
  })

  it("changes nothing when no trigger matches, or the group is already enabled", () => {
    assert.isUndefined(enableTriggered([A, T], "beehive", installed, ["read", "a_enable", "b_enable"]))
    assert.isUndefined(enableTriggered([A, T], "bee", installed, ["read", "a_enable", "b1"]))
  })

  it("leaves a group with a missing tool behind its loader", () => {
    assert.isUndefined(enableTriggered([T], "bee", new Set(["read"]), ["read", "b_enable"]))
  })
})

describe("REX trigger", () => {
  const cases = [
    ["open a rex tab for the dev server", true],
    ["Rex: split this pane", true],
    ["/skill:rex", true],
    ["rexx and prefix", false],
    ["the REX_SESSION variable", false]
  ] as const

  it.each(cases)("%s", (prompt, expected) => {
    assert.strictEqual(REX.trigger.test(prompt), expected)
  })
})

const tool = (name: string) => ({ name, description: "", parameters: {} })

describe("declaredTools", () => {
  const system = systemMessage
  const user = userMessage("hi")

  it("replays additions and removals in order", () => {
    const messages = [
      system({ toolsAdded: [tool("a"), tool("b")] }),
      user,
      system({ toolsRemoved: [{ name: "a" }] }),
      system({ toolsAdded: [tool("c")] })
    ]
    assert.deepStrictEqual([...(declaredTools(messages) ?? [])], ["b", "c"])
  })

  it("is undefined without tool-change records", () => {
    assert.isUndefined(declaredTools([user, system({})]))
  })
})
