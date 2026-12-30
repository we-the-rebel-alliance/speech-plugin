# Speaking aloud

Speech reads text on this machine. The `speech.speak` action is the one agent-facing path, and the terminal UI has
`/speech-speak` and `autoSpeak` over the same one.

## The `speech.speak` action

The action has a preview and a commit. `plan_speak` takes `{ text }`, one to 5,000 characters, and is class `read`: it
speaks nothing, and answers the exact text and voice the commit will use. It checks the engine and
the text-to-speech models first: when they are missing it refuses with `UNAVAILABLE` and the `/speech-install` next step,
so a preview never promises a speak that cannot run and nothing downloads by itself. `speak` takes only the
`planId` that `plan_speak` answered: it synthesizes the planned text to a temporary file in the plugin cache, plays it on
the machine's speaker, and deletes the file on every path. It sends nothing to a model. The temporary sound file is
deleted, while the preview (including the spoken text and voice) is stored locally in `execution.sqlite` (see
[Security](../security.md#what-is-stored)).

Both answers carry the same `output` (the text and the voice), marked `trust: "untrusted"`; the commit adds that it
played and how many seconds it ran. An app that previews and commits through the contract's `act` sees one shape for
the action, so a person confirms exactly what is spoken.

```js
const plan = await tools.speech.plan_speak({ text: "The build passed." })
await tools.speech.speak({ planId: plan.planId })
```

Permissions are allowed by default under `access: all`, so the RPC commit runs under an allow rule without forcing a
prompt. An explicit user OpenCode `ask` or `deny` rule, `access: "ask-changes"` or `"read-only"`, a manifest
`effect: "deny"`, an operator policy, a signed action grant and a durable single-use plan remain enforced. In
production, a supplied grant is refused with `GRANT_INVALID`; the typed grant dependency is test-only.

## In the terminal UI

- `/speech-speak` reads the last reply.
- `autoSpeak: true` reads every completed reply.
- The voice is `voice`, default `Luna`, and the spoken language is `language`, default `auto`.

## Access levels

`options.access` is the person's ceiling. Permissions are allowed by default under `all`, and a later user rule of
their own still wins.

| Level | `status`, `doctor`, `plan_speak` | `speak` |
| --- | --- | --- |
| `all` (default) | runs | runs, allowed by default |
| `ask-changes` | runs | asks first |
| `read-only` | runs | is off |

Speaking is local playback, so on a shared machine or during a screen share, set `access: "ask-changes"` or
`"read-only"`. Agents whose own rules would let a generated rule run without asking are named in
`status.unguardedAgents`, and are never patched behind the person's back.

## Next

- [Dictation](dictation.md): the microphone path.
- [Configuration](../configuration.md): `access`, `autoSpeak`, `voice` and `language`.
- [Capabilities](../capabilities.md): the methods and their classes.
