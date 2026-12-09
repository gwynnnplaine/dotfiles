-- Cache compiled Lua modules (faster startup)
vim.loader.enable()

-- New message and cmdline UI: no "Press ENTER" prompts. Experimental upstream
-- (:help ui2); remove this line to go back.
require("vim._core.ui2").enable({})

-- Set leader key FIRST (before plugins)
vim.g.mapleader = " "
vim.g.maplocalleader = " "

-- Core editor config
require("config.options")
require("config.keymaps")
require("config.autocmds")

-- Load plugins (one file per plugin, self-contained)
for _, file in ipairs(vim.fn.glob(vim.fn.stdpath("config") .. "/plugins/*.lua", false, true)) do
  dofile(file)
end
