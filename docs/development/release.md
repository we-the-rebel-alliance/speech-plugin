# Release

Releases are tags, not npm packages. A consumer pins the tag:

```sh
opencode plugin add github:we-the-rebel-alliance/speech-plugin#v0.0.4
```

## Cutting a release

The owner cuts releases after merge. A release is prepared in one pull request, `chore(release): prepare vX.Y.Z`, with:

- the version in `package.json` and `package-lock.json`;
- the `CHANGELOG.md` section;
- `npx plugin-kit docs` if the manifest changed.

The owner then runs `npx plugin-kit release X.Y.Z` on a clean `master`, which runs the local check and writes the
`0.0.x` tag, and pushes the tag. An agent never pushes a tag.

## What the workflow publishes

On a tag `v*`, `release.yml` calls the organisation's `reusable-plugin-release.yml`, which:

1. checks that the tag is on the default branch and names the package's version;
2. writes the conformance report from the committed `dist/`, without changing it;
3. packs the tarball and writes `SHA256SUMS`;
4. checks the files against `SHA256SUMS` in the folder that holds them, before the Release is created;
5. creates a non-draft GitHub Release with the tarball, `conformance.json` and `SHA256SUMS`.

Each line of `SHA256SUMS` names its file by bare name, so `sha256sum -c SHA256SUMS` passes in the folder a person
downloads.

The pinned engine is never re-hosted: the release carries the pin, and the installed plugin downloads the engine from
its upstream address.

## The version line

The package version moves only in the pull request that prepares a release, and the tag names it. While the plugin is
`0.x`, a minor release may break; only the latest release is supported, and the security policy says so.

## Next

- [CI](ci.md): the workflows.
- [Testing](testing.md): the gate the tag runs.
- [CHANGELOG.md](https://github.com/we-the-rebel-alliance/speech-plugin/blob/master/CHANGELOG.md): what each release ships.
