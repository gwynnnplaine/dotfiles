import { assert, describe, it } from "@effect/vitest"
import { declaredTools, enableGroup, selectTools } from "../src/core.ts"
import type { Group } from "../src/groups.ts"
import { systemMessage, userMessage } from "@vh/pi-effect/testing"

const A: Group = { loader: "a_enable", tools: ["a1", "a2"], label: "a", when: "" }
const B: Group = { loader: "b_enable", tools: ["b1"], label: "b", when: "" }
const groups = [A, B]
const installed = new Set(["read", "a1", "a2", "b1", "a_enable", "b_enable"])
const active = ["read", "a1", "a2", "b1", "a_enable", "b_enable"]

describe("selectTools", () => {
  it("puts every installed group behind its loader on a fresh branch", () => {
    assert.deepStrictEqual(
      selectTools(groups, { installed, active, history: { _tag: "Fresh" } }),
      ["read", "a_enable", "b_enable"]
    )
  })

  it("keeps a group the branch enabled, and hides its loader", () => {
    assert.deepStrictEqual(
      selectTools(groups, { installed, active, history: { _tag: "Declared", tools: new Set(["read", "a1", "a2"]) } }),
      ["read", "a1", "a2", "b_enable"]
    )
  })

  it("leaves an old branch without tool-change records alone", () => {
    assert.isUndefined(selectTools(groups, { installed, active, history: { _tag: "Unrecorded" } }))
  })

  it("hides the loader of a group with nothing installed", () => {
    assert.deepStrictEqual(
      selectTools(groups, {
        installed: new Set(["read", "a1", "a2"]),
        active: ["read", "a1", "a2", "a_enable", "b_enable"],
        history: { _tag: "Fresh" }
      }),
      ["read", "a_enable"]
    )
  })
})

describe("enableGroup", () => {
  it("swaps the loader for the group's tools", () => {
    assert.deepStrictEqual(enableGroup(A, installed, ["read", "a_enable", "b_enable"]), {
      _tag: "Enabled",
      active: ["read", "b_enable", "a1", "a2"]
    })
  })

  it("reports tools that are not installed", () => {
    assert.deepStrictEqual(enableGroup(A, new Set(["a1"]), ["a_enable"]), { _tag: "Missing", missing: ["a2"] })
  })
})

describe("declaredTools", () => {
  const tool = (name: string) => ({ name, description: "", parameters: {} })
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
