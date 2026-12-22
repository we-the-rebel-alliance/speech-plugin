# Changelog

**Pending changes**

- Move the `@we-the-rebel-alliance/plugin-contract` pin from tag `v0.10.0` (commit `2b82d278d07186852382fba26b51f974f3529466`) to the prerelease tag `v0.0.0-beta` (commit `06404083bb6a9f201e05c95410afefcbee0ca570`), and record it as version `0.0.0-beta` in `NOTICE`, `README.md` and `docs/reference/contract.md`. `dist/` is rebuilt against it. The plugin's own version does not change.
- The contract pin assertion accepts a tag that carries a prerelease suffix, so a pin such as `v0.0.0-beta` passes the check that `package.json`, the lockfile and the pages name the same tag and commit.

## [0.0.8] - 2026-12-20

- Export `presentation.v1.json` and the SVG and PNG icons for neutral and branded hosts.
- Pin `plugin-contract` `v0.10.0`, commit `2b82d278d07186852382fba26b51f974f3529466`.
- Check the connection metadata and exported artwork in the packed plugin.

## [0.0.7] - 2026-12-19

- **OpenCode 2.6.4 and contract pin (`v0.9.0`):** upgrades `@opencode/plugin` and `@opencode/sdk` to `2.6.4`, sets `host.opencode` to `>=2.5.1 <2.7.0` (`tested: ["2.6.4", "2.5.1"]`), and pins `@we-the-rebel-alliance/plugin-contract` (`plugin-contract` v0.9.0) at commit `d4a0d0db5b48e06d883555ab9fb39ba94e6c692a` over `git+https://`.

## [0.0.6] - 2026-12-16

### Changed

- The OpenCode host pin moves to **2.5.1**: `@opencode/plugin` and `@opencode/sdk` are `2.5.1`, the unused `@opencode/client` is dropped, the supported range is `>=2.4.5 <2.6.0` and the tested list is `["2.5.1"]`. A 2.4.1 to 2.4.4 host is now outside the range and needs `allowUntestedHost`.
- The contract pin moves to `@we-the-rebel-alliance/plugin-contract` `v0.6.0`, commit `b3af392c48abf670a85706b13230af0db119d63e`, by way of `v0.5.0` (`998140ecede77730e394dbde4dbdbc5fdb253557`): `register(...)` receives `{ telemetry: { version: VERSION } }` and trace headers are stripped on external asset downloads. `dist/`, `fixtures/conformance.json`, `NOTICE` and the generated docs are rebuilt against it.
- Decision 0058 standards: the managed README header, the concise `AGENTS.md`, the `LICENSE` copyright owner, and the organisation's reusable CI, repository check and release workflows.
- Dead code, unused fixture knobs and stale docs are removed.
- The install pins in the README and the docs move to `v0.0.6`.

## [0.0.5] - 2026-12-08

### Changed

- The OpenCode host pin moves to **2.4.5**: `@opencode/client`, `@opencode/plugin` and `@opencode/sdk` are `2.4.5` from npm, and the manifest's tested list is `["2.4.5"]`. The supported range stays `>=2.4.1 <2.5.0`, so a 2.4.5 host is tested and 2.4.2 to 2.4.4 stay in range but untested.
- The contract pin moves to `@we-the-rebel-alliance/plugin-contract` `v0.4.3`, commit `a1c2ddc6f4337d061285081cb70a884ce8891f90`. `dist/`, `fixtures/conformance.json`, `NOTICE` and the generated docs are rebuilt against it.
- The organisation's reusable plugin CI and release workflows are called at the reviewed `.github` commit `9845d9676dc7424f09171cec82ebefa97e77b88a` (the commit after `#51`), and `ci.yml` and `release.yml` set `NODE_EXTRA_CA_CERTS` to the runner's CA bundle so the Node steps and `npm ci` trust the `boxd-public` proxy.
- The install pins in the README and the docs move to `v0.0.5`.

## [0.0.4] - 2026-12-07

### Changed

- The contract pin moves to `@we-the-rebel-alliance/plugin-contract` `v0.4.2`, commit `d6528fdf5b2a486424583473e294e491ba0255f9`, so a refused `speak` carries the contract's final declined-change wording: the person declined it or cannot be asked in this run, so the agent tells them it was not done instead of looking for another way. `dist/`, `fixtures/conformance.json`, `NOTICE` and the generated docs are rebuilt against it.
- `speak`'s description no longer states the plugin's own permission setting. It says what the tool does, which text it reads and that it takes only the `planId` from `plan_speak`.

### Fixed

- `plan_speak` checks the engine and the text-to-speech models before it answers a plan. When either is missing it refuses with `UNAVAILABLE` and the `/speech-install` next step, instead of previewing "Read N characters aloud on this machine" and failing only at the commit. Nothing downloads by itself.
- The skill, `docs/capabilities.md`, the speaking and engine guides, the quickstart and the errors reference describe the preview's engine check and the final refusal.

## [0.0.3] - 2026-12-07

### Changed

- Package, tool namespace, commands, skill, cache folder and docs move to `@we-the-rebel-alliance/speech-plugin` (`speech`, `/speech`, `/speech-status`, `/speech-install`, `/speech-dictate`, `/speech-speak`).
- The contract pin moves to `@we-the-rebel-alliance/plugin-contract` `v0.4.1`, commit `ae5b758c92cc6652d8738ce130b766026cfbbabd`, with `dist/`, `fixtures/conformance.json` and generated docs rebuilt against it.
- Manifest declares method `operations`, nullable option defaults, `speech.speak` action metadata, egress hosts and stable `toolList`, and docs regenerate with zero em dashes.

### Fixed

- `VP-1`: re-resolve the Aurum engine lazily when missing and refresh after install so `speak`, `doctor` and TUI dictation work immediately after `/speech-install` without reloading OpenCode.
- `VP-2`: forward per-event frame duration from `Recorder` through `DictationFlow` into `Endpointer.push` and preserve wall-clock floor smoothing across Aurum `v0.0.24`'s 100 ms level cadence.
- `VP-4`: sweep orphaned `<cache>/tmp/<pid>-*` directories whose owning process has exited on provider and engine startup so crashed hosts leave no raw microphone WAV files behind.
- Tree-shake unused frozen tables out of `dist/` and extend `scripts/brand-guard.mjs` and unit tests to scan `dist/`, verifying zero brand hits and zero em dashes across the repository.

## 0.0.0 (2026-12-06)

Speech is a local speech plugin for OpenCode on plugin-contract v0. It signs in to nothing, reads no source and emits no
bus event: it reports the speech engine, the models and the machine's microphone, and reads text aloud. Dictation and the
window stay in the terminal UI.

### Added

- The `capabilities` manifest: `status`, `doctor` and the `plan_speak` preview (read), `speak` (write, committing
  `plan_speak`), the local `speech.speak` action, and no accounts, sources or events.
- One `register` call wires the four methods as agent tools in the `speech` namespace, as `tools.speech.<method>` in Code
  Mode, and as `POST /api/rpc/speech/<method>`; the access rules are generated from `access` and the methods.
- `status` answers exactly the contract's status shape through `statusAnswer`, with the one next step: install the
  engine, install the models, grant the microphone, or nothing.
- `doctor` answers the engine's path, version, source and verification, each model's cache state, the microphone
  permission and input/output devices, the dictation key and submit mode, the access level, the tool counts and the
  problems.
- `plan_speak` previews the one `speech.speak` action and writes nothing: it answers the exact text and voice the commit
  will use, so a person confirms what will be said. `speak` commits the plan, reads the text on the local speaker,
  deletes the temporary WAV on every path, and answers `UNAVAILABLE` with the engine's next step when it cannot.
- The pinned Aurum 0.0.24 engine and the speech models are downloaded only by `/speech-install`, verified by size and
  SHA-256, and cached under `speech-plugin`; `status` and `doctor` work without them.
- The terminal UI keeps the keybind, `/speech-dictate`, `/speech-speak`, the `/speech` window, auto-speak and the opt-in
  transcript history.
- The contract pin moves to `plugin-contract` v0.4.0, commit `842ab9885458dc39c6264066802e19542062bbd2`, the wave
  release with the action metadata, event schemas and package rules. `package.json`, the lockfile and the contract pages
  name the tag and commit; the manifest is unchanged, because the one action already declares a titled input.
- Docs, the `speech` skill and `AGENTS.md` written for this release; the generated sections come from the manifest.
