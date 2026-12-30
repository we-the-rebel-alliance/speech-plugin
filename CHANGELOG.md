# Changelog

## [0.0.9] - 2026-12-30

- **Contract:** moves to `plugin-contract` v0.8.3, commit `cccf84a31421717b335bde9f7d06bf86e5a863ec`.
- **Permissions:** adopts allow-by-default permissions under the default `options.access: "all"`: every non-denied
  method runs without forcing a prompt, while explicit user OpenCode `ask` or `deny` rules, `ask-changes`,
  `read-only`, manifest `effect: "deny"`, operator policies, signed action grants and durable single-use plans remain
  enforced across every door. `methodRequiresAsk` is removed from `access`.
- **Release line:** the package version is the plain `0.0.9` release (`vX.Y.Z` tags), with no prerelease suffix.
- **Capabilities audit:** against plugin-contract v0.8.3, `sources` stays empty and the one local `speech.speak` action
  remains complete. Local diagnostics and model state are a closed `doctor` read, not an app-bindable snapshot feed;
  dictation, `/speech-speak` and `/speech-install` are terminal UI or person commands outside `capabilities`; and
  `speech.speak` is the only mutating method, with its preview and commit already declared.
- **Docs and tests:** state allow-by-default permissions, pin the plain `v0.0.9` install tag and the plugin-contract
  v0.8.3 commit, refresh the skill and generated docs, and prove user ask and deny rules refuse the RPC commit before
  any effect while an allow rule runs it under `access: all`.

## [0.0.0-beta.3] - 2026-12-28

- **Contract:** moves to `plugin-contract` v0.0.0-beta.6, commit `c8fbd1b6d9af4bdb8459ef82f6979051c16aed23`.

## [0.0.0-beta.2] - 2026-12-27

- **Contract:** moves to `plugin-contract` v0.0.0-beta.3, commit `adf52f959f68bab604d8a28c457f7d60a1517986`.
- **Engine downloads:** `manifest/aurum.json` names this plugin's `v0.0.0-beta.2` release for the unchanged Aurum
  `v0.0.24` binaries (accompanied by `aurum-notices.txt`), keeping the same size and SHA-256 checks and cache path so
  existing verified installs are reused without another download. `source` and `commit` continue to name the upstream
  Aurum release.
- **Release workflow:** pins `reusable-plugin-release.yml` at `676c58ee37ae4d3661ffca68150f37bfe84adabc` and attaches
  the verified Aurum binaries and `aurum-notices.txt` only when cutting the release tag named in `manifest/aurum.json`.

## [0.0.0-beta.1] - 2026-12-27

- **Contract:** moves to `plugin-contract` v0.0.0-beta.2, commit `e6eb2d0715665d27fbe5f921171c5de224d2c3bd`.
- **Storage of previews:** the content of a preview is deleted from the local file when its commit ends, or at the next
  preview or start after its 15 minutes if nobody commits it. The answer of a successful commit stays for at least seven
  days, so a repeated commit gets the same answer and nothing runs twice.

## [0.0.0-beta] - 2026-12-27

- **Contract:** moves to `plugin-contract` v0.0.0-beta.1, commit `db6f0b6c3d407022e0ec8527df9063589a33fc10`.
- Bump the beta host baseline from stock OpenCode `2.6.6` to `2.6.7` (released 2026-12-22): manifest `host.opencode`
  and the `@opencode/plugin` and `@opencode/sdk` dev pins move to exact `2.6.7` with `tested: []`, and `@opencode/pty`
  stays `0.6.1`.
- Remove dead code and duplicate tests, tighten the four tool descriptions and the namespace within 300 characters
  with explicit routing boundaries against ElevenLabs, Plaud and Utilities speech, sharpen the `speech` skill and refresh
  the docs, fixtures and bundles to match the code and manifest.
- Prepare the v2 beta on exact OpenCode `2.6.6`: manifest `capabilities.version` 2, `host.opencode` `2.6.6`
  with `tested: []`, `@opencode/plugin` and `@opencode/sdk` at `2.6.6`, the action field as `effects: ["local"]`, and
  the presentation sidecar at v1. `allowUntestedHost` has no effect: another release starts and is reported as untested.
- Move the `@we-the-rebel-alliance/plugin-contract` pin from tag `v0.10.0` (commit `2b82d278d07186852382fba26b51f974f3529466`) to the prerelease tag `v0.0.0-beta` (commit `78e3b630da527a181959529001963477ddd046ba`), and record it as version `0.0.0-beta` in `NOTICE`, `README.md` and `docs/reference/contract.md`. `dist/` is rebuilt against the v2 interface.
- Strengthen the synthetic engine tests: effect-free preview, approved local playback through the embedded 2.6.6 host,
  refusal with a valid plan over RPC, replay without a second effect, cancellation before and during playback, model and
  native pin checks, declined install, and file input refusal. No microphone, speaker, provider call or real engine is
  used.
- Refresh the skill, README, docs and generated sections for truthful local scope: no accounts or sign-in, no file
  transcription, no transcript or audio export, and no cloud speech.
- Add a test-only typed fifth dependency to `registerForHost` for the synthetic register/act tests: public keys,
  audience, single-use store and optional clock come only from that test dependency, never from a host context symbol,
  user options or a plugin-generated key. Production `src/index.ts` passes none and claims no host-supplied injection;
  grant commits fail closed with `GRANT_INVALID`. Add synthetic actual register/act path tests for granted, denied, stale
  plan, manifest and consent, single-use, failed-plan and status behaviour.
- Harden engine and model downloads with shared manual redirect checks: at most three hops, HTTPS only, credentials
  omitted with no ambient auth transfer, no non-default ports and exact pinned hosts. A pinned GitHub Release asset URL
  may follow only the exact canonical hosts `objects.githubusercontent.com` and `release-assets.githubusercontent.com`,
  and a model pinned at `huggingface.co` may follow `hf.co`; missing locations, downgrades, lookalikes and other wrong
  origins are refused, and the immutable SHA-256 check runs after any redirect. Pin the manifest egress list to those
  two exact GitHub CDN hosts instead of a wildcard. Add focused offline synthetic tests.
- Run the CI install test on exact OpenCode `2.6.7`, matching the manifest.
- Clarify privacy copy: audio, temporary recordings and opt-in transcript history stay local, while dictated text
  submitted into a session prompt can reach that session's model provider.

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
