-- Custom actions first: keymaps.lua binds them by name, and a binding to an
-- action that isn't defined yet is only a client warning, not an error.
require("vh.actions.close_pane_or_tab")
require("vh.actions.sessions")
require("vh.actions.lazygit")
require("vh.actions.scratch")
require("vh.actions.worktrees")
require("vh.actions.themes")

require("vh.resize_mode")
require("vh.keymaps")
require("vh.smart_splits")
