# Quickstart

After [installation](installation.md) and the one `/voice-install`, voice is ready. This page is the first dictation and
the first reply read aloud.

## Dictate into a session

Press `ctrl+shift+space` on macOS or `ctrl+space` on Linux, or run `/voice-dictate`. The status indicator shows that the
microphone is open. Speak, then pause: the plugin ends the turn and sends the transcript to the active session.

- A second press ends the turn early; `escape` cancels it and sends nothing.
- Silence never reaches the model. A recording with no speech ends the turn with nothing sent.
- With `submit: "review"`, the transcript opens in a prefilled dialog first, so you can correct it before it is sent.
- The microphone grant belongs to the terminal or the host app; the plugin reports it and never bypasses it.

## Read a reply aloud

`/voice-speak` reads the last reply on this machine. With `autoSpeak: true`, every completed reply is read aloud.

An agent or an app calls the same path through the `speak` method:

```js
await tools.voice.speak({ text: "Build finished." })
```

`speak` takes one to 5,000 characters, synthesizes them to a temporary file in the plugin cache, plays it and deletes
the file on every path. It sends nothing to a model and keeps nothing.

## Ask for the status

`/voice-status` prints the status model as a message, and `/voice` opens the dialog. Both name the engine, the models,
the microphone and the one next step.

## Next

- [Dictation](../guides/dictation.md): the key, the submit modes and the transcript history.
- [Speaking aloud](../guides/speaking.md): access levels, the voice and auto-speak.
- [Configuration](../configuration.md): every option and an example.
- [Automations](../automations.md): calling `speak` from a session's rules.
