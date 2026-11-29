# Speaking aloud

Voice reads text on this machine. The `speak` method is the one agent-facing path, and the terminal UI has
`/voice-speak` and `autoSpeak` over the same one.

## The `speak` method

`speak` takes `{ text }`, one to 5,000 characters, and is class `write`. It synthesizes the text to a temporary file in
the plugin cache, plays it on the machine's speaker, and deletes the file on every path. It sends nothing to a model
and keeps nothing.

```js
await tools.voice.speak({ text: "The build passed." })
```

Over RPC the call needs one of the contract's two confirmations, an answered permission ask in a session or a
host-signed action grant. An allow rule alone is refused with `PERMISSION_DENIED`.

## In the terminal UI

- `/voice-speak` reads the last reply.
- `autoSpeak: true` reads every completed reply.
- The voice is `voice`, default `Luna`, and the spoken language is `language`, default `auto`.

## Access levels

`options.access` is the person's ceiling. A later rule of their own still wins.

| Level | `status`, `doctor` | `speak` |
| --- | --- | --- |
| `all` (default) | runs | runs |
| `ask-changes` | runs | asks first |
| `read-only` | runs | is off |

Speaking is local playback, so on a shared machine or during a screen share, set `access: "ask-changes"` or
`"read-only"`. Agents whose own rules would let a generated rule run without asking are named in
`status.unguardedAgents`, and are never patched behind the person's back.

## Next

- [Dictation](dictation.md): the microphone path.
- [Configuration](../configuration.md): `access`, `autoSpeak`, `voice` and `language`.
- [Capabilities](../capabilities.md): the methods and their classes.
