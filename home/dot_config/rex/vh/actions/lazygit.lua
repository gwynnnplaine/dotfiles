-- lazygit in a floating pane over the layout, in the focused pane's directory.
-- q closes lazygit and the pane with it. Bound to ctrl+; t.
local util = require("vh.util")

rex.action({
	name = "lazygit",
	title = "Git: lazygit",
	category = "Git",
	keywords = "git lazygit float popup",
	run = function(ctx)
		local _, err = util.float({ "lazygit" }, util.pane_cwd(ctx.block_id))
		if err then
			rex.log("warn", "lazygit: " .. tostring(err))
		end
	end,
})
