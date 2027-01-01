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

## The synthetic fixture

`test/conformance/synthetic-fixture.ts` builds the trusted programmatic Speech fixture through
`createFixture(factory = syntheticProviderFixture)`. It freezes an independent complete pre-factory reference and the
complete spec including callbacks and opt-in controls before any factory runs, returns the exact object a matching
public factory returns, and validates exact recursive frozen data descriptors, dense arrays, no accessors or hidden
fields, unchanged fields, callbacks and controls, and frozen empty `options`/`mcpStatus` defaults when omitted. A
genuinely separate public factory works with one argument and its own module owns trust; this module does not apply
its pin-local WeakMap to a foreign result. This repository does not run `runConformance`, `t1`, `plugin-kit check` or
the pinned contract worker. Speech declares no accounts and no provider methods, so `accounts` is empty, `state` is
empty and `expectedEffects` is empty: local playback is not a provider mutation and no generic provider effect is
fabricated. The fixture supplies exact positive inputs for `status`, `doctor` and `plan_speak`, a deterministic
`speech.speak` answer to a permission ask for its exact declared default-account resources, and a fail-closed synthetic
network adapter that refuses any request without changing state or recording an effect. Newer-kit `options` and
`mcpStatus` controls are passed through only when the caller supplies them; authority and execution options are
refused.

`test/conformance/synthetic-fixture.test.ts` proves the frozen reference and spec, an actually separate public module
graph with isolated introspection of its hidden callbacks, one-argument external factory support, exact returned
identity, opt-in controls, default empty options/status acceptance, recursive descriptor and dense-array rejection,
malformed input refusal, ask decisions for exact resources, rejected network attempts, wrong-answer controls, and that
the synthetic engine logs every process attempt at entry including doctor, version, malformed command and unknown
sidecar messages. It also permits an unchanged genuine wrapper and uses clean and disposable instrumented module
graphs to prove hidden callback, MCP tool and ownership substitutions each fail independently at the combined
boundary with the original spec intact. `test/host/synthetic-fixture.test.ts` drives a byte-checked package copy
through the real embedded OpenCode 2.6.7 host with model-free queue activation and the non-audible synthetic engine,
exercising the actual injected permission callback and proving no engine attempt or local state change before replying.
It proves complete independent status, doctor, plan, malformed and declined responses with per-case state, exact
per-RPC engine traces with concurrent probes allowed only within the status read, exact ordered engine entry attempts
with full text and voice, complete cache and model state left unchanged on refusals and replay, and process teardown.
`test/pack/speak-proof.test.ts` also checks the packed entry bytes and drives the same fixture plan input through the
installed archive with the counted synthetic audio sink.

Local transport limitations remain. Pinned plugin-contract v0.8.3 has no local-playback effect transport and ignores
the optional newer-kit fixture controls, so the generic conformance checks `T1.effect-plan`, `T1.effect-approved`,
`T1.effect-replay`, `T1.replay-safe`, `T1.rpc-confirmation` and `T1.synthetic-fixture` cannot prove local Speech
playback there and still require shared host support; the direct local proofs above do not claim those generic checks.
Speech has no accounts, aliases, sources or cursors, so account routing, sibling isolation and cursor checks do not
apply. No real speech, microphone, speaker, model, provider or release qualification is used or claimed.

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
