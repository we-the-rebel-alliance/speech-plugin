/** Redirect statuses a pinned download follows, with the same three-hop bound for engines and models. */
export const REDIRECT_LIMIT = 3
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const GITHUB_RELEASE_ASSET_PATH = /^\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/[^/]+$/
const GITHUB_RELEASE_CDN_HOSTS = new Set(["objects.githubusercontent.com", "release-assets.githubusercontent.com"])

export const isRedirectStatus = (status: number): boolean => REDIRECT_STATUSES.has(status)

const isGitHubReleaseAsset = (pinned: URL): boolean =>
  pinned.protocol === "https:" &&
  pinned.hostname === "github.com" &&
  pinned.username === "" &&
  pinned.password === "" &&
  pinned.port === "" &&
  GITHUB_RELEASE_ASSET_PATH.test(pinned.pathname)

/**
 * True when `url` is a permitted download target for `pinned`: HTTPS only, no credentials or non-default port, and an
 * exact host match. A pinned GitHub Release asset URL may follow its bytes only to the exact canonical GitHub release
 * CDN hosts; a model pinned at huggingface.co may also follow its own CDN under hf.co.
 */
export function permittedDownloadUrl(pinned: URL, url: URL, options: { readonly hfCdn?: boolean } = {}): boolean {
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false
  if (pinned.protocol !== "https:" || pinned.username !== "" || pinned.password !== "") return false
  if (pinned.port !== "" || url.port !== "") return false
  if (url.hostname === pinned.hostname) return true
  if (isGitHubReleaseAsset(pinned) && GITHUB_RELEASE_CDN_HOSTS.has(url.hostname)) return true
  return (
    options.hfCdn === true &&
    pinned.hostname === "huggingface.co" &&
    (url.hostname === "hf.co" || url.hostname.endsWith(".hf.co"))
  )
}
