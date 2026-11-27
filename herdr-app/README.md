# herdr-app dotfiles

Herdr Desktop (`~/.config/herdr-app`) mixes user config/mods with runtime state (`view.json`, `shared.json`, `data/`, `installed.json`) and refuses to load mod `icons/*.svg` files through symlinks. Because of that, GNU Stow skips this directory (via `.stow-local-ignore`) and [`sync.sh`](./sync.sh) manages syncing instead.

## Layout

```text
herdr-app/
├── keys.json             # Keybindings (including layout:heaven overrides)
├── settings.json         # Global app preferences (zoom, font, contrast)
├── layouts/
│   └── heaven.json       # Custom square layout
├── mods/                 # Custom and customized mods (source + icons only)
├── helpers/              # Go helper sources for branch-pr and branch-issue
│   ├── branch-pr/
│   └── branch-issue/
└── sync.sh               # Apply to ~/.config/herdr-app or save edits back
```

Generated type definitions (`gpui-kit.d.ts`, `herdr.d.ts`, `jsconfig.json`), `.cache/`, `*.error`, and compiled binaries (`*/bin/*`) stay out of git.

## Workflow

### Apply to `~/.config/herdr-app` (new machine or after `git pull`)

```sh
./herdr-app/sync.sh            # copies configs, rsyncs mods, builds helpers if missing
./herdr-app/sync.sh apply --build   # also forces rebuilding Go helpers
```

Requirements for full functionality:
- `rsync`
- `go` (1.23+) to build `herdr-pr` and `herdr-linear`
- `gh` logged in (`gh auth login`) for **Branch PR**, **Branch Issue**, and `$` / `#` in **Better Search**

### Save live changes back to dotfiles

When you tweak a layout, keybinding, or mod inside `~/.config/herdr-app`, pull those changes back into `~/dotfiles/herdr-app` before committing:

```sh
./herdr-app/sync.sh save
git status
```

`sync.sh save` only updates files already tracked under `herdr-app/` (`keys.json`, `settings.json`, `layouts/`, and tracked folders in `mods/`). If you create a brand-new mod under `~/.config/herdr-app/mods/`, copy its folder (excluding `gpui-kit.d.ts` and `jsconfig.json`) into `herdr-app/mods/` once so future `save`/`apply` runs track it.

### Verify a mod edit

```sh
herdr-app check ~/.config/herdr-app/mods/<mod-name>
herdr-app status
```

## Notes

- Shipped Herdr defaults (`installed.json` mods, `main`/`terminals`/`win98` layouts) and Noctalia-managed `themes/noctalia.json` are left untouched by `sync.sh`.
- `heaven` keybindings in `keys.json` include:
  - `ctrl-f` – `project-launcher` (multi-machine workspace switcher)
  - `ctrl-shift-k` / `ctrl-b a` – `picker-square` (space and tab picker)
  - `ctrl-alt-b` – toggle right sidebar (`panel`, remembering last open tab)
  - `ctrl-shift-b` – toggle left sidebar
