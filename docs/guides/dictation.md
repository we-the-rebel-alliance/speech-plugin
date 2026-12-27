# Dictation

Dictation is a terminal-UI action, not a tool. It records one utterance, transcribes it on the machine and puts the
text in the session you are in.

## The key

Press `ctrl+shift+space` on macOS or `ctrl+space` on Linux, or run `/speech-dictate`. The default differs because macOS
uses `ctrl+space` for input-source switching; set `keybind` to any key OpenCode's keymap accepts. A key that another
plugin already owns is reported once, in a toast and in the window; the other command keeps it.

## One turn

- A second press of the key ends the turn early. `escape` cancels it: the recording is deleted and nothing is sent.
- An adaptive endpointer watches Aurum's 100 ms level-event cadence (`--level-events`), preserving wall-clock noise-floor
  smoothing and frame-duration timing so a natural pause ends the turn cleanly once speech stops.
- The recording stops at `maxRecordSeconds`, which defaults to 120 seconds.
- Silence never reaches the model. The plugin measures the recording's peak and voiced milliseconds, and a recording
  with no speech ends the turn with nothing sent.
- The status indicator is a toast by default, or a row above the prompt with `statusIndicator: "footer"`.

## Where the transcript goes

`submit` decides:

| Value | What happens |
| --- | --- |
| `send` (default) | the transcript is sent to the active session at once |
| `review` | a prefilled window opens, and you edit it before it is sent |

There is no composer API in OpenCode's terminal UI, so `send` calls the session prompt and `review` opens the
prefilled prompt window.

## The transcript history

A transcript is not kept by default. With `keepTranscripts: true`, the last 20 transcripts are stored as text in
OpenCode's plugin storage for this plugin, and `c` in the `/speech` window clears them. Audio is never kept: the
recording is a temporary WAV in a private folder, mode `0600`, deleted after the turn on success, failure and cancel.

## Next

- [Speaking aloud](speaking.md): reading a reply.
- [Configuration](../configuration.md): `keybind`, `submit`, `maxRecordSeconds`, `statusIndicator` and the history.
- [Security](../security.md): what is stored and where.
