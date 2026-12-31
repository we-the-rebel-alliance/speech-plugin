# Testing

You need Node 24; the host, conformance and pack suites also need Bun 1.4.x.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` is the local gate, in the order CI runs it. The brand guard and the site build also run as their own
jobs in CI:

| Step | What it proves |
| --- | --- |
| `npm run bundle` | `dist/index.js` and `dist/tui.js` are built from the source |
| `npm run lint` | Biome's recommended rules pass |
| `npm run typecheck` | the sources and the tests typecheck under strict settings |
| `npm test` | the unit tests, on Node through `vitest` |
| `npm run test:host` | the built bundle in the real embedded OpenCode 2.6.7 host |
| `npm run conformance` | the conformance recording replays from the handler table |
| `node scripts/check-contract.mjs` | conformance T0 and T1 with a trusted synthetic provider fixture, the unsupported-host refusal, docs drift, forbidden text and no bundled kit |
| `npm run test:pack` | the packed tarball installs and both entries load |
| `node scripts/brand-guard.mjs` | no runtime file names another restricted product |
| `mkdocs build --strict` | the site builds, carries its OpenMono and Inter faces and asks no font host |

The committed bundle is part of the gate: CI fails when `dist/` differs from what `npm run bundle` writes.

## The suites

| Suite | Proves |
| --- | --- |
| `test/unit` | the handlers, the provider mapping, the options, the docs, redaction, the repository style and the actual register/act path with a synthetic test-only grant dependency |
| `test/conformance` | writes `fixtures/conformance.json` from the handler table |
| `test/host` | the built bundle in the real embedded 2.6.7 host, in an isolated `HOME` |
| `test/pack` | the package tarball contents, a clean npm install with both entries loading, the installed package speaking through the real 2.6.7 SDK with a counted synthetic audio sink over confirmation, lost acknowledgement, restart, uncertain outcome and cancellation, and the built terminal UI |
| `test/pack:host` | the packed checkout installs with OpenCode's own plugin manager and starts on the real host CLI |

The host tests never point at the machine's real OpenCode state, a real microphone, a real speaker or a provider.

## The engine in tests

Development and tests use `test/fixtures/fake-aurum.mjs` through `SPEECH_AURUM_PATH`. It answers the sidecar protocol,
the recorder, the player and the doctor, so no test needs a real engine or a real recording.

The maintainer's native check downloads the pinned engine:

```sh
node scripts/build-native.mjs --ensure
```

It verifies the size and SHA-256 from `manifest/aurum.json` and writes under `.cache/`, which is git-ignored and never
committed.

## The lock

Two `plugin-kit check` processes on one machine fight over the embedded host, so run the full gate under the machine's
lock when another check may be running:

```sh
flock -w 7200 /tmp/opencode/kit-check.lock -c 'npm run check'
```

Unit tests need no lock.

## The site

```sh
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

## Next

- [CI](ci.md): the jobs that run this gate.
- [Release](release.md): how a release is cut.
- [CONTRIBUTING.md](https://github.com/we-the-rebel-alliance/speech-plugin/blob/master/CONTRIBUTING.md): the pull request rules.
