-- Every key binding that starts with the ctrl+; prefix, with each project
-- or worktree as a Rex session. Rex's Cmd defaults (cmd+t, cmd+d, cmd+k,
-- cmd+p…) stay as they are. Custom actions bound here by name live in
-- vh/actions/, which vh/init.lua loads first.

-- Rex has no prefix mode: a prefix is the first key of a sequence. While it is
-- pending the app shows the keys that can follow (Workspace.showsKeySequenceHints
-- in ../macos-defaults.conf). Escape cancels.
-- ctrl+; because ctrl+space is macOS input-source switching and ctrl+b is Pi.
local P = "ctrl+;>"

-- Press the prefix twice to send a literal ctrl+; to the terminal.
rex.bind(P .. "ctrl+;", "pane.send_key", { key = "ctrl+;" })

-- App ------------------------------------------------------------------------

rex.bind(P .. "shift+/", "client.palette.toggle") -- ? lists every action and key
rex.bind(P .. "shift+r", "client.config.reload")
rex.bind(P .. "b", "client.sidebar.toggle")
rex.bind(P .. "a", "client.sidebar.activity.toggle") -- agents: blocked > done > working

-- Sessions --------------------------------------------------------------------

rex.bind(P .. "s", "session.switch")
rex.bind(P .. "]", "pane.go_to") -- Go to Anything (herdr-bar was prefix+])
rex.bind(P .. "shift+n", "session.new")
rex.bind(P .. "shift+s", "session.rename")
rex.bind(P .. ",", "session.previous")
rex.bind(P .. ".", "session.next")
for i = 1, 9 do
	rex.bind(P .. i, "goto_session", { index = i })
end

-- Tabs (the CLI calls them windows) ---------------------------------------------

rex.bind(P .. "c", "client.tab.new")
rex.bind(P .. "n", "client.tab.next")
rex.bind(P .. "p", "client.tab.previous")
rex.bind(P .. "shift+t", "client.tab.rename")
rex.bind(P .. "shift+x", "client.tab.close")

-- Panes (the CLI calls them blocks) ---------------------------------------------

rex.bind(P .. "d", "pane.split", { direction = "right" }) -- d like cmd+d
rex.bind(P .. "v", "pane.split", { direction = "right" })
rex.bind(P .. "-", "pane.split", { direction = "down" }) -- minus = horizontal divider
rex.bind(P .. "x", "close_pane_or_tab")
rex.bind(P .. "z", "pane.zoom")
rex.bind(P .. "tab", "pane.focus_next")
rex.bind(P .. "shift+tab", "pane.focus_previous")

-- Focus with the prefix works everywhere, including Pi panes, where the bare
-- ctrl+h/j/k/l go to Pi (vh/smart_splits.lua). shift moves the pane.
for key, direction in pairs({ h = "left", j = "down", k = "up", l = "right" }) do
	rex.bind(P .. key, "pane.focus", { direction = direction })
	rex.bind(P .. "shift+" .. key, "pane.move", { direction = direction })
end

rex.bind(P .. "r", "client.mode.enter", { name = "resize" }) -- vh/resize_mode.lua
rex.bind(P .. "[", "pane.copy_mode.enter") -- vi keys; y yanks, q/esc leaves

-- Tools ------------------------------------------------------------------------

rex.bind(P .. "t", "lazygit")
rex.bind(P .. "f", "worktree_open") -- f as in fzf
rex.bind(P .. "shift+f", "worktree_remove")

-- Scratch shell: no prefix, one key in and out. ctrl+= shows and
-- hides Rex from any app: a global shortcut (Toggle Visibility) recorded in
-- Settings > Global Shortcuts, which the config file can't set.
rex.bind("ctrl+-", "scratch_toggle")
