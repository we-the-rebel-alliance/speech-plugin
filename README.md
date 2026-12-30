# Speech plugin for OpenCode

<!-- header:start -->
<!-- header:meta {"title":"Speech","tagline_1":"Local dictation and read-aloud for OpenCode.","tagline_2":"Private speech on the machine, with zero cloud.","strip":"Local STT and TTS \u00b7 /speech-dictate \u00b7 /speech-speak \u00b7 SHA-256 verified engine","licence":"MIT","lang":"TypeScript","has_release":true} -->

<div align="center">

[![ci](https://github.com/we-the-rebel-alliance/speech-plugin/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/we-the-rebel-alliance/speech-plugin/actions/workflows/ci.yml)
[![docs](https://img.shields.io/badge/docs-mkdocs%20material-blue.svg)](https://we-the-rebel-alliance.github.io/speech-plugin/)
[![release](https://img.shields.io/github/v/release/we-the-rebel-alliance/speech-plugin?include_prereleases&label=release&logo=github)](https://github.com/we-the-rebel-alliance/speech-plugin/releases)
[![licence](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)
[![runtime](https://img.shields.io/badge/runtime-TypeScript-orange.svg)](#development)

</div>

```text
 ____                       _
/ ___| _ __   ___  ___  ___| |__
\___ \| '_ \ / _ \/ _ \/ __| '_ \
 ___) | |_) |  __/  __/ (__| | | |
|____/| .__/ \___|\___|\___|_| |_|
      |_|

   Local dictation and read-aloud for OpenCode.
   Private speech on the machine, with zero cloud.
```

<div align="center">

**Local dictation and read-aloud for OpenCode. Private speech on the machine, with zero cloud.**
Local STT and TTS · /speech-dictate · /speech-speak · SHA-256 verified engine

[Docs](https://we-the-rebel-alliance.github.io/speech-plugin/) · [Quickstart](#30-second-start) · [Contract](docs/reference/contract.md) · [Development](#development) · [Security](https://github.com/we-the-rebel-alliance/speech-plugin/security/policy)

</div>

<!-- header:end -->

Speech is local dictation and read-aloud for OpenCode. It reads text aloud on this machine and dictates into a session from the terminal
UI. The speech engine and the models run on the machine, so audio, temporary recordings and any opt-in transcript
history stay there, and a recording is never kept. Dictated text submitted into a session prompt can reach that
session's model provider. It is for a person who works in OpenCode and would rather speak than type: there is no
account, no API key and no cloud speech provider.

Speech is a plugin for [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) manifest v2.
`v0.0.9` is the current release for OpenCode 2.6.7; `tested` is empty, and another release starts and reports that version
as untested, refusing only if a required API is missing.

## What it does

- Dictate into the active session from the terminal UI, with a key or `/speech-dictate`.
- Read text aloud on the machine with the `speech.speak` action (preview, then commit), `/speech-speak` or auto-speak.
- Report the engine, the model cache, the microphone and the one next step with `status` and the richer `doctor`.
- Download the pinned engine and the missing models once, from `/speech-install` or the window, each verified by size and
  SHA-256 before it is used.
- Keep audio on the machine: a recording is transcribed and deleted, and a transcript is not kept unless asked.

## Contract

- **For:** a person who works in an OpenCode session and would rather speak than type. Speech dictates one utterance
  into the active session and reads text aloud on the same machine, with no account, API key or cloud speech provider.
- **Not for:** transcribing or exporting an audio file, transcribing a recording or a meeting, or a vendor's speech
  service. Speech has no file input and writes no transcript or audio file for export.
  [plaud-plugin](https://github.com/we-the-rebel-alliance/plaud-plugin) holds a recorder's recordings,
  [granola-plugin](https://github.com/we-the-rebel-alliance/granola-plugin) holds meeting notes,
  [elevenlabs-plugin](https://github.com/we-the-rebel-alliance/elevenlabs-plugin) holds a hosted speech provider, and
  the utilities plugin's speech tools transcribe or generate WAV files rather than dictate live or read replies aloud.
  The hosted speech service's own `speech mcp` face (voices, voiceprints, transcription, dialogue, live translation,
  calls) is a separate thing: this plugin registers no MCP server, signs in to nothing and reaches no service, and stays
  local dictation and read-aloud.
- **Publishes:** a GitHub Release for each tag `v<version>`, with the package tarball (plugin-contract
  manifest v2, `capabilities.version` 2, the `./server` and `./tui` entries), `conformance.json` (the `plugin-kit check`
  report for the v2 contract) and `SHA256SUMS` (one SHA-256 for each of the other two files, each named by bare
  filename).
- **Consumes:** `@we-the-rebel-alliance/plugin-contract` v0.8.3, at commit `cccf84a31421717b335bde9f7d06bf86e5a863ec`
  (`package-lock.json` resolves the same commit), bundled at build time;
  OpenCode's plugin API 2.6.7, with OpenCode 2.6.7 the supported target, `tested` empty pending release
  qualification, and other versions starting and reporting untested status, refusing only when a required API is
  missing, pinned by its npm SHA-512; Aurum 0.0.24 and the speech models, pinned by tag or revision and by SHA-256 in
  `manifest/`. It reaches no vendor API and no MCP server.
- **Run by:** a person's own OpenCode, which installs it from a release tag `v<version>`; `deploy` neither runs it nor pins
  it. [The full contract](docs/reference/contract.md) has the details.

### Connection display

Hosts can load `./package.json` and `./presentation.v1.json` from the installed package without starting the plugin.
Use `./icon.svg`, `./icon-128.png` or `./icon-256.png` for the plugin. Supply your own product name, logo and theme through
[the presentation API](https://github.com/we-the-rebel-alliance/plugin-contract/blob/v0.8.3/docs/reference/presentation.md).
This plugin declares no separate account flow. Check service and local prerequisites before showing it as ready.

## Highlights

- **Local by default.** The pinned Aurum engine does the speech-to-text and the text-to-speech on the machine, and the
  default path makes no network call.
- **No account, no key.** There is nothing to sign in to: no provider API, no MCP server and no cloud speech service.
- **A recording is never kept.** A turn is a temporary WAV in a private `0700` folder, mode `0600`, deleted after
  transcription on success, failure and cancel.
- **Verified before it runs.** The engine and every model file are pinned by size and SHA-256 in `manifest/`, and a
  mismatch is refused.
- **One access ceiling.** Permissions are allowed by default under `all`; `ask-changes` or `read-only` covers every
  method, and a later rule of the person's still wins.
- **The contract's closed status.** `status` answers exactly the contract's shape; the product facts live in `doctor`
  and the `/speech` window.
- **One report, one model.** The window, `/speech-status` and the `doctor` method answer from one model.
- **No runtime dependencies.** The built entries are committed, so the install needs no build step.

## 30-second start

```sh
# 1. add the plugin, then reload OpenCode
opencode plugin add github:we-the-rebel-alliance/speech-plugin#v0.0.9
opencode reload

# 2. in OpenCode, run /speech-install once to download the pinned engine and models
# 3. dictate with ctrl+shift+space (macOS) or ctrl+space (Linux)
# 4. run /speech-speak to read the last reply aloud
```

## Documentation

- **Getting started**: [installation](docs/getting-started/installation.md),
  [quickstart](docs/getting-started/quickstart.md), [configuration](docs/configuration.md).
- **Guides**: [dictation](docs/guides/dictation.md), [speaking aloud](docs/guides/speaking.md),
  [the engine and models](docs/guides/engine.md), [accounts](docs/accounts.md),
  [automations](docs/automations.md), [security](docs/security.md).
- **Reference**: [contract](docs/reference/contract.md), [capabilities](docs/capabilities.md),
  [errors](docs/reference/errors.md).
- **Development**: [architecture](docs/architecture.md), [testing](docs/development/testing.md),
  [CI](docs/development/ci.md), [release](docs/development/release.md).

The site is **https://we-the-rebel-alliance.github.io/speech-plugin/**.

## Capabilities

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | `speech.status` |
| `doctor` | read | none | `speech.doctor` |
| `plan_speak` | read | none | `speech.plan_speak` |
| `speak` | write | none | `speech.speak` |

### Sources

| Source | Kind | Reads or output | Method | Category | Private | Operations | Cost |
|---|---|---|---|---|---|---|---|

### Actions

| Action | Effects | Preview | Commit |
|---|---|---|---|
| `speech.speak` | local | `plan_speak` | `speak` |

### Bus events

None.
<!-- /generated:capabilities -->

## Errors

A method call fails with one of the contract's codes. Speech's internal speech codes never cross that door: an engine,
model or playback failure answers `UNAVAILABLE`, and its message carries the reason and the one next step (for example
"run /speech-install", or the ALSA library to install). `doctor` and `/speech-status` name the precise condition, and
[docs/reference/errors.md](docs/reference/errors.md) lists the conditions and their next steps.

<!-- generated:errors -->
| Code | Meaning |
|---|---|
| `NEEDS_SIGN_IN` | the account is not signed in |
| `SCOPE_MISSING` | the call needs a scope the person has not confirmed |
| `ACCOUNT_REQUIRED` | the plugin serves several accounts and the call names none |
| `ACCOUNT_UNKNOWN` | the call names an alias the plugin does not serve |
| `ACCOUNT_MISMATCH` | the item belongs to another account |
| `CURSOR_INVALID` | the cursor is malformed, or belongs to another source, account or scope |
| `CURSOR_EXPIRED` | the provider no longer keeps the history the cursor names |
| `RATE_LIMITED` | the provider asked the plugin to slow down |
| `BUDGET_EXCEEDED` | the read would cost more than the person allows |
| `SOURCE_DISABLED` | the person turned this source or action off |
| `TOO_LARGE` | the answer is larger than the source's maxBytes |
| `INPUT_INVALID` | the input does not match the method's schema |
| `SOURCE_UNKNOWN` | the plugin declares no such source |
| `NOT_FOUND` | the requested item does not exist |
| `SCHEMA_VIOLATION` | an answer does not keep the contract's shape |
| `PERMISSION_DENIED` | the person's grant does not cover the call, or the person declined the change |
| `PLAN_INVALID` | the plan is missing, or belongs to another method |
| `PLAN_USED` | the plan is already in flight or failed after starting |
| `GRANT_INVALID` | the action grant did not verify, or was already spent |
| `HOST_UNTESTED` | OpenCode is outside the plugin's tested range |
| `OPTIONS_INVALID` | the plugin's options do not match their schema |
| `UNAVAILABLE` | the provider could not be reached |
<!-- /generated:errors -->

## Development

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` runs the whole gate: bundle, lint, typecheck, the unit tests, the host test, the conformance recording,
`node scripts/check-contract.mjs` (the contract check with a trusted synthetic provider fixture) and the pack test. The site builds with the pinned requirements:

```sh
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

CI runs the same gate through the organisation's reusable plugin CI, on `boxd-public`, and the required `ci` check
needs every job, so a site that does not build cannot merge. [CONTRIBUTING.md](CONTRIBUTING.md) has the pull request
rules, the manifest-first order for a new capability and the release steps.

## Release

Releases are tags, not npm packages. An annotated tag `v<version>` on a green commit of `master` starts `release.yml`.
Install with `opencode plugin add github:we-the-rebel-alliance/speech-plugin#v0.0.9`.
[docs/development/release.md](docs/development/release.md) has the steps.

## Licence

MIT. See [LICENSE](LICENSE).

Portions are adapted from [oc-aurum](https://github.com/cesar-alves/oc-aurum) by Cesar Alves, MIT; see [NOTICE](NOTICE).
