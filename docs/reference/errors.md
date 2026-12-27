# Errors

Every failure reads `CODE: What happened. Next step: What to do.` The code is stable, so a script can branch on it, and
the next step says what a person can do now.

The contract's full table of codes is generated into the [README](https://github.com/we-the-rebel-alliance/speech-plugin#errors),
one line for each. Speech's internal speech codes never cross that door: an engine, model or playback failure answers
`UNAVAILABLE`, and its message carries the reason and the one next step. `doctor` and `/speech-status` name the precise
condition.

## The codes this plugin raises

| Code | When |
| --- | --- |
| `UNAVAILABLE` | the engine or a text-to-speech model is missing (`plan_speak` and `speak` both refuse), playback was cancelled, or the engine or playback failed; the message carries the reason and the next step, and an uncertain playback is never reported as complete |
| `INPUT_INVALID` | the call does not match the method's schema, or `plan_speak` was given no text |
| `PLAN_INVALID` | `speak` was given no plan, or the plan names no text or voice, or expired |
| `PLAN_USED` | the plan is already in flight or failed after starting; plan the text again for a new one, and do not repeat an uncertain playback |
| `PERMISSION_DENIED` | the person declined the `speak` change, or it could not be asked about in this run; the next step is final, so tell the person it was not done and do not try another way |
| `HOST_UNTESTED` | OpenCode is outside the plugin's tested releases; the plugin is not refused (it starts and `status` reports it as untested, and only a missing required host function refuses) |
| `OPTIONS_INVALID` | an option is unknown or outside its set; no option value is echoed |
| `SCHEMA_VIOLATION` | a bundled skill file is malformed at setup |

## The conditions `doctor` names

`doctor` and `/speech-status` name the precise condition. This is the whole set, with the next step for each.

| What `doctor` says | What to do |
| --- | --- |
| The engine is not installed (`ENGINE_MISSING`, `not-installed`) | `/speech-install`; nothing downloads until a person asks. |
| A configured engine is missing (`aurumPath`, `SPEECH_AURUM_PATH`) | Point the option at an existing binary, or remove it. |
| The engine does not match its digest (`ENGINE_UNVERIFIED`) | `/speech-install` replaces it; a binary that does not verify never runs. |
| The engine is older than 0.0.24 (`ENGINE_INCOMPATIBLE`) | `/speech-install` installs the pinned version. |
| The engine cannot load a library (`libasound.so.2`) | Install the ALSA runtime (`libasound2`, or `libasound2t64` on Ubuntu 24.04). |
| Models are missing (`MODEL_MISSING`) | `/speech-install`. |
| The microphone is denied or restricted | Grant it in System Settings, Privacy and Security, Microphone. |
| No output device | Connect one, then try again. |
| The engine is not built for this platform | Use macOS on Apple silicon or Linux, or set `aurumPath`. |

## Next

- [Capabilities](../capabilities.md): the methods that can refuse.
- [Security](../security.md): the data that never appears in an error or in status.
- [The engine and models](../guides/engine.md): the pin and the verification.
