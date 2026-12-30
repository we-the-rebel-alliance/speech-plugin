# Security

Speech is local. No account, no API key, no provider URL, and no network call in `status`, `doctor`, `plan_speak`,
`speak` or dictation. The only network calls are an install: the pinned engine from its upstream Aurum release, and the
pinned models from the hosts `manifest/models.json` names.

## What leaves the machine

Nothing but an install request. `/speech-install` (or the window's install) asks once, naming the files, the size and the
hosts, and then downloads:

- the engine from the upstream Aurum release, following at most three redirects, verified by size and SHA-256 against
  `manifest/aurum.json`;
- each model from the host its pin names, following at most three redirects, verified by size and SHA-256
  against `manifest/models.json`, then hashed again in place before the engine reads it.

Downloads use manual redirects with credentials omitted, no referrer transfer and no ambient authentication. Every
redirect target must be HTTPS, carry no credentials, use no non-default port and match the pinned host exactly. A model
pinned at `huggingface.co` may also follow its own CDN under `hf.co`, because that host serves the model bytes from
there. A pinned GitHub Release asset URL (`https://github.com/<owner>/<repo>/releases/download/<tag>/<asset>`) may also
follow only the exact canonical GitHub release CDN hosts `objects.githubusercontent.com` and
`release-assets.githubusercontent.com`; other `githubusercontent.com` hosts and lookalikes are refused. A missing
location, wrong origin, downgrade, credential, non-default port or extra hop is refused. A digest mismatch after any
redirect discards the file and reports it; it is never run.

## What is stored

- The engine and the models in the plugin's cache folder, `speech-plugin` in the platform cache folder, on this machine.
- A recording in a private `0700` temp folder (`<cache>/tmp/<pid>-*`) inside the same cache root, mode `0600` when it
  closes, deleted after the turn on success, failure and cancel. On startup, the plugin also sweeps any orphaned
  `<cache>/tmp/<pid>-*` folders whose owning process has exited, so crashed hosts leave no raw microphone WAVs behind.
- The last 20 transcripts, as text only, when `keepTranscripts: true`; they live in OpenCode's plugin storage for this
  plugin and are cleared with `c` in `/speech`. Audio is never kept.
- Action previews and their results in `opencode/plugin-data/speech/execution.sqlite` inside the person's data folder
  (`$XDG_DATA_HOME`, otherwise `~/.local/share`), readable only by that account. It holds the whole preview, with the
  spoken text and voice and whatever the question shortens, and no sign-in token or key. A plan can be committed for 15
  minutes, including after a restart, and the commit follows the current access level and user rules; a preview's content is deleted when its commit
  ends, or at the next preview or start after its 15 minutes if nobody commits it; its ids and times and the answer of a
  successful commit stay for at least seven days, and a commit with an unknown outcome stays on record without the
  content, so nothing runs twice.

## Redaction

Every error, status line and doctor field that can carry external text is reduced to one line and screened: control and
bidi characters removed, URL credentials/query/fragment removed, bearer/basic values, `key=value` secrets, JWTs,
vendor-prefixed keys and long key-shaped runs replaced. Reasons are cut to 160 characters, next steps to 200 and device
names to 120. Device names and local paths are kept in `doctor` because they are the person's own machine; a token is
never printed.

`status` carries no local path and no device name: it is the contract's closed shape.

## Access and confirmation

`options.access` is the ceiling: `all`, `ask-changes` or `read-only`. Permissions are allowed by default under `all`;
the contract generates one rule per method after each agent's base allow, so a later rule of the person's wins.
`speak` runs under `all`, asks under `ask-changes` and is off under `read-only`; `status`, `doctor` and `plan_speak`
always run. An agent that lacks the generated rules is named in `status` and never patched.

`speech.speak` is the one declared action, with `effects: ["local"]` and `reversible: false`. It plays text aloud on
this machine and exports no file; the plugin has no file input, no transcript export and no file transcription route.
`plan_speak` is its preview and speaks nothing; `speak` is class `write` and commits the plan. Permissions are allowed
by default under `access: all`, so an allow rule runs the RPC commit without forcing a prompt; an explicit user
OpenCode `ask` or `deny` rule, `options.access: "ask-changes"` or `"read-only"`, a manifest `effect: "deny"`, an
operator policy, a signed action grant and a durable single-use plan remain enforced. A person's `/speech-install` is their own command: it
asks through the permission gate, naming the hosts and the size, before anything is fetched, and a declined ask writes
nothing. A cancelled playback is refused and releases its temporary WAV; it is never reported as played.

## Action grants and the provisional approval seam

The kit's grant verifier and single-use store are not wired in production yet. `registerForHost` accepts a fifth,
test-only typed `HostRegistrationDependencies` argument so the synthetic register/act tests can exercise the kit seam;
`src/index.ts` passes four arguments and supplies no authority. The test dependency carries a host-shaped audience,
public Ed25519 keys, durable `consume` store and optional scope and clock. The plugin generates no key, exposes no grant
option, reads no authority from context properties, user options, environment variables or credentials, and copies no
verification logic: the kit's `register` verifies the grant and the suite's store spends it once. Private key material
and malformed or mismatched test values are rejected.

In production, grant commits fail closed and answer `GRANT_INVALID`, while the permission ask path remains available.

## Reporting

Report a vulnerability through the process in the organisation's
[security policy](https://github.com/we-the-rebel-alliance/.github/blob/master/SECURITY.md). Never put a credential in
an issue, a fixture or a log.
