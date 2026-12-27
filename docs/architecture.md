# Architecture

Speech has two plugin definitions and a host-agnostic provider:

```
src/index.ts            server part: assertHost → registerForHost → /speech-status and /speech-install
src/tui.tsx             terminal UI part: the window, the keymap, dictation and read-aloud
src/handlers/           status, doctor, plan_speak and speak: schemas, answers and the next step
src/host-grants.ts      test-only typed grant dependency for the kit register seam
src/provider/           Aurum: sidecar, recorder, player, endpointer, WAV checks, models, doctor and pinned release
src/dictation/          the one dictation flow, phase labels and opt-in transcript history
src/commands.ts         /speech-status and /speech-install, outside the method surface
src/options.ts          the plugin's options, with the manifest's defaults
src/constants.ts        the package name, terminal UI id and dictation key defaults
src/manifest.ts         the capabilities manifest and the version, inlined at build time
src/redact.ts           one line of external text, cut, with its credentials removed
src/skills.ts           reads skills/speech/SKILL.md and registers it through ctx.skill
```

Each entry is bundled into one self-contained file, `dist/index.js` and `dist/tui.js`, with the contract's modules and
the shared code inlined and only the host's modules external.

## The doors

`src/index.ts` is one `Plugin.define({ id: "speech", setup })`:

1. `assertHost(ctx, manifest)` checks the required host APIs and starts on every OpenCode release. OpenCode `2.6.7` is
   the target and `tested` stays empty, so status reports an untested release in `host.note`; only a missing required
   host API is refused, naming it, and `allowUntestedHost` is ignored.
2. `registerForHost(ctx, manifest, handlers, telemetry, dependencies)` calls the kit's `register(ctx, manifest,
   handlers, wiring)` and wires `status`, `doctor`, `plan_speak` and `speak` through doors 1 to 3: an agent tool in the
   `speech` namespace, `tools.speech.<method>` in Code Mode and automations, and `POST /api/rpc/speech/<method>`. The
   same call generates the access rules from `methods` and `access`, and builds the bus writer (`call.bus`) even though
   this plugin declares no events. `plan_speak` and `speak` are the preview and the commit of the one `speech.speak`
   action. The fifth `dependencies` argument is test-only: `src/index.ts` passes four arguments and supplies no grant
   authority. In production, grant commits refuse with `GRANT_INVALID` while the permission ask path
   remains.
3. The packaged `skills/speech/SKILL.md` is registered in setup through `ctx.skill.transform`: OpenCode does not
   scan an installed plugin package for skills, so a package that only ships the file lists no skill.
4. `/speech-status` and `/speech-install` are person-facing commands, registered with `ctx.command`; they are outside
   `capabilities`.

## The two processes

```
OpenCode TUI process
  speech-tui plugin
    ├─ aurum record -O <wav> --level-events   (one child per utterance)
    ├─ aurum play <wav>                       (one child per reply)
    └─ sidecar client ── JSONL ──▶ aurum converse --stdio (warm)
                                      ├─ whisper.cpp STT
                                      └─ Kitten TTS

OpenCode server process
  speech plugin
    ├─ tools + RPC: status, doctor, plan_speak, speak
    └─ commands: /speech-status, /speech-install
```

The two parts are separate processes and share no sidecar and no temp folder; each removes only its own. The TUI builds
the doctor model from the shared module for its window (the contract's RPC envelope needs a session, and the window can
open with none); the server's `doctor` method answers the same model over door 3 for apps.

## The engine

`aurum converse --stdio` is a long-lived JSONL process: `transcribe`, `synthesize`, `abort`, `shutdown`; events are
`ready` with `caps`, `user_final`, `synthesized`, `error` and `shutdown`. The plugin keeps one request in flight, queues
the rest, and never lets a late event resolve a timed-out request. When a request times out the plugin retires that
child and starts a fresh one on the next request; a crash is never retried in place.

`aurum record` owns the microphone, so the plugin needs no `ffmpeg`; `aurum play` owns the speaker, so it needs no
`afplay`. `/speech-install` downloads the pinned engine from the plugin release named in `manifest/aurum.json` into
`<cache>/native/<tag>/aurum/<platform>/`, using the committed `manifest/aurum.json` and nothing else, verifies its size
and SHA-256, and makes it executable. The engine path is re-resolved lazily when missing and refreshed on install, so
`speak`, `doctor` and TUI dictation start working immediately after `/speech-install` without reloading OpenCode. An
`aurumPath` option or `SPEECH_AURUM_PATH` takes precedence and is labelled unverified. The engine's `--version` is
checked before the sidecar starts; a build older than 0.0.24 is refused.

The maintainer's `scripts/build-native.mjs --ensure` downloads this computer's pinned engine from the same pinned
address into `.cache/bin` and verifies it. There is no repository variable and no mirror: the installed plugin reads
the same pin and downloads from the release URL it names.

During dictation, the recorder forwards per-event frame durations from Aurum `0.0.24`'s 100 ms `--level-events` cadence
into the endpointer, keeping wall-clock noise-floor smoothing and pause detection accurate across 100 ms ticks. Silence
never reaches the model: the plugin measures the WAV (peak and voiced milliseconds) and ends the turn with no speech. On
provider and engine startup, the plugin sweeps orphaned `<cache>/tmp/<pid>-*` folders whose owning process has exited so
a crashed host leaves no temporary microphone WAVs behind.

## The models

Models are downloaded, never shipped. `manifest/models.json` pins each file by exact size, SHA-256 and revision. Files live under `<cache>/engine/{models,tts}`, the layout Aurum expects, and that folder is passed to the engine
commands that read them (`converse --stdio`, `record` and `doctor`) as `--cache-dir`, so the file `/speech-install`
writes is the file the sidecar reads. Each role's files are hashed again before the engine first reads them. `assetsDir`
takes precedence for a pre-seeded install and forbids downloading.

## Status and doctor

`status` is the contract's closed shape: name, version, host, state, the empty account list, the unguarded agents and
one next step. `doctor` is the product model: the engine facts (path, version, source, verification, a coded error), the
model cache, the microphone permission and device names, the dictation key and submit mode, the access level, the tool
counts and the problems. The window, `/speech-status` and the TUI read `doctor`; every app that needs the contract's
shape reads `status`.

The status state is `error` while a next step remains (the contract derives `error` from its problems) and `ready` when
nothing is left. Speech has no accounts, so `needs_sign_in` never applies.

## Errors

Every handler failure uses the contract's codes: `INPUT_INVALID` for a bad call, `PLAN_INVALID` for a commit without its
preview's plan, `UNAVAILABLE` for an engine, model or playback failure,
`OPTIONS_INVALID` at setup. An untested OpenCode version is not refused: the plugin starts and `status` reports it as
untested; only a missing required host function is refused, naming it. The internal speech codes
(`ENGINE_MISSING`, `MODEL_MISSING`, `SIDECAR_FAILED`, …) never cross a door; their meaning travels in the message's
what and next step, and `doctor` names them precisely.

## Platform facts

- OpenCode has no composer API in the terminal UI. A transcript reaches the prompt either by
  `client.session.prompt` (send) or by a prefilled `ui.dialog.prompt` (review).
- A TUI plugin registers a key with `keymap.layer`; the OS may take a combination before the plugin sees it. macOS uses
  `ctrl+space` for input-source switching, hence the shift form there.
- The microphone grant belongs to the responsible process (the terminal or host app). A child inherits that decision;
  the plugin reports it and never bypasses it.
- The engine is a pinned child process, never an in-process library, and every child is killed by the PID the plugin
  recorded.
