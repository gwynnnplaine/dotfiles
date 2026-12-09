-- Line numbers
vim.opt.number = true
vim.opt.relativenumber = true

-- System clipboard
vim.opt.clipboard = "unnamedplus"

-- Mouse support
vim.opt.mouse = "a"

-- Better search
vim.opt.ignorecase = true
vim.opt.smartcase = true
vim.opt.hlsearch = false
vim.opt.inccommand = "split" -- live preview of :s in a split

-- Tabs (2 spaces)
vim.opt.expandtab = true
vim.opt.tabstop = 2
vim.opt.shiftwidth = 2
vim.opt.smartindent = true

-- Persistent undo
vim.opt.undofile = true

-- Visual comfort
vim.opt.cursorline = true
vim.opt.signcolumn = "yes"
vim.opt.winborder = "rounded" -- floats: hover, signature, diagnostics

-- Block cursor in every mode. In insert it stays block but blinks.
vim.opt.guicursor = "n-v-c:block,i-ci-ve:block-blinkwait300-blinkon200-blinkoff150,r-cr:hor20,o:hor50"

-- Better splits
vim.opt.splitright = true
vim.opt.splitbelow = true

-- Faster feedback
vim.opt.updatetime = 250

-- Scroll padding
vim.opt.scrolloff = 8
vim.opt.sidescrolloff = 8

-- Ask to save instead of failing on :q with changes
vim.opt.confirm = true

-- No swap files
vim.opt.swapfile = false

-- Folding from treesitter; first line keeps its highlighting. Start unfolded.
vim.opt.foldmethod = "expr"
vim.opt.foldexpr = "v:lua.vim.treesitter.foldexpr()"
vim.opt.foldtext = ""
vim.opt.foldcolumn = "0"
vim.opt.foldenable = true
vim.opt.foldlevel = 99
vim.opt.foldlevelstart = 99
