import { assert, describe, it } from "@effect/vitest"
import { agreementOpener, rewriteInstruction } from "../src/core.ts"

describe("agreementOpener", () => {
  it("catches the openers measured in the retro", () => {
    const replies: ReadonlyArray<[string, string]> = [
      ["You're right: a fixed sleep only guesses.", "You're right"],
      // A typographic apostrophe is normalised, so the phrase comes back with a straight one.
      ["You’re absolutely right!", "You're absolutely right"],
      ["Agreed. `waitFor` only hides the race.", "Agreed"],
      ["I agree with both points.", "I agree"],
      ["Right, there's no need for one.", "Right"],
      ["Good catch, the key is wrong.", "Good catch"],
      ["Fair point, I should have looked.", "Fair point"],
      ["That's right, it is not hardcoded.", "That's right"]
    ]
    for (const [reply, phrase] of replies) assert.strictEqual(agreementOpener(reply), phrase, reply)
  })

  it("looks past leading markdown", () => {
    assert.strictEqual(agreementOpener("## You're right on both counts"), "You're right")
    assert.strictEqual(agreementOpener("**Agreed**: no bridge."), "Agreed")
    assert.strictEqual(agreementOpener("\n- You are correct here"), "You are correct")
  })

  it("passes a reply whose verdict or check comes first", () => {
    for (
      const reply of [
        "My mistake: I didn't check the index.",
        "I disagree, because the table has 2M rows.",
        "I checked, and you're right about the index.",
        "Rightsizing the instance is the next step.",
        "Correctness depends on the lock.",
        "The self-review is running in a new pane."
      ]
    ) assert.strictEqual(agreementOpener(reply), undefined, reply)
  })
})

describe("rewriteInstruction", () => {
  it("quotes the phrase and names all four verdicts", () => {
    const text = rewriteInstruction("Agreed")
    assert.include(text, `("Agreed")`)
    for (const verdict of ["My mistake", "New information", "Your preference", "I disagree"]) assert.include(text, verdict)
  })
})
