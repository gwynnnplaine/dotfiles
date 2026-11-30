-- ctrl+h/j/k/l move focus between panes, except where the program needs them.
--
-- Adapted from dmmulroy/.dotfiles (home/.config/rex/dmmulroy/smart_splits.lua).
-- The key falls through to the terminal when:
--   - the foreground program is in PASSTHROUGH: vim, and the agents, where these
--     keys are backspace / newline / delete-to-EOL / model select. Leave those
--     panes with ctrl+; h/j/k/l (vh/keymaps.lua);
--   - focus didn't move (outer edge), so shell ctrl+l still clears.
local util = require("vh.util")

local PASSTHROUGH = {
	vi = true,
	vim = true,
	nvim = true,
	view = true,
	vimdiff = true,
	nvimdiff = true,
	pi = true,
	claude = true,
	codex = true,
}

-- Pi runs as `node` with argv0 `pi`, so check both name and argv0.
local function foreground_wants_key(ctx)
	local proc = rex.block.call(util.TERMINAL, "process", { block_id = ctx.block_id })
	local fg = proc and proc.foreground
	if not fg then
		return false
	end
	for _, s in ipairs({ fg.name or "", util.basename(fg.argv0) }) do
		if PASSTHROUGH[s:lower()] then
			return true
		end
	end
	return false
end

for key, direction in pairs({ h = "left", j = "down", k = "up", l = "right" }) do
	rex.bind("ctrl+" .. key, function(ctx)
		if foreground_wants_key(ctx) then
			return false
		end
		local before = rex.session.view({})
		local after = rex.session.focus_direction({ direction = direction })
		-- Focus didn't move (outer edge): let the terminal have the key.
		return before ~= nil and after ~= nil and after.revision ~= before.revision
	end)
end
