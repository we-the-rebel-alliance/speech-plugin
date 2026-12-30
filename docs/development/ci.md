# CI

Every check runs on the organisation's own runners, the `boxd-public` scale set, because this repository is public. No
job uses a GitHub-hosted runner, and every action is pinned by commit.

## The reusable workflows

The plugins' CI and release live once, in
[we-the-rebel-alliance/.github](https://github.com/we-the-rebel-alliance/.github): CI workflows (`reusable-plugin-ci.yml`
and `reusable-repository-check.yml`) pin `@master`, and the release workflow (`reusable-plugin-release.yml`) pins the
reviewed commit `676c58ee37ae4d3661ffca68150f37bfe84adabc`. They are documented in that repository's
[reusable workflows reference](https://github.com/we-the-rebel-alliance/.github/blob/master/docs/reference/reusable-workflows.md).

A called workflow reports its checks as `<caller> / <callee>`. The organisation's ruleset requires a check named exactly
`ci`, so the job that calls the plugin CI is `plugin` (`plugin / check`, `plugin / docs`, and so on), and a top-level
job named `ci` needs it.

## The required check

`ci` is the one required check, and it fails closed. It needs `plugin`, the reusable plugin CI; `repo-check`, the
organisation repository standards check; `bun`, this repository's own job for the suites that need Bun; `docs`, the site
build and its face proof; and `brand`, the brand guard. `ci` runs with `if: always()` and fails unless every result is
`success`. A failed or skipped job therefore fails `ci`, instead of skipping it green.

| Job | Runs |
| --- | --- |
| `plugin` | the organisation's reusable plugin CI (`@master`): its `check` gate, `docs`, `actionlint`, an `install` smoke test that installs the pushed commit in OpenCode 2.6.7, and its own aggregate |
| `repo-check` | the organisation's repository standards check (`@master`): README header, `AGENTS.md`, CODEOWNERS, MkDocs fonts, workflow pins and house style |
| `bun` | the three suites that need Bun: `npm run test:host`, `npm run conformance` and `npm run test:pack`, on the runner's own Bun |
| `docs` | `mkdocs build --strict`, then the proof that the built site carries its OpenMono and Inter faces and asks no font host |
| `brand` | `node scripts/brand-guard.mjs --self-test`, then `node scripts/brand-guard.mjs` |
| `ci` | the aggregate required check; it fails unless every job it needs succeeded |

The reusable `check` gate runs `npm ci --ignore-scripts`, `npm run lint`, `npm run typecheck`, `npm run bundle` with
`git diff --exit-code dist/`, `npm test` on Node 24, `npx --no-install plugin-kit check` and
`npx --no-install plugin-kit docs --check`. The unit tests run on Node through `vitest`; only the host, conformance and
pack suites need Bun, so they are the job of this repository.

## Bun on the runner

Every `boxd-public` runner brings Bun already, first on `JOB_PATH` at `/opt/bun/bin/bun`, at 1.4.5 or newer. The `bun`
job uses that copy, because the setup action downloads the release through GitHub Actions' Node HTTP client, which
refuses the runner's proxy certificate and stops with `self-signed certificate in certificate chain`.

The job reads `bun --version` and compares it with the pin, 1.4.5. A runner with no `bun` on `PATH`, or with one older
than the pin, gets the pin from `https://bun.sh/install` instead, and `GITHUB_PATH` carries it to the later steps. The
last line prints the version in use, so the log names the Bun that ran the suites.

## The workflows

- `ci.yml` runs on every pull request, on a push to `master` and in the merge queue (`merge_group`). Its five jobs are
  above. It sets `NODE_EXTRA_CA_CERTS` to `/etc/ssl/certs/ca-certificates.crt` at the workflow level, so the Node
  setup, `npm ci` and the bundle check trust the `boxd-public` runner's egress proxy certificate.
- `docs.yml` runs on a push to `master` and on a manual run. Its `build` job builds the site strictly, proves the faces
  and uploads the artefact; its `deploy` job publishes to GitHub Pages only from a push to `master`, so a manual run
  from another branch builds and stops. It sets `NODE_EXTRA_CA_CERTS` to `/etc/ssl/certs/ca-certificates.crt` so
  `actions/configure-pages` and `actions/deploy-pages` trust the `boxd-public` runner's egress proxy certificate.
- `release.yml` runs on a tag `v*` and calls `reusable-plugin-release.yml`, which checks that the tag is on `master` and
  names `package.json`'s version, takes the conformance report from the committed `dist/`, writes `SHA256SUMS` by bare
  filename and creates a non-draft GitHub Release. It sets the same `NODE_EXTRA_CA_CERTS` for the same reason. See [Release](release.md).

## Pull requests

A pull request from a fork waits for approval before its jobs run. CI checks `master` and every pull request; it never
pushes to a branch.

## Next

- [Testing](testing.md): the same gate, run locally.
- [Release](release.md): the tag workflow.
