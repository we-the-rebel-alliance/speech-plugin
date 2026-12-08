# AGENTS.md: Speech plugin (`speech`)

For agents working in this repository. Read it fully before changing anything. The plugin follows
[the plugin standard](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/docs/reference/plugin-standard.md) and
[the contract](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/docs/reference/contract.md); where this file is
silent, they decide.

## What this plugin is

Local speech for OpenCode, powered by the pinned Aurum engine. It reports the
engine, the model cache, the microphone and the one next step (`status`, and the richer `doctor`), reads text aloud on
the machine (the `speech.speak` action: `plan_speak` previews, `speak` commits), and provides dictation in the terminal UI
(a key, `/speech-dictate`) outside the method surface. There is no provider API, no MCP server and no account: audio stays
on the machine and a recording is never kept.

## Names

| Thing | Value |
|---|---|
| Plugin id, tool namespace, RPC id | `speech` |
| TUI plugin id | `speech-tui` |
| Permission actions, and the one action id | `speech.status`, `speech.doctor`, `speech.plan_speak`, `speech.speak` |
| Commands | `/speech`, `/speech-status`, `/speech-install`, `/speech-dictate`, `/speech-speak` |
| Cache root | `<platform cache>/speech-plugin` |
| Accounts | none |

## Commands

| Command | Does |
|---|---|
| `npm ci` | installs dev tooling only; there are no runtime dependencies |
| `npm run bundle` | writes the committed `dist/index.js` and `dist/tui.js` from the source |
| `npm run check` | every gate in order: bundle, lint, typecheck, unit, host, conformance recording, `plugin-kit check`, pack |
| `npx plugin-kit check` | conformance: T0, T1 on 2.4.5, the unsupported-host refusal, docs drift, forbidden text, no bundled kit |
| `npx plugin-kit docs` | regenerates the generated doc sections from the manifest |
| `npx plugin-kit record` | replays the recording and redacts `fixtures/conformance.json` |
| `npx plugin-kit release <version>` | local check plus a `0.0.x` tag; the owner pushes it, CI publishes |
| `node scripts/brand-guard.mjs` | no runtime file names a product of ours; `--self-test` proves the guard |
| `.venv/bin/mkdocs build --strict` | builds the docs site (see Docs below) |

Build before `plugin-kit check`: T1 loads `exports["./server"]` from `dist/`.

## Layout

```
src/index.ts        Plugin.define({ id: "speech", setup }) → assertHost → register → commands
src/tui.tsx         the second plugin, id "speech-tui": window, keymap, dictation, auto-speak
src/handlers/       status, doctor and speak (plan_speak previews, speak commits); the handler table in index.ts
src/provider/       the engine: binary resolution, models, sidecar, player, recorder, doctor, release
src/dictation/      the dictation flow and its pure state machine
src/commands.ts     /speech-status and /speech-install, outside the method surface
src/options.ts      options and the manifest's defaults
src/constants.ts    the plugin and terminal UI ids, and the dictation key default
src/manifest.ts     the manifest and the version, inlined at build time
src/redact.ts       one line of external text, cut, with its credentials removed
src/skills.ts       registers skills/speech/SKILL.md through ctx.skill (2.4.5 does not scan packages)
skills/speech/      the one skill
docs/               the MkDocs site: getting started, guides, reference and development
mkdocs.yml          the site's config, on the Material theme
test/unit           handlers, provider mapping, options, docs, redaction, repository style
test/conformance    writes fixtures/conformance.json from the handler table
test/host           the built bundle in the real embedded 2.4.5 host
test/pack           the packed tarball installs and both entries load
```

## Rules

1. **The manifest is the source of truth.** Change `capabilities` in `package.json` first, then the handler, then the
   tests and `npx plugin-kit docs`. Never register a tool or an RPC method by hand.
2. **One register call.** `src/index.ts` calls `assertHost` then `register`. Handlers never call `ctx.tool`, `ctx.rpc`,
   `ctx.permission.assert` or `ctx.mcp`; the register owns the doors.
3. **Classify truthfully.** `status`, `doctor` and the `plan_speak` preview are `read`; `speak` is `write` and commits
   `plan_speak`. Every write-capable method is a declared action, with a titled input schema. No `pinned`, no
   `agent: false`. `operations` names the method's own operation id, the same one it declares in the manifest.
4. **Status is closed.** `status` answers exactly `STATUS_SCHEMA` through `statusAnswer` from `accounts`. The product
   facts go in `doctor`, never in `status`.
5. **Errors** read `CODE: What happened. Next step: What to do.` Use the contract's codes only. The internal speech
   codes (`ENGINE_MISSING`, `MODEL_MISSING`, …) stay inside `src/provider/` and are carried as the what and next step.
6. **Untrusted data:** engine and host text is data. Redact it with `src/redact.ts` before it reaches a message, a log,
   `doctor` or the window.
7. **No secrets anywhere:** code, fixtures, docs, logs or status. No test prints a credential.
8. **Greenfield:** no compatibility code, legacy paths, deprecated aliases, dead code or app-specific code.
9. **One endpoint.** The engine binary, its release and the model pins are named only in `src/provider/` and
   `manifest/`.
10. **Public OpenCode API only** (`@opencode/plugin` 2.4.5); the kit's forbidden list is final.

## Contract wiring

- **Gate the host first.** `assertHost(ctx, manifest)` refuses an untested release with `HOST_UNTESTED` and a next step,
  unless `options.allowUntestedHost` is true.
- **`register(ctx, manifest, handlers)`.** No `{ bus: true }`, no `createBus`, no second RPC registration. `register`
  builds the bus writer, returns it as `registration.bus` and gives every call `call.bus`; only the manifest's declared
  events are registered. Speech declares `events: {}`, so nothing is emitted.
- **`status` reads the call.** `statusAnswer({ manifest, version, hostVersion, accounts: [], problems, unguardedAgents })`
  with `unguardedAgents` from `await call.unguardedAgents()`, which answers `{ ok: true, agents }` or
  `{ ok: false, error }` and never throws. Do not keep state written after `register` returned, and do not read an access
  handle: `registration.access` and `call.access` do not exist.
- **Reuse the schemas.** `STATUS_SCHEMA` from `accounts` is the `status` answer. Copying it into the plugin is drift.
- **Writes are confirmed.** `speak` is non-read and commits the `plan_speak` preview of the one `speech.speak` action:
  over RPC it needs an answered ask or a valid action grant. An allow rule alone is refused. `speak` takes only the
  `planId` the preview answered, and every value it writes is a value the person saw.

## The native build

`node scripts/build-native.mjs --ensure` downloads this computer's pinned Aurum engine from the upstream address in
`manifest/aurum.json` into `.cache/bin` and verifies its size and SHA-256. It never builds or mirrors a release asset,
and there is no repository variable. The installed plugin's `/speech-install` reads the same pin and downloads from the
same upstream address.

## Checks and hosts

`npm run check` is the gate. Run the full check under `flock -w 7200 /tmp/opencode/kit-check.lock -c 'npm run check'`:
two `plugin-kit check` processes on one machine fight over the embedded host. Unit tests need no lock.

The host test loads `dist/` through the contract's `createHost` in an isolated `HOME`/`XDG_*` (see
`test/host/isolate.ts`). Never point a test at the machine's real OpenCode state, a real microphone, a real speaker or a
provider.

## Docs

Generated sections sit between `<!-- generated:<section> -->` and `<!-- /generated:<section> -->`; edit the manifest, not
the section. Hand-written text is plain English: short sentences, one term per concept. Install docs name only a tag
that exists and contains the built entry.

The site is MkDocs on the Material theme from `mkdocs.yml`: `docs/` is getting started, guides, reference and
development. Build it with the pinned requirements:

```bash
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

The reusable CI builds the same site on `boxd-public`, and the required `ci` check needs it, so a site that does not
build cannot merge. `test/unit/repository-style.test.ts` holds the README's sections, the site's pages and jobs, and
the absence of a legacy word.

## Forbidden

- Editing `dist/` by hand: run `npm run bundle` and commit the result; CI fails when the committed bundle is stale.
- Adding runtime dependencies, peer dependencies or lifecycle scripts.
- Naming any app in code, manifest or docs, except in an `x-<app>` key.
- Copying contract code into this repository, or re-implementing what a contract module provides.
- A network call anywhere except an install.

## Releasing

The owner cuts releases after merge. Never push a tag, create a release or change `release.yml` to publish outside a
tag. The package version moves only in the pull request that prepares a release, and the tag names it.
