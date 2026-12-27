# The engine and models

Speech runs the pinned [Aurum](https://github.com/joe-broadhead/aurum) engine as a child process. The engine owns the
microphone and the speaker, and it does the speech-to-text and the text-to-speech on the machine.

## The pin

- The engine is pinned to Aurum `0.0.24` in `manifest/aurum.json`: one asset for each platform, with its size and
  SHA-256, the `source` release and `commit` it comes from, and the `v0.0.0-beta.2` release of this plugin that hosts
  the unchanged binary and `aurum-notices.txt`.
- The models are pinned in `manifest/models.json`: each file with its size, SHA-256 and revision, and the host it comes
  from.
- Nothing about the engine is repository-wide configuration. There is no mirror and no build: the installed plugin
  reads the same pin and downloads from the release URL it names.

The engine's `--version` is checked before the sidecar starts. A build older than `0.0.24` is refused with
`ENGINE_INCOMPATIBLE`.

## The cache

The engine and the models live under the platform cache folder, in `speech-plugin`:

- macOS: `~/Library/Caches/speech-plugin`
- Linux: `${XDG_CACHE_HOME:-~/.cache}/speech-plugin`

`<cache>/engine` holds the models in the layout Aurum expects (`models/` and `tts/`) and is passed to the engine commands
that read them (`converse --stdio`, `record` and `doctor`) as `--cache-dir`. The engine itself goes under
`<cache>/native/<tag>/aurum/<platform>/`. Deleting the folder removes the engine and the models, and the next install
downloads them again.

## Overrides

- `aurumPath`: a binary that a person or their organisation provides. It is used before the cache, is labelled
  unverified, and needs no engine pin.
- `SPEECH_AURUM_PATH`: the same override for development and tests. A project dependency named `aurum` on `PATH` is never
  used.
- `assetsDir`: a folder that already holds the model files. Nothing is downloaded, and a missing file is refused rather
  than fetched.

## What an install does

`/speech-install`, or the window's install with `i`, asks once and names the files, the total size and the hosts. Then it
downloads the engine from the plugin release named in `manifest/aurum.json` and each model from the host its pin names, following at most
three manual HTTPS redirects with credentials omitted and no credentials or non-default ports in any URL. Every redirect
must stay on the exact pinned host. A pinned GitHub Release asset URL may also follow only the exact canonical GitHub
release CDN hosts `objects.githubusercontent.com` and `release-assets.githubusercontent.com`, and a model pinned at
`huggingface.co` may follow one to its own CDN under `hf.co`. A redirect anywhere else is refused. Every file is checked
against its size and SHA-256 after any redirect, and a mismatch is discarded and reported; it never runs. Model
downloads serialise on a lock file. After an install, or when another process installs into the cache, the provider
re-resolves the engine so `speak`, `doctor` and TUI dictation work without reloading OpenCode.

The `plan_speak` preview reads the same facts: it refuses with `UNAVAILABLE` and this install step when the engine or a
text-to-speech model is missing, so an agent never previews a speak that only fails at the commit. Nothing installs by
itself.

## The conditions `doctor` names

`doctor` and `/speech-status` name the precise condition behind a problem. The table of conditions and what to do about
each is in [Errors](../reference/errors.md).

## Next

- [Installation](../getting-started/installation.md): the one install.
- [Configuration](../configuration.md): the cache and the overrides.
- [Architecture](../architecture.md): the sidecar, the recorder and the player.
