-- Worktrees through worktrunk (`wt`), one window (tab) per worktree in the
-- session the action runs in, labelled with the branch.
--
--   worktree_open    pick a branch, or type a new name to create one. An open
--                    window for it is focused; otherwise a new window opens a
--                    shell in its worktree, or runs `wt switch` to make one (hooks
--                    print in the pane) when it has none yet.
--   worktree_remove  `wt remove` for the focused pane's worktree in a floating
--                    pane (wt asks first, and refuses dirty or unmerged
--                    worktrees), then closes this window.
local util = require("vh.util")

-- A pasted task title becomes a branch name: "Fix Stripe loading" -> "fix-stripe-loading".
local function slugify(text)
	local s = text:lower():gsub("[^%w._/-]+", "-"):gsub("%-+", "-")
	return (s:gsub("^%-", ""):gsub("%-$", ""))
end

local function git(cwd, args)
	local argv = { "git" }
	for _, a in ipairs(args) do
		table.insert(argv, a)
	end
	local r, err = rex.exec(argv, { cwd = cwd, timeout = 5 })
	if not r then
		return nil, err
	end
	if not r.ok then
		return nil, r.stderr
	end
	return r.stdout
end

-- The repo holding cwd: { repo = name, branches = { {branch, path?} } }, local
-- branches, most recently committed first. Plain git, not `wt list`: the
-- picker needs names and paths only, and `wt list` reads every worktree's
-- status (14-26 s with ~150 worktrees, against ~0.1-0.4 s here).
local function list_branches(cwd)
	local worktrees, err = git(cwd, { "worktree", "list", "--porcelain" })
	if not worktrees then
		return nil, err
	end
	local refs, refs_err = git(cwd, { "for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/heads" })
	if not refs then
		return nil, refs_err
	end

	-- Porcelain: one stanza per worktree, the main worktree first; a
	-- "branch refs/heads/<name>" line follows its "worktree <path>" line.
	local main_path, path_of, current = nil, {}, nil
	for line in worktrees:gmatch("[^\n]+") do
		local path = line:match("^worktree (.+)$")
		if path then
			current = path
			main_path = main_path or path
		else
			local branch = line:match("^branch refs/heads/(.+)$")
			if branch and current then
				path_of[branch] = current
			end
		end
	end

	local branches = {}
	for branch in refs:gmatch("[^\n]+") do
		table.insert(branches, { branch = branch, path = path_of[branch] })
	end
	return { repo = util.basename(main_path or cwd), branches = branches }
end

-- The focused session's windows: { id = window_id, label, blocks = {block_id = true} }.
local function windows()
	local view = rex.session.view({})
	local out = {}
	for _, w in ipairs((view and view.windows) or {}) do
		local blocks = {}
		for _, layer in ipairs(w.layers or {}) do
			for _, b in ipairs(layer.blocks or {}) do
				blocks[b.block_id] = true
			end
		end
		table.insert(out, { id = w.window_id, label = w.label, blocks = blocks })
	end
	return out
end

rex.action({
	name = "worktree_open",
	title = "Worktree: Switch / Create…",
	category = "Git",
	keywords = "git worktree worktrunk wt branch switch create",
	run = function(ctx)
		local cwd = util.pane_cwd(ctx.block_id)
		if not cwd then
			rex.log("warn", "worktree_open: the focused pane reports no directory")
			return
		end
		local repo, err = list_branches(cwd)
		if not repo then
			rex.log("warn", "worktree_open: git failed in " .. cwd .. ": " .. tostring(err))
			return
		end

		local items, known, path_of = {}, {}, {}
		for _, b in ipairs(repo.branches) do
			known[b.branch] = true
			path_of[b.branch] = b.path
			table.insert(items, {
				id = b.branch,
				subtitle = b.path or "no worktree yet",
				icon = b.path and "folder" or "branch",
			})
		end

		local choice = rex.ui.pick({
			title = "Worktree in " .. repo.repo,
			placeholder = "Branch, or a new name",
			items = items,
			allow_other = true,
			confirm = "Open",
		})
		if choice == nil then
			return
		end
		local branch = type(choice) == "table" and slugify(choice.text) or choice
		if branch == "" then
			return
		end

		-- The app keeps its own active tab, and ignores session.select within
		-- the session it shows, so client.tab.goto moves it (1-based, tab order).
		for i, w in ipairs(windows()) do
			if w.label == branch then
				rex.client.queue("client.tab.goto", { index = i })
				return
			end
		end

		-- A branch with a worktree opens the shell in it directly: wt switch
		-- would only add a process and its output (no switch hooks run there).
		-- Otherwise wt switch makes the worktree first, running pre-start hooks.
		local options
		if path_of[branch] then
			options = { command = { util.SHELL }, cwd = path_of[branch] }
		else
			local argv = { "wt", "switch", branch, "--no-cd", "-x", util.SHELL }
			if not known[branch] then
				table.insert(argv, 3, "--create")
			end
			options = { command = argv, cwd = cwd }
		end
		local created, create_err = rex.session.new_window({
			window_label = branch,
			layout = rex.layout.block({ flavor = util.SHELL_FLAVOR, options = options }),
		})
		if not created then
			rex.log("warn", "worktree_open: " .. tostring(create_err))
			return
		end
		-- The app learns of the new window from a session update that can arrive
		-- after a queued action runs; a goto sent first lands on the old last
		-- tab. So wait for the update, then go to the window by its position.
		rex.sleep(0.3)
		local index = -1
		for i, w in ipairs(windows()) do
			if w.id == created.window_id then
				index = i
			end
		end
		rex.client.queue("client.tab.goto", { index = index })
	end,
})

rex.action({
	name = "worktree_remove",
	title = "Worktree: Remove This One",
	category = "Git",
	keywords = "git worktree worktrunk wt remove delete",
	run = function(ctx)
		local cwd = util.pane_cwd(ctx.block_id)
		if not cwd then
			rex.log("warn", "worktree_remove: the focused pane reports no directory")
			return
		end
		local window_id
		for _, w in ipairs(windows()) do
			if w.blocks[ctx.block_id] then
				window_id = w.id
			end
		end
		if not window_id then
			rex.log("warn", "worktree_remove: no window holds the focused pane")
			return
		end
		-- $REX_BIN_DIR is set in every Rex terminal; PATH may not have rex yet.
		local script = 'wt remove && "$REX_BIN_DIR/rex" window close -s "$1" "$2" || { echo; read -r -n1 -p "Press any key to close."; }'
		local _, err = util.float({ "bash", "-c", script, "worktree_remove", ctx.session_id, window_id }, cwd)
		if err then
			rex.log("warn", "worktree_remove: " .. tostring(err))
		end
	end,
})
