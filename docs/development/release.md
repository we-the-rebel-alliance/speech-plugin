# Release

Releases are tags, not npm packages. `v0.0.0-beta.1` is a beta release for OpenCode 2.6.7.

```sh
opencode plugin add github:we-the-rebel-alliance/speech-plugin#v0.0.0-beta.1
```

## Cutting a release

An annotated tag `v<version>` on a green commit of `master` starts `release.yml`. Prepare a release with:

- the version in `package.json` and `package-lock.json`;
- the `CHANGELOG.md` section;
- generated docs and `dist/` rebuilt from the source.

An agent never creates a tag or a release.

## What the workflow publishes

On a `v*` tag, `release.yml` calls `reusable-plugin-release.yml`, which:

1. checks that the tag is on the default branch and names the package's version;
2. writes the conformance report from the committed `dist/`, without changing it;
3. packs the tarball and writes `SHA256SUMS`;
4. checks the files against `SHA256SUMS` in the folder that holds them, before the Release is created;
5. creates a non-draft GitHub Release with the tarball, `conformance.json` and `SHA256SUMS`.

Each line of
`SHA256SUMS` names its file by bare name, so `sha256sum -c SHA256SUMS` passes in the folder a person downloads.

The pinned engine is never re-hosted: the release carries the pin, and the installed plugin downloads the engine from
its upstream address.

## The version line

The package version moves only in the pull request that prepares a release, and the tag names it. While the plugin is
`0.x`, a minor release may break; only the latest release is supported, and the security policy says so.

## Next

- [CI](ci.md): the workflows.
- [Testing](testing.md): the gate the tag runs.
- [CHANGELOG.md](https://github.com/we-the-rebel-alliance/speech-plugin/blob/master/CHANGELOG.md): what each release ships.
