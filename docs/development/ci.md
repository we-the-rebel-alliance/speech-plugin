# CI

Every check runs on the organisation's own runners, the `boxd-public` scale set, because this repository is public. No
job uses a GitHub-hosted runner, and every action is pinned by commit.

## The required check

`ci` is the one required check, and it fails closed. The `docs` job builds the site and the `check` job runs the code
gate; `ci` needs both, runs with `if: always()`, and fails unless each one succeeded. A failed or skipped job therefore
fails `ci`, instead of skipping it green.

| Job | Runs |
| --- | --- |
| `docs` | `mkdocs build --strict` with the pinned requirements in `docs/requirements.txt` |
| `check` | the whole gate: the committed dist check, then `npm run check` |
| `ci` | the aggregate required check; it fails unless both `docs` and `check` succeeded |

## The workflows

- `ci.yml` runs on every pull request and on a push to `master`. Its three jobs are above.
- `docs.yml` runs on a push to `master` and on a manual run. It builds the site strictly and publishes it to GitHub
  Pages. The deploy job carries the condition, so a manual run from another branch builds and stops.
- `release.yml` runs on a tag `v*`. It checks that the tag names `package.json`'s version, runs the gate, and publishes
  the GitHub Release. See [Release](release.md).

## Pull requests

A pull request from a fork waits for approval before its jobs run. CI checks `master` and every pull request; it never
pushes to a branch.

## Next

- [Testing](testing.md): the same gate, run locally.
- [Release](release.md): the tag workflow.
