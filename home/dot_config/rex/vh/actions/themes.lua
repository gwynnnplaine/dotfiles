-- Theme. Themes are app settings, not config: the app imports theme files
-- and keeps them in Workspace.customThemes. This action imports the
-- tracked Catppuccin pair, the same Latte/Mocha as Pi. The chezmoi
-- script runs it when the themes are missing (needs Remote Control, which
-- ../macos-defaults.conf turns on).

rex.action({
	name = "import_catppuccin",
	title = "Import Catppuccin Latte + Mocha Themes",
	category = "Appearance",
	keywords = "theme catppuccin latte mocha dotfiles",
	run = function()
		local dir = os.getenv("HOME") .. "/.config/rex/themes/"
		rex.client.queue("client.theme.import", { path = dir .. "catppuccin-latte" })
		rex.client.queue("client.theme.import", { path = dir .. "catppuccin-mocha" })
	end,
})
