vim.pack.add{
  { src = "https://github.com/saghen/blink.cmp", version = vim.version.range("1") },
}

require("blink.cmp").setup({
  keymap = { preset = "super-tab" },
  sources = {
    default = { "lsp", "path", "buffer" },
  },
  signature = {
    enabled = true,
  },
})
