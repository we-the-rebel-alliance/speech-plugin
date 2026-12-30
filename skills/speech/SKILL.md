---
name: speech
description: Local dictation and read-aloud on this machine with the pinned Aurum engine. Use for speech status, engine and model checks, preview then confirmed playback and recovery. Not for audio file transcription or export, recordings or meetings (Plaud), hosted speech (ElevenLabs) or Utilities speech.
---
# Speech

Local dictation and read-aloud, powered by Aurum. Audio stays on this machine; a recording is never kept. The plugin has
no account, no provider sign-in, no API key and no cloud speech path.

## Check before you offer

Call `tools.speech.status` with no input before telling the user dictation or read-aloud is available. It is the
contract's status shape: the state, the empty account list and one next step. When you need the engine, the models, the
microphone permission, the output device or the dictation key, call `tools.speech.doctor` with no input; it is a read and
never downloads anything.

Do not claim any of them from memory or from an earlier call in the session: the engine can be missing, a model can be
absent, and the microphone can be denied.

- If the next step is `/speech-install`, say that the speech files are missing and offer the command. Do not run a
  download yourself.
- If the microphone is denied, name System Settings → Privacy & Security → Microphone. Never suggest a workaround.
- If no output device is available, tell the user to connect one. Never invent a playback success.
- If the engine is missing, report the next step. An empty cache is optional and nothing downloads by itself, so offer
  `/speech-install` only if the user wants dictation or read-aloud.

## Speak

Reading aloud is the one `speech.speak` action, in two steps. `tools.speech.plan_speak({ text })` previews it and writes
nothing: it answers the exact text and voice that will be spoken, and a `planId`. It checks the engine and TTS models
first, and refuses with `UNAVAILABLE` and the `/speech-install` next step when they are missing, so an answer never
promises a speak that cannot run. `tools.speech.speak({ planId })` then reads that plan aloud on the user's machine. Pass
the text the user asked for, up to 5,000 characters, and commit the planId the preview answered; never make one up.

The action takes text only. It has no file input, no transcript export and no audio file output: `file`, `path` and
`output` fields are refused. To read a text file aloud, read its text with the file tools, then plan that text with
`tools.speech.plan_speak`. It does not transcribe audio files; use Utilities speech for WAV file transcription.

A refusal never claims the text played. `UNAVAILABLE` names the engine, model, output device or playback problem and its
next step; `INPUT_INVALID` means the text was empty or over the limit; `PLAN_INVALID` means there is no such plan or the
voice changed; `PLAN_USED` means a commit for that plan is already in flight or failed after starting. A completed plan
replays its first result without speaking again, so never repeat a commit to "make sure". A cancellation or a playback
failure may leave the outcome uncertain or partial: say that it did not complete and do not retry automatically.

Do not call the action to "test" the voice, to read your own reasoning, or on every reply. Use it when the user asks for
it, or when `autoSpeak` is on, which the plugin handles itself.

## Dictation is the user's act

Dictation happens in the terminal UI: a key, `/speech-dictate`, or the palette's **Speech: Dictate**. You cannot start a
microphone turn, and you must not pretend one happened. If the user asks how to dictate, tell them the key from
`tools.speech.doctor` and that a pause sends the transcript, or opens a review window when `submit` is `review`.

## Access levels

Permissions are allowed by default under `all` (the default), so every method runs without forcing a prompt;
`ask-changes` asks before the `speak` commit and runs the reads, `plan_speak` included; `read-only` turns `speak` off.
An explicit user OpenCode `ask` or `deny` rule always applies, and a later rule of the user's wins. A
`PERMISSION_DENIED` is final: the person
declined the change, or cannot be asked in this run, so tell them it was not done. Do not ask again, do not try another
tool for the same change, and do not look for a way around it. `allowUntestedHost` is reserved and ignored; the plugin
targets OpenCode 2.6.7 and starts other releases with untested status.

## Not this plugin

- Transcribing an audio file or exporting a transcript or audio file: this plugin has no such tool or file input. For a
  WAV file, Utilities speech transcribes or generates an audio file; it does not dictate live or read replies aloud.
- Meetings, calls, or cloud realtime speech: not supported here. Plaud holds recordings, transcripts and meeting notes;
  ElevenLabs holds hosted speech, voices and agents.
- A hosted speech service's `speech mcp` tools (voices, voiceprints, file transcription, dialogue, live translation,
  calls): those belong to that service and an account, and this plugin registers none of them and signs in to nothing.

## Privacy

Never quote a transcript into a summary, a commit or a message unless the user asks. Audio, temporary recordings and
any opt-in transcript history stay on this machine; the plugin keeps neither audio nor transcripts by default. Dictated
text submitted into a session prompt can reach the model provider configured for that session, so tell the user before
dictating sensitive text. A recording is a temporary file deleted after the turn; do not look for it.
