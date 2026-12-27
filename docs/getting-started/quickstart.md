# Quickstart

After [installation](installation.md) and the one `/speech-install`, speech is ready. This page is the first dictation and
the first reply read aloud.

## Dictate into a session

Press `ctrl+shift+space` on macOS or `ctrl+space` on Linux, or run `/speech-dictate`. The status indicator shows that the
microphone is open. Speak, then pause: the plugin ends the turn and sends the transcript to the active session.

- A second press ends the turn early; `escape` cancels it and sends nothing.
- Silence never reaches the model. A recording with no speech ends the turn with nothing sent.
- With `submit: "review"`, the transcript opens in a prefilled window first, so you can correct it before it is sent.
- The microphone grant belongs to the terminal or the host app; the plugin reports it and never bypasses it.

## Read a reply aloud

`/speech-speak` reads the last reply on this machine. With `autoSpeak: true`, every completed reply is read aloud.

An agent or an app calls the same path through the `speech.speak` action: `plan_speak` previews the exact text and
voice, then `speak` commits the plan it answered.

```js
const plan = await tools.speech.plan_speak({ text: "Build finished." })
await tools.speech.speak({ planId: plan.planId })
```

`plan_speak` takes one to 5,000 characters and speaks nothing. Before it answers it checks the engine and the
text-to-speech models, and refuses with `UNAVAILABLE` and the `/speech-install` next step when they are missing, so the
preview never promises a speak that cannot run. `speak` synthesizes the planned text to a temporary file in the plugin
cache, plays it and deletes the file on every path. It sends nothing to a model. The sound file is deleted, while the
preview (including the spoken text and voice) is stored locally in `execution.sqlite` (see
[Security](../security.md#what-is-stored)).

## Ask for the status

`/speech-status` prints the doctor report as a message, and `/speech` opens the window. Both name the engine, the
models, the microphone and the one next step.

## Next

- [Dictation](../guides/dictation.md): the key, the submit modes and the transcript history.
- [Speaking aloud](../guides/speaking.md): access levels, the voice and auto-speak.
- [Configuration](../configuration.md): every option and an example.
- [Automations](../automations.md): calling the `speech.speak` action from a session's rules.
