---
name: speech
description: Local dictation and read-aloud with the pinned Aurum engine, its engine and model status and the terminal shortcuts. Not for transcribing an audio file (a collector plugin) or meetings.
---
# Speech

Local dictation and read-aloud, powered by Aurum. Audio stays on this machine; a recording is never kept. The plugin
signs in to nothing.

## Check before you offer

Call `tools.speech.status` before telling the user dictation or read-aloud is available. It is the contract's status
shape: the state, the empty account list and one next step. When you need the engine, the models, the microphone
permission or the dictation key, call `tools.speech.doctor`; it is a read and never downloads anything.

Do not claim any of them from memory or from an earlier call in the session: the engine can be missing, a model can be
absent, and the microphone can be denied.

- If the next step is `/speech-install`, say that the speech files are missing and offer the command. Do not run a
  download yourself.
- If the microphone is denied, name System Settings → Privacy & Security → Microphone. Never suggest a workaround.
- If the engine is missing, report the next step. An empty cache is optional and nothing downloads by itself, so offer
  `/speech-install` only if the user wants dictation or read-aloud.

## Speak

Reading aloud is the one `speech.speak` action, in two steps. `tools.speech.plan_speak({ text })` previews it and writes
nothing: it answers the exact text and voice that will be spoken, and a `planId`. It checks the engine and the
text-to-speech models first, and refuses with `UNAVAILABLE` and the `/speech-install` next step when they are missing,
so an answer never promises a speak that cannot run and nothing downloads by itself. `tools.speech.speak({ planId })`
then reads that plan aloud on the user's machine. Pass the text the user asked for, up to 5,000 characters, and commit
the planId the preview answered; never make one up.

A refusal means nothing was spoken: `UNAVAILABLE` names the engine, model or playback problem and its next step,
`INPUT_INVALID` means the text was empty or over the limit, `PLAN_INVALID` means there is no such plan, and `PLAN_USED`
means a commit for that plan is already in flight or failed after starting (a completed commit replays the first result
without re-running). Say that, plan the text again, and offer the text instead.

Do not call the action to "test" the voice, to read your own reasoning, or on every reply. Use it when the user asks for
it, or when `autoSpeak` is on, which the plugin handles itself.

## Dictation is the user's act

Dictation happens in the terminal UI: a key, `/speech-dictate`, or the palette's **Speech: Dictate**. You cannot start a
microphone turn, and you must not pretend one happened. If the user asks how to dictate, tell them the key from
`tools.speech.doctor` and that a pause sends the transcript, or opens a review window when `submit` is `review`.

## Access levels

`all` (the default) runs every method; `ask-changes` asks before the `speak` commit and runs the reads, `plan_speak`
included; `read-only` turns `speak` off. A later rule of the user's wins. A `PERMISSION_DENIED` is final: the person
declined the change, or cannot be asked in this run, so tell them it was not done. Do not ask again, do not try another
tool for the same change, and do not look for a way around it.

## Not this plugin

- Transcribing an audio file: another plugin's collector.
- Meetings, calls or cloud realtime speech: not supported here.
- The speech service's `speech mcp` tools (voices, voiceprints, file transcription, dialogue, live translation, calls):
  those belong to that service and an account, and this plugin registers none of them.
- Reading a file aloud is the `speech.speak` action with the text, after the file is read with the file tools: plan it,
  then commit the planId.

## Privacy

Never quote a transcript into a summary, a commit or a message unless the user asks. Audio and transcripts are local,
and the plugin keeps neither by default. A recording is a temp file deleted after the turn; do not look for it.
