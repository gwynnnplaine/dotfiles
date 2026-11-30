-- Helpers shared by the custom actions.
local M = {}

M.TERMINAL = "com.superlogical.terminal"
M.SHELL_FLAVOR = "com.superlogical.terminal.shell"

-- The interactive shell new panes run. wt's -x starts it inside a fresh
-- worktree; nushell needs no wt shell integration that way.
M.SHELL = "nu"

-- The working directory of a pane: its foreground process's cwd, else the
-- OSC 7 directory the shell last reported. nil when neither is known.
function M.pane_cwd(block_id)
	local proc = rex.block.call(M.TERMINAL, "process", { block_id = block_id })
	local cwd = proc and proc.foreground and proc.foreground.cwd
	if cwd and cwd ~= "" then
		return cwd
	end
	local reported = rex.block.call(M.TERMINAL, "pwd", { block_id = block_id })
	local url = reported and reported.pwd
	if url and url ~= "" then
		return (url:gsub("^file://[^/]*", ""))
	end
	return nil
end

-- The basename of a path or argv0.
function M.basename(path)
	return (path or ""):match("[^/]*$") or ""
end

-- A floating pane over the active window, running argv in cwd. It closes when
-- the program exits.
function M.float(argv, cwd)
	return rex.session.new_layer({
		bounds = { 0.05, 0.05, 0.9, 0.9 },
		focus = true,
		layout = rex.layout.block({
			flavor = M.SHELL_FLAVOR,
			options = { command = argv, cwd = cwd },
		}),
	})
end

return M
