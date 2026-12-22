# Contract

Speech is local dictation and read-aloud for an OpenCode host. This page says what it is for, what it is not for, what each release
publishes, what it consumes and who runs it. The [README](https://github.com/we-the-rebel-alliance/speech-plugin#contract)
states the same five lines in short.

## For

A person who works in an OpenCode session and would rather speak than type. Speech dictates one utterance into the
active session and reads text aloud on the same machine. The Aurum engine and the speech models run there, so audio
and transcripts stay there, and a recording is never kept.

There is no account, API key or cloud speech provider. `status` and `doctor` report the engine, the model cache, the
microphone and the one next step, and they answer without an install.

## Not for

- **Transcribing a recording or a meeting.** Speech records one utterance for dictation and keeps no audio.
  [`plaud-plugin`](https://github.com/we-the-rebel-alliance/plaud-plugin) holds a recorder's recordings, and
  [`granola-plugin`](https://github.com/we-the-rebel-alliance/granola-plugin) holds meeting notes.
- **A vendor's speech service.**
  [`elevenlabs-plugin`](https://github.com/we-the-rebel-alliance/elevenlabs-plugin) holds a hosted speech provider.

Speech reaches no vendor API and no MCP server: every speech call is local. There is no provider account to sign in to
and no cloud transcription or synthesis.

The speech service's own `speech mcp` face is a different thing: voices, voiceprints, file transcription, dialogue,
live translation and calls, behind a service and an account. This plugin registers none of it, signs in to nothing and
stays local dictation and read-aloud. A person who wants those tools installs a plugin for that service, not this one.

## Publishes

The owner cuts a release by pushing the tag `vX.Y.Z` from a clean `master`, and the release workflow creates the
GitHub Release. It carries three files:

| Artefact | What it is | Schema or version |
|---|---|---|
| `we-the-rebel-alliance-speech-plugin-X.Y.Z.tgz` | the package tarball, installed as `github:we-the-rebel-alliance/speech-plugin#vX.Y.Z` | plugin-contract v0; manifest `capabilities.version` 1; the `./server` and `./tui` entries |
| `conformance.json` | the `plugin-kit check --json` report of the tag's gate | plugin-contract v0; the `command`, `ok` and `findings` shape |
| `SHA256SUMS` | the SHA-256 of the tarball and of the report | the `sha256sum` text format |

Each line of `SHA256SUMS` names its file by bare name, so `sha256sum -c SHA256SUMS` passes in the folder a person
downloads. The tarball carries the committed `dist/index.js` and `dist/tui.js`, the manifest, the skill, the icons,
`NOTICE`, the README and the licence. It carries neither the Aurum engine nor a model file: the installed plugin
downloads each from its pin in `manifest/`.

## Consumes

- **`plugin-contract` v0.0.0-beta**, the contract and the kit: tag `v0.0.0-beta`, resolved to commit
  `06404083bb6a9f201e05c95410afefcbee0ca570` in `package-lock.json`. It is a devDependency that the build bundles into
  the committed `dist/`, so an install has no runtime dependency. It wires host-asserted principal attribution,
  `resourceToken(audience)`, replay-safe commits, and OpenCode `2.6.4` host compatibility.
- **OpenCode's plugin API 2.5.1**, tested within `>=2.5.1 <2.7.0`, through `@opencode/plugin` 2.6.4 from npm, pinned
  by its SHA-512 integrity in `package-lock.json`.
- **Aurum 0.0.24**, the speech engine: tag `v0.0.24`, commit `1a3c28c00becd5bcf05a02cb920c8400f5cf8696`, and each
  platform's asset pinned by byte size and SHA-256 in `manifest/aurum.json`. An install, from `/speech-install` or the
  window, downloads it, and this repository never re-hosts it.
- **The speech models**, from Hugging Face: the Whisper tiny model `tiny-q5_1` at revision
  `5359861c739e955e79d9a303bcbc70fb988958b1` and Kitten TTS nano 0.8 int8 at revision
  `84781d74e29ee25217551556398b42f80593a813`, each file pinned by byte size and SHA-256 in `manifest/models.json`.
  An install downloads them.

There is nothing else to consume: no vendor API, no MCP server and no account.

## Run by

Speech has no deployment of its own. It is not run by `deploy`, which neither runs it nor pins it. Today a person's own
OpenCode installs it from the released tag:

```sh
opencode plugin add github:we-the-rebel-alliance/speech-plugin#vX.Y.Z
opencode reload
```

The tag carries the committed `dist/`, so an install builds nothing. The host runs the plugin in process, with the
contract's doors: the `status`, `doctor`, `plan_speak` and `speak` methods as agent tools and as RPC methods, plus the
terminal UI's dictation, window and auto-speak. `plan_speak` and `speak` are the preview and the commit of the one
`speech.speak` action. The engine and the models are downloaded once, into the host's cache, and stay there.
