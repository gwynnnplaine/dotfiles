import { arr, bool, int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-schema"
import { defineSpec } from "@vh/pi-effect/manifest"

/** The most screen lines one `read` returns. */
export const MAX_LINES = 2000

/**
 * One flat object, not a union of per-action objects: a tool's input schema
 * must be a JSON object at the top level. core.ts parses it into a `Request`.
 */
export const REX_PARAMS = obj({
  action: oneOf(["open", "read", "send", "close"], {
    description:
      "open: start a terminal in a new Rex tab, a pane beside this one, or a floating pane over this tab. read: print a terminal's screen. send: type text and/or press keys in it. close: close it."
  }),
  command: opt(str({
    minLength: 1,
    description: "open: the shell command to run; the terminal stays open after it exits. Omit for an interactive shell."
  })),
  cwd: opt(str({ minLength: 1, description: "open: working directory. Defaults to this session's." })),
  label: opt(str({
    minLength: 1,
    maxLength: 60,
    description: "open: the tab or pane name, unique among the terminals you opened; later calls can pass it as `block`."
  })),
  placement: opt(oneOf(["tab", "right", "below", "float"], {
    description:
      "open: a new tab (default), a pane split to the right of or below this one, or a floating pane over this tab (like the user's ctrl+- scratch terminal) for a short-lived look the user should not lose their layout to."
  })),
  focus: opt(bool({ description: "open: switch the user's view to the new terminal. Default false." })),
  block: opt(str({
    minLength: 1,
    description:
      "read, send, close: the label you gave at open, or a block id (block:…). send and close accept only terminals you opened."
  })),
  text: opt(str({ minLength: 1, description: "send: text typed as-is; add keys: [\"enter\"] to submit it." })),
  keys: opt(arr(str({ minLength: 1 }), {
    minItems: 1,
    maxItems: 32,
    description: "send: keys pressed after the text, in Rex key syntax: enter, ctrl+c, escape, up, shift+tab."
  })),
  lines: opt(int({
    minimum: 1,
    maximum: MAX_LINES,
    description: "read: how many of the last screen lines to return. Default 200."
  }))
})

export type RexParams = Static<typeof REX_PARAMS>

export const spec = defineSpec({
  name: "rex",
  events: {},
  commands: {},
  tools: {
    rex: {
      label: "Rex",
      description:
        "Run work the user should see in Rex, the terminal Pi runs in: open a terminal in a new tab, a pane beside this one, or a floating pane over this tab, read its screen, type into it, close it. Use it for long-running or interactive programs (dev servers, watchers, REPLs, another agent); use bash for commands whose output you only need once.",
      promptSnippet:
        "Open, read, type into and close Rex tabs, panes or floating panes for long-running or interactive programs the user should see.",
      parameters: REX_PARAMS
    }
  }
})
