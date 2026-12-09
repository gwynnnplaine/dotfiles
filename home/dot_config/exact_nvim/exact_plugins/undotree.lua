-- Visualize the undo history as a tree (built into Neovim since 0.12).
vim.cmd.packadd("nvim.undotree")

vim.keymap.set("n", "<leader>u", "<cmd>Undotree<cr>", { desc = "Undo tree" })
