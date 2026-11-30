-- Scratch terminal: one floating shell per session, toggled by one key.
-- The block is found by its label, so the toggle
-- keeps no state of its own. Three cases:
--   none in the session  -> create it in the focused pane's cwd, focused
--   it has focus         -> minimize it (the shell keeps running)
--   minimized / behind   -> bring it back to the front, focused
-- Exiting the shell closes it; the next toggle creates a fresh one.

local util = require("vh.util")

local LABEL = "scratch"

-- The scratch layer in the session view: (window, layer) or nil.
local function find_scratch(view)
	for _, window in ipairs(view.windows or {}) do
		for _, layer in ipairs(window.layers or {}) do
			if layer.kind == "floating" then
				for _, block in ipairs(layer.blocks or {}) do
					if block.label == LABEL then
						return window, layer
					end
				end
			end
		end
	end
	return nil
end

rex.action({
	name = "scratch_toggle",
	title = "Toggle Scratch Terminal",
	category = "Panes",
	keywords = "scratch quick terminal floating toggle",
	run = function(ctx)
		local view, err = rex.session.view({})
		if not view then
			return nil, err
		end
		local window, layer = find_scratch(view)

		if not layer then
			rex.session.new_layer({
				bounds = { 0.1, 0.1, 0.8, 0.8 },
				focus = true,
				layout = rex.layout.block({
					flavor = util.SHELL_FLAVOR,
					label = LABEL,
					options = { cwd = util.pane_cwd(ctx.block_id) },
				}),
			})
			return
		end

		local focused = false
		if layer.state ~= "minimized" and view.active_window_id == window.window_id then
			for _, block in ipairs(layer.blocks) do
				focused = focused or block.block_id == window.focused_block_id
			end
		end
		rex.session.set_layer_state({
			layer_id = layer.layer_id,
			state = focused and "minimized" or "normal",
			focus = not focused,
		})
	end,
})
