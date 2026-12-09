-- TypeScript: each project is checked by the TypeScript it ships, as in CI.
--   TS <= 6 ships lib/tsserver.js  -> typescript-tools (tsserver protocol)
--   TS 7 (native) or no project TS -> `tsc --lsp` (nvim-lspconfig's `tsc`,
--                                     falls back to the global TS 7 on PATH)
-- Once every project is on TS 7, drop typescript-tools and keep `tsc`.
vim.pack.add({
  { src = "https://github.com/nvim-lua/plenary.nvim" },        -- runtime dep
  { src = "https://github.com/neovim/nvim-lspconfig" },        -- runtime dep
  { src = "https://github.com/marilari88/twoslash-queries.nvim" },
  { src = "https://github.com/pmizio/typescript-tools.nvim" },
})

-- twoslash: inline `// ^?` type reveals. Off by default; toggle per buffer.
require("twoslash-queries").setup({
  multi_line = true,
  is_enabled = false,
  highlight = "Comment",
})

--- Nearest ancestor of the buffer whose node_modules has a tsserver.js (TS <= 6).
---@param bufnr integer
---@return string?
local function tsserver_root(bufnr)
  local name = vim.api.nvim_buf_get_name(bufnr)
  for dir in vim.fs.parents(name) do
    if vim.uv.fs_stat(vim.fs.joinpath(dir, "node_modules/typescript/lib/tsserver.js")) then
      return dir
    end
  end
end

local function on_attach(client, bufnr)
  pcall(function()
    require("twoslash-queries").attach(client, bufnr)
  end)
  -- All inlay hints, always on for TS buffers.
  vim.lsp.inlay_hint.enable(true, { bufnr = bufnr })
end

local tsc_root_dir = vim.lsp.config.tsc.root_dir
vim.lsp.config("tsc", {
  on_attach = on_attach,
  root_dir = function(bufnr, on_dir)
    if not tsserver_root(bufnr) then
      tsc_root_dir(bufnr, on_dir)
    end
  end,
})
vim.lsp.enable("tsc")

require("typescript-tools").setup({
  on_attach = on_attach,
  root_dir = function(bufnr, on_dir)
    if tsserver_root(bufnr) then
      on_dir(require("typescript-tools.utils").get_root_dir(bufnr))
    end
  end,
  settings = {
    separate_diagnostic_server = true,
    publish_diagnostic_on = "insert_leave",
    jsx_close_tag = {
      enable = true,
      filetypes = { "javascriptreact", "typescriptreact" },
    },
    tsserver_file_preferences = {
      includeInlayParameterNameHints = "all",
      includeInlayParameterNameHintsWhenArgumentMatchesName = true,
      includeInlayVariableTypeHints = true,
      includeInlayVariableTypeHintsWhenTypeMatchesName = true,
      includeInlayPropertyDeclarationTypeHints = true,
      includeInlayFunctionParameterTypeHints = true,
      includeInlayEnumMemberValueHints = true,
      includeInlayFunctionLikeReturnTypeHints = true,
      includeCompletionsForModuleExports = true,
      includeCompletionsForImportStatements = true,
    },
    tsserver_format_options = {
      insertSpaceAfterOpeningAndBeforeClosingEmptyBraces = true,
      semicolons = "insert",
    },
    complete_function_calls = true,
    include_completions_with_insert_text = true,
    code_lens = "off",
    disable_member_code_lens = true,
    tsserver_max_memory = 12288,
  },
})

-- Toggle twoslash type queries in the current buffer.
vim.keymap.set("n", "<leader>tw", "<cmd>TwoslashQueriesEnable<cr>", { desc = "Twoslash: enable" })
vim.keymap.set("n", "<leader>tW", "<cmd>TwoslashQueriesDisable<cr>", { desc = "Twoslash: disable" })
