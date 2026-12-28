# Contract

Speech is local dictation and read-aloud for an OpenCode host. This page says what it is for, what it is not for, what each release
publishes, what it consumes and who runs it. The [README](https://github.com/we-the-rebel-alliance/speech-plugin#contract)
states the same five lines in short.

## For

A person who works in an OpenCode session and would rather speak than type. Speech dictates one utterance into the
active session and reads text aloud on the same machine. The Aurum engine and the speech models run there, so audio,
temporary recordings and any opt-in transcript history stay there, and a recording is never kept. Dictated text
submitted into a session prompt can reach that session's model provider.

There is no account, API key or cloud speech provider. `status` and `doctor` report the engine, the model cache, the
microphone and the one next step, and they answer without an install.

## Not for

- **Transcribing or exporting an audio file, transcribing a recording or a meeting.** Speech records one utterance for
  dictation and keeps no audio. It has no file input, no transcript export and no file transcription route.
  [`plaud-plugin`](https://github.com/we-the-rebel-alliance/plaud-plugin) holds a recorder's recordings,
  [`granola-plugin`](https://github.com/we-the-rebel-alliance/granola-plugin) holds meeting notes, and the utilities
  plugin's speech tools transcribe or generate WAV files rather than dictate live or read replies aloud.
- **A vendor's speech service.**
  [`elevenlabs-plugin`](https://github.com/we-the-rebel-alliance/elevenlabs-plugin) holds a hosted speech provider.

Speech reaches no vendor API and no MCP server: every speech call is local. There is no provider account to sign in to,
no sign-in screen and no cloud transcription or synthesis.

A hosted speech service's own `speech mcp` face is a different thing: voices, voiceprints, file transcription,
dialogue, live translation and calls, behind a service and an account. This plugin registers none of it, signs in to
nothing and stays local dictation and read-aloud. A person who wants those tools installs a plugin for that service, not
this one.

## Publishes

An annotated tag `v<version>` on a green commit of `master` starts `release.yml`. `v0.0.0-beta.3` is a beta release for
OpenCode 2.6.7. A release carries three files:

| Artefact | What it is | Schema or version |
|---|---|---|
| `we-the-rebel-alliance-speech-plugin-<version>.tgz` | the package tarball, installed as `github:we-the-rebel-alliance/speech-plugin#v0.0.0-beta.3` | plugin-contract manifest v2; `capabilities.version` 2; the `./server` and `./tui` entries |
| `conformance.json` | the `plugin-kit check --json` report of the tag's gate | plugin-contract v2; the `command`, `ok` and `findings` shape |
| `SHA256SUMS` | the SHA-256 of the tarball and of the report | the `sha256sum` text format |

Each line of `SHA256SUMS` names its file by bare name, so `sha256sum -c SHA256SUMS` passes in the folder a person
downloads. The tarball carries the committed `dist/index.js` and `dist/tui.js`, the manifest, the skill, the presentation
sidecar, the icons, `NOTICE`, the README, the licence and `package.json`. It carries neither the Aurum engine nor a model
file: the installed plugin downloads each from its pin in `manifest/`.

## Consumes

- **`@we-the-rebel-alliance/plugin-contract` v0.0.0-beta.6**, at commit `c8fbd1b6d9af4bdb8459ef82f6979051c16aed23` in
  `package-lock.json` (tag `v0.0.0-beta.6`). It is a devDependency that the build bundles into
  the committed `dist/`, so an install has no runtime dependency.
- **OpenCode's plugin API 2.6.7**, supported on the exact host `2.6.7` with `tested` empty pending stock binary
  evidence, through `@opencode/plugin` 2.6.7 from npm, pinned by its SHA-512 integrity in `package-lock.json`.
- **Aurum 0.0.24**, the speech engine: tag `v0.0.24`, commit `1a3c28c00becd5bcf05a02cb920c8400f5cf8696`, and each
  platform's asset pinned by byte size and SHA-256 in `manifest/aurum.json`. An install, from `/speech-install` or the
  window, downloads it from this plugin's `v0.0.0-beta.2` release (which also carries `aurum-notices.txt`).
- **The speech models**, from Hugging Face: the Whisper tiny model `tiny-q5_1` at revision
  `5359861c739e955e79d9a303bcbc70fb988958b1` and Kitten TTS nano 0.8 int8 at revision
  `84781d74e29ee25217551556398b42f80593a813`, each file pinned by byte size and SHA-256 in `manifest/models.json`.
  An install downloads them.

There is nothing else to consume: no vendor API, no MCP server and no account.

## Run by

Speech has no deployment of its own. It is not run by `deploy`, which neither runs it nor pins it. A person's own
OpenCode installs it from the release tag:

```sh
opencode plugin add github:we-the-rebel-alliance/speech-plugin#v0.0.0-beta.3
opencode reload
```

The tag carries the committed `dist/`, so an install builds nothing. The host runs the plugin in process, with the
contract's doors: the `status`, `doctor`, `plan_speak` and `speak` methods as agent tools and as RPC methods, plus the
terminal UI's dictation, window and auto-speak. `plan_speak` and `speak` are the preview and the commit of the one
`speech.speak` action. The engine and the models are downloaded once, into the host's cache, and stay there.
