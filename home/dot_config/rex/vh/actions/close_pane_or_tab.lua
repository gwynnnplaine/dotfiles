-- Close the focused pane, and its tab with it when it is the tab's last pane:
-- Rex's pane.close leaves an empty tab. Bound to ctrl+; x.
-- From dmmulroy/.dotfiles (home/.config/rex/dmmulroy/close_pane_or_tab.lua).

local function window_of(view, block_id)
	for _, w in ipairs((view and view.windows) or {}) do
		for _, layer in ipairs(w.layers or {}) do
			for _, block in ipairs(layer.blocks or {}) do
				if block.block_id == block_id then
					return w
				end
			end
		end
	end
	return nil
end

local function block_count(window)
	local count = 0
	for _, layer in ipairs(window.layers or {}) do
		count = count + #(layer.blocks or {})
	end
	return count
end

rex.action({
	name = "close_pane_or_tab",
	title = "Close Pane (or Tab if Last Pane)",
	category = "Panes",
	keywords = "close pane tab last",
	run = function(ctx)
		local window = window_of(rex.session.view({}), ctx.block_id)
		if window and block_count(window) <= 1 then
			rex.client.queue("client.tab.close", {})
		else
			rex.client.queue("pane.close", {})
		end
	end,
})
