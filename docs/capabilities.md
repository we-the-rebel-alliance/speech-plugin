# Capabilities

Speech is a tools-only plugin: four methods, one local action, no sources and no bus events.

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

## The methods

- **`status`** is the contract's closed shape and nothing else: the name, the version, the host range,
  the state, the empty account list, the agents whose rules miss the generated ones, and one next step. Speech signs in
  to nothing, so `accounts` is always `[]` and `needs_sign_in` never applies. While something still needs doing (the
  engine, the models, a microphone grant), the next step is the one problem and the state is `error`; when nothing is
  left, the state is `ready` and the next step is `null`.
- **`doctor`** is the rich report behind the window and `/speech-status`: the engine's path, version, source and
  verification, the model cache and each model's state, the microphone permission and the input/output device names, the
  dictation key and submit mode, the access level, the tool counts, the unguarded agents and the one next step. It is a
  read: local paths and device names are the person's own machine. It never prints a token.
- **`plan_speak`** is the preview of the one action: `{ text }`, one to 5,000 characters. It speaks
  nothing. It answers the exact text and voice the commit will use, so a person confirms what will be said. It checks
  the engine and the text-to-speech models first, and refuses with `UNAVAILABLE` and the one next step when they are
  missing, so it never previews a speak that cannot run and nothing downloads by itself.
- **`speak`** is the commit: it takes only the `planId` that `plan_speak` answered. It reads the planned text aloud on
  this machine, synthesizes to a temporary file in the plugin cache, plays it, and deletes the file on every path. It
  sends nothing to a model. The sound file is deleted, while the preview (including the spoken text and voice) is stored
  locally in `execution.sqlite` (see [Security](security.md#what-is-stored)). Both answers carry the action's `output`
  (the text and the voice), marked `trust: "untrusted"`; the commit adds that it played and how many seconds it ran.

## The one action

`speech.speak` is the only write, and it is declared in `capabilities.actions` with `effects: ["local"]` and
`reversible: false`: it changes nothing beyond this machine, plays local audio and reaches no one. Its preview is
`plan_speak`, a read that speaks nothing, and its commit is `speak`, a different method that takes only the plan. A
person or an app can therefore preview the exact text and voice, and commit that same plan, without trusting a value
the preview did not show. A completed plan replays its first result without playing again; a cancelled or failed
playback is refused and never reported as played.

The action takes text only. It has no file input, no file transcription route and no file export; an unknown field such
as `file`, `path` or `output` is refused before any effect.

The access level still governs the commit, through the contract's generated rules. Permissions are allowed by default
under `access: all`; `ask-changes` asks before the commit, `read-only` turns it off, and an explicit user OpenCode
`ask` or `deny` rule always applies. A supplied action grant is verified when grant wiring is configured; in
production, grant commits refuse with `GRANT_INVALID`, while the no-grant path follows the access level and user
rules. The synthetic register/act tests use a test-only typed fifth dependency for the kit seam.

## Not methods

Dictation (`/speech-dictate`, the keybind), `/speech-speak` and the `/speech` window are terminal UI actions;
`/speech-status` and `/speech-install` are server commands. They are the person's own actions, documented in the README
and the skill, and are deliberately outside `capabilities`: `methods` classifies what an agent or app can call.

## Accounts and sources

None. The plugin declares no account mechanism and no sources: `sources: []` and `events: {}`.

Hosted speech services such as ElevenLabs (including their `speech mcp` tools with voices, voiceprints, file
transcription, dialogue, live translation and calls) are separate products behind an account. Plaud holds recordings,
transcripts and meeting notes, and Utilities speech transcribes or generates WAV files. This plugin registers none of
their tools and reaches no service: it is local dictation and read-aloud, and it stays so.
