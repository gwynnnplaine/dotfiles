# Rex config

Lua 5.1 config for the Rex terminal multiplexer, deployed by chezmoi to
`~/.config/rex/`. `init.lua` only bootstraps; everything lives in `vh/`.
Layout follows dmmulroy/.dotfiles (`home/.config/rex/`).

```
rex/
├── init.lua               # require("vh") only
├── vh/
│   ├── init.lua           # ordered requires: actions before keymaps
│   ├── util.lua           # pane cwd, floating pane, shared constants
│   ├── keymaps.lua        # every ctrl+; prefix binding
│   ├── smart_splits.lua   # ctrl+h/j/k/l; passes through to vim and agents
│   ├── resize_mode.lua    # resize/* mode
│   └── actions/           # one custom action (or pair) per file; scratch.lua = ctrl+- floating shell
├── themes/                # Catppuccin Latte/Mocha theme files
└── app-settings.conf      # app settings applied live via client.setting.* (font, Option key, hints)
```

## Reference

- Lua API: https://www.superlogical.com/rex/docs/reference/lua (append `.md` for markdown)
- Docs index: https://www.superlogical.com/rex/docs/llms.txt
- `rex keymap` — resolved bindings with source file:line
- `rex client ls && rex -C <id> actions` — bindable client actions and their args
- `rex api list`, `rex api describe <method>` — what `rex.session.*` / `rex.call` take

## Conventions

- `require("vh.keymaps")` loads `vh/keymaps.lua`; `require("vh")` loads `vh/init.lua`.
- Custom actions live in `vh/actions/`; `keymaps.lua` binds them by name.
- Prefix is `ctrl+;>` (`local P` in `keymaps.lua`).
- App settings (fonts, cursor, sidebar) go in `app-settings.conf` as `ACTION VALUE` lines, never Lua.

## After editing

Edit the chezmoi source (`~/.local/share/chezmoi/home/dot_config/rex/`), then
`chezmoi apply`: its script runs `rex config check` and `rex config reload`.
