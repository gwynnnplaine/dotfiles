import { obj } from "@earendil-works/pi-schema"
import { defineSpec, type ToolSpec } from "@vh/pi-effect/manifest"
import { GITHUB, type Group, RECALL, REX, UI } from "./groups.ts"

const NO_PARAMS = obj({})

const loader = (group: Group): ToolSpec<typeof NO_PARAMS> => ({
  label: `Enable ${group.label}`,
  description: `Declare the ${group.label} tools (${group.tools.join(", ")}) for the next model request. Does nothing else.`,
  promptSnippet: group.when,
  parameters: NO_PARAMS
})

export const spec = defineSpec({
  name: "lazy-tools",
  events: { before_agent_start: "awaited", session_tree: "awaited" },
  commands: {},
  tools: {
    [UI.loader]: loader(UI),
    [GITHUB.loader]: loader(GITHUB),
    [RECALL.loader]: loader(RECALL),
    [REX.loader]: loader(REX)
  },
  wraps: {}
})
