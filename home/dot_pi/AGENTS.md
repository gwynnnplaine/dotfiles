# Pi workspace

One pnpm workspace for every Pi extension, deployed by chezmoi to `~/.pi/`.
Each extension is a package in `agent/extensions/<name>/`; the shared Effect
bridge is `packages/pi-effect` (`@vh/pi-effect`). Versions live once, in the
catalog in `pnpm-workspace.yaml`.

```
dot_pi/
├── packages/pi-effect/src/
│   ├── manifest.ts      # defineSpec, defineExtension: the startup half, no Effect import
│   ├── program.ts       # defineProgram: one ManagedRuntime per extension per session
│   └── testing.ts       # typed message and session-entry fixtures for tests
└── agent/extensions/<name>/
    ├── package.json     # "pi": { "extensions": ["./src/index.ts"] }
    ├── src/index.ts     # defineExtension(spec, () => import("./program.ts")), nothing else
    ├── src/spec.ts      # events (with dispatch), commands, tools: all Pi needs at load
    ├── src/program.ts   # handlers as Effects, keyed by the spec's names
    ├── src/core.ts      # pure logic, no Pi or Effect services
    └── test/            # @effect/vitest
```

## Startup rule

Pi loads every `src/index.ts` before its first paint and awaits each event
handler in turn, `session_start` included. Effect costs ~50 ms to evaluate, so:

- `src/index.ts` and `src/spec.ts` import only `@vh/pi-effect/manifest`,
  `@earendil-works/pi-schema` and local spec files. `packages/pi-effect/test/startup.test.ts`
  fails otherwise.
- The program loads on its first callback, never eagerly.
- Declare `session_start` (and any event whose result Pi ignores and that
  needs no ordering) `"detached"` in the spec: Pi gets `undefined` at once and
  the handler runs on a later macrotask. The type of `events` rejects detaching
  an event whose result Pi uses.
- Work that must happen before the model sees the session (tool loadout,
  prompt edits) goes in `before_agent_start`, not `session_start`.

## Conventions

- Tool parameters use `@earendil-works/pi-schema` (Pi validates arguments
  with it; it is a runtime dependency because Pi does not provide it).
  Data inside programs uses `effect/Schema`.
- `@earendil-works/pi-coding-agent`, `pi-ai` and `pi-tui` are dev-only: Pi
  maps those imports to its own copies at runtime. Keep their catalog
  versions on the installed Pi version (`pi --version`).
- Failure policy lives in `packages/pi-effect/src/program.ts`: events and
  commands report through `ui.notify` and fail open; tools reject.
- Every cast carries a `// SAFETY:` line naming the invariant that makes it sound.

## Reference

- Effect API: the installed `.d.ts` files, e.g.
  `node_modules/.pnpm/effect@<version>/node_modules/effect/dist/Schema.d.ts`.
- Pi extension API: `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`.
- Pi's loader (jiti, virtual modules): `dist/core/extensions/loader.js` in the installed Pi.

## Checks

From this directory in the chezmoi source:

```sh
pnpm install     # dev install, for types and tests
pnpm check       # tsc --noEmit, then vitest run
```

`chezmoi apply` deploys to `~/.pi` and its run_onchange script runs
`pnpm install --frozen-lockfile --prod` there when the lockfile changes.
