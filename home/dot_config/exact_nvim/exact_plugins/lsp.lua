vim.pack.add{
  { src = "https://github.com/neovim/nvim-lspconfig" },
}

-- TypeScript/JavaScript: see plugins/typescript.lua

-- Lua (this config). Server from Homebrew: lua-language-server.
vim.lsp.config("lua_ls", {
  settings = {
    Lua = {
      runtime = { version = "LuaJIT" },
      workspace = { checkThirdParty = false, library = { vim.env.VIMRUNTIME } },
    },
  },
})
vim.lsp.enable("lua_ls")

-- Neovim's defaults already map K (hover), grr (references), grn (rename),
-- gra (code action), gri (implementation), grt (type definition).
-- Buffer-local LSP keymaps, set only where a server attaches
vim.api.nvim_create_autocmd("LspAttach", {
  callback = function(args)
    local opts = function(desc)
      return { buffer = args.buf, desc = desc }
    end
    vim.keymap.set("n", "gd",         vim.lsp.buf.definition,  opts("Go to definition"))
    vim.keymap.set("n", "<leader>rn", vim.lsp.buf.rename,      opts("Rename"))
    vim.keymap.set("n", "<leader>ca", vim.lsp.buf.code_action, opts("Code action"))
  end,
})
