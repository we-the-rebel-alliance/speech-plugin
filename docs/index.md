# Speech plugin for OpenCode

Speech is local dictation and read-aloud for OpenCode. It reads text aloud on this machine and dictates into a session from the terminal
UI. The speech engine and the models run on the machine, so audio, temporary recordings and any opt-in transcript
history stay there, and a recording is never kept. Dictated text submitted into a session prompt can reach that
session's model provider.

It is for the person at the keyboard who would rather speak a prompt than type it, and who wants an agent's answer
read out without an account, an API key or a cloud speech provider. Speech is a plugin for
[plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) manifest v2 on the exact OpenCode `2.6.7`
host. It has no file input: it records one utterance for dictation and reads text aloud on this machine.

## Where to start

- [Installation](getting-started/installation.md): add the plugin, then download the pinned engine and models once.
- [Quickstart](getting-started/quickstart.md): the first dictation and the first reply read aloud.
- [Configuration](configuration.md): every option and its default.
- [Dictation](guides/dictation.md): the key, the review window and the transcript history.
- [Speaking aloud](guides/speaking.md): the `speech.speak` action, `/speech-speak` and auto-speak.
- [The engine and models](guides/engine.md): the pinned engine, the cache and the overrides.
- [Capabilities](capabilities.md): the four methods, their classes and the one action.
- [Accounts](accounts.md): why there is nothing to sign in to.
- [Automations](automations.md): calling the `speech.speak` action from a session's rules.
- [Security](security.md): what stays on the machine.
- [The contract](reference/contract.md): what it is for, what it publishes and what it consumes.
- [Errors](reference/errors.md): the codes a call can answer, and the next step for each.

## The two paths

```mermaid
flowchart LR
  A[Microphone] --> B["aurum record"]
  B --> C["sidecar: transcribe"]
  C --> D[Transcript]
  D --> E[OpenCode session]
  E --> F[speak]
  F --> G["sidecar: synthesize"]
  G --> H[Speaker]
```

Dictation records one utterance, transcribes it on the machine and sends the text to the active session. Speaking
takes text, synthesizes it on the machine and plays it.

## Status

`/speech-status` prints the doctor report and `/speech` opens a window over the same facts: the engine, the models, the
microphone and the one next step. The `doctor` method is the full report behind both.

## What stays local

Audio, local recordings and the model cache stay on the machine; dictated text submitted into a session prompt can
reach that session's model provider. The only network calls this plugin makes are an install: the pinned engine
and the model files, each verified by size and SHA-256 before it is used. [Security](security.md) states what is
stored, where, and what is redacted.
