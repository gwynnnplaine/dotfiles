vim.pack.add{
  { src = "https://github.com/neovim/nvim-lspconfig" },
}

-- TypeScript/JavaScript handled by typescript-tools.nvim (see plugins/typescript-tools.lua)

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
