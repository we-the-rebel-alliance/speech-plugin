# Installation

## What you need

- OpenCode `>=2.4.1 <2.5.0`, tested on 2.4.1.
- macOS on Apple silicon, or Linux on x64 or arm64.
- On Linux, glibc 2.39 or newer (Ubuntu 24.04, Debian 13) and the ALSA runtime: `libasound2`, or `libasound2t64` on
  Ubuntu 24.04.
- No `ffmpeg`, no `afplay` and no Rust toolchain. Node 24 is needed only for the development checks.

The engine is optional to start with. `status` and `doctor` answer without it, and nothing is downloaded until a person
runs `/speech-install` or the window's install.

## Add the plugin

```sh
opencode plugin add github:we-the-rebel-alliance/speech-plugin#v0.0.4
opencode reload
```

The tag is the release you install, and `v0.0.4` is the latest release. The built entries are committed, so the
install needs no build step.

## Download the engine and models

Run `/speech-status` or open `/speech`. The next step is the install: `/speech-install` asks once, naming the files, the
size and the hosts, then downloads the pinned Aurum engine and the missing models. Each file is checked against an
exact size and SHA-256 before it is used. Nothing is fetched when a person has not asked.

The engine and the models go under the platform cache folder, `speech-plugin`. [Configuration](../configuration.md)
names the folder on each platform, and how to point the plugin at a pre-seeded model folder instead.

## Check it

`/speech-status` prints the status model: the engine, the model cache, the microphone and the one next step. `/speech`
opens the window over the same facts, and `doctor` is the full report behind both. The window's keys are `r` to
refresh, `i` to install, `d` for the doctor, `s` for the submit mode, `a` for auto-speak and `c` to clear the
transcript history.

## Next

- [Quickstart](quickstart.md): the first dictation and the first reply read aloud.
- [Configuration](../configuration.md): every option.
- [The engine and models](../guides/engine.md): the pin, the cache and the overrides.
- [Errors](../reference/errors.md): what a failure says and its next step.
