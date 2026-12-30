# AGENTS.md: Speech plugin (`speech`)

Contract and standard: [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) (`docs/reference/plugin-standard.md`, `docs/reference/contract.md`).

## Read first

- Local dictation and read-aloud for OpenCode powered by the pinned Aurum engine (`speech` server plugin, `speech-tui` terminal UI plugin).
- Methods: `status`, `doctor`, `plan_speak` (`read`), `speak` (`write`, commits `plan_speak`). Action: `speech.speak` (`effects: ["local"]`, `reversible: false`). Commands: `/speech`, `/speech-status`, `/speech-install`, `/speech-dictate`, `/speech-speak`. Accounts: none. Cache root: `<platform cache>/speech-plugin`.
- Release line: package version `0.0.9`, plain `vX.Y.Z` release tags, manifest `capabilities.version` 2, exact host `2.6.7` with `tested: []`, presentation v1. Release tags are cut only by the owner.

## Commands

| Command | Does |
|---|---|
| `npm ci --ignore-scripts` | Install dev tooling (zero runtime dependencies) |
| `npm run bundle` | Write committed `dist/index.js` and `dist/tui.js` |
| `npm run check` | Run bundle, lint, typecheck, unit, host, conformance, `scripts/check-contract.mjs`, pack |
| `npx plugin-kit docs` / `record` | Regenerate manifest docs or replay `fixtures/conformance.json` |
| `node scripts/brand-guard.mjs` | Verify zero brand names in runtime files (`--self-test` proves guard) |
| `.venv/bin/mkdocs build --strict` | Build MkDocs site cleanly |

Run `npm run bundle` before `plugin-kit check`, and guard shared host runs with `flock -w 7200 /tmp/opencode/kit-check.lock -c 'npm run check'`.

## Layout

- `src/index.ts`, `src/tui.tsx`: Server and TUI plugin entry points (`assertHost` -> `registerForHost` -> commands/UI).
- `src/host-grants.ts`: Test-only typed grant dependency for the kit register seam; production passes none.
- `src/handlers/`: `status`, `doctor`, `plan_speak`, `speak`.
- `src/provider/`, `src/dictation/`: Pinned Aurum download/verification, sidecar, recorder, player, endpointer and dictation flow.
- `src/commands.ts`, `src/skills.ts`, `src/options.ts`, `src/constants.ts`, `src/manifest.ts`, `src/redact.ts`: Commands, `skills/speech/SKILL.md` registration, options, redaction.
- `manifest/`, `fixtures/conformance.json`, `docs/`, `test/`: Engine/model SHA-256 pins, conformance fixture, MkDocs pages and `unit`/`host`/`conformance`/`pack` suites.

## Invariants

- **Manifest is source of truth:** Update `capabilities` in `package.json`, then handlers, tests and `npx plugin-kit docs`; register once via `registerForHost` over the kit's `register`.
- **Closed `status` and contract errors:** `status` uses `STATUS_SCHEMA` + `statusAnswer`; product details go in `doctor`. Errors follow `CODE: What happened. Next step: What to do.` using contract codes only.
- **Confirmed writes and untrusted input:** `speak` commits a `plan_speak` `planId` only after ask/grant; grants use only a test-only typed fifth dependency through the kit register seam, never a host context symbol, plugin key, option or copied verifier. Production passes no dependency and grant commits fail closed with `GRANT_INVALID`. Redact engine and host text via `src/redact.ts`; zero secrets anywhere; zero network calls outside `/speech-install`.
- **Local scope and privacy:** speech is local playback and dictation only, not a file transcriber or an export route. Text stays on the machine; audio leaves nothing behind; the only writes are explicit `speak` playback and an approved `/speech-install`. `allowUntestedHost` is ignored: other releases start and report untested status while only a missing required host API is refused.
- **Greenfield and public API only:** Zero legacy shims or dead exports; use `@opencode/plugin` public API only; keep host tests isolated via `test/host/isolate.ts`.

## Changes and releases

- Commit rebuilt `dist/` alongside `src/` or `package.json` changes, and run `npm run check` + `mkdocs build --strict`.
- Never push a tag, create a release, or change `release.yml` to publish outside a `v*` tag; the owner cuts releases after merge.

<!-- org-baseline:start -->
## Organisation baseline

- **House style:** British English, short sentences, zero contractions and zero em or en dashes in prose.
- **Brand neutrality:** standalone platforms, services, plugins and contracts never name a client brand.
- **Pull requests:** branch from `master`, keep one concern per pull request and pass `ci` before merge.
- **No direct pushes or unapproved tags:** never push directly to `master` and never tag a release without approval.
- **Secrets:** never commit, log or print credentials, tokens or private keys.
- **Standards:** [repository-style.md](https://github.com/we-the-rebel-alliance/principles/blob/master/how-we-work/repository-style.md).
<!-- org-baseline:end -->
