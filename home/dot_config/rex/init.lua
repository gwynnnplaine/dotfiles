-- Rex configuration — https://www.superlogical.com/rex/docs/reference/lua
--
-- Bootstrap only; the config lives in vh/ (see vh/init.lua).
--
-- Rex does not watch these files. `chezmoi apply` runs check + reload; by hand:
--   rex config check    # load the file and report mistakes, changing nothing
--   rex config reload   # make the running server read it again
--   rex keymap          # show the merged keymap the server resolved

require("vh")
require("fx") -- fx resume rule; turn it off with the rex_resume_rule setting
