// Stages the pinned Aurum binaries and notice file for the one plugin release
// that hosts them (named by asset URLs in manifest/aurum.json). Later releases
// keep naming that same release tag, so they attach nothing.
//
//   node scripts/stage-aurum.mjs --tag v0.0.0-beta.2 --print-attach
//   node scripts/stage-aurum.mjs --tag v0.0.0-beta.2 --out /path/to/extra
import { createHash, randomUUID } from "node:crypto"
import { copyFileSync, mkdirSync, openSync, closeSync, writeSync, readdirSync, renameSync, rmSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const NOTICES_NAME = "aurum-notices.txt"
const PLUGIN_ASSET_PREFIX = /^https:\/\/github\.com\/we-the-rebel-alliance\/speech-plugin\/releases\/download\/([^/]+)\/([^/]+)$/
const UPSTREAM_SOURCE = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/tag\/([^/]+)$/
const GITHUB_CDN_HOSTS = new Set(["objects.githubusercontent.com", "release-assets.githubusercontent.com"])
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const RETRY_STATUSES = new Set([408, 416, 425, 429, 500, 502, 503, 504])
const REDIRECT_LIMIT = 3
const HEX64 = /^[a-f0-9]{64}$/
const HEX40 = /^[a-f0-9]{40}$/

const isPlainName = (name) => typeof name === "string" && name !== "" && !name.includes("/") && !name.includes("\\") && name !== "." && name !== ".."

const isAllowedUrl = (pinned, target) => {
  if (target.protocol !== "https:" || target.username !== "" || target.password !== "" || target.port !== "") return false
  if (pinned.protocol !== "https:" || pinned.username !== "" || pinned.password !== "" || pinned.port !== "") return false
  if (target.hostname === pinned.hostname) return true
  return pinned.hostname === "github.com" && GITHUB_CDN_HOSTS.has(target.hostname)
}

/** Validates manifest/aurum.json and returns the plugin release tag and upstream download URLs. */
export function parsePin(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("manifest/aurum.json must be an object")
  if (typeof raw.tag !== "string" || raw.tag === "") throw new Error("manifest/aurum.json has a bad tag")
  if (typeof raw.commit !== "string" || !HEX40.test(raw.commit)) throw new Error("manifest/aurum.json has a bad commit")
  if (typeof raw.source !== "string") throw new Error("manifest/aurum.json has a bad source")
  const sourceMatch = UPSTREAM_SOURCE.exec(raw.source)
  if (sourceMatch === null) throw new Error(`manifest/aurum.json source must be a GitHub release tag URL: ${raw.source}`)
  const [, repo, sourceTag] = sourceMatch
  if (sourceTag !== raw.tag) throw new Error(`manifest/aurum.json source tag ${sourceTag} does not match tag ${raw.tag}`)
  if (typeof raw.assets !== "object" || raw.assets === null || Array.isArray(raw.assets)) throw new Error("manifest/aurum.json has no assets")
  const entries = Object.entries(raw.assets)
  if (entries.length === 0) throw new Error("manifest/aurum.json lists no assets")
  let releaseTag
  const assets = []
  for (const [key, entry] of entries) {
    if (typeof entry !== "object" || entry === null) throw new Error(`manifest/aurum.json has a bad entry for ${key}`)
    if (!isPlainName(entry.name)) throw new Error(`manifest/aurum.json has a bad file name for ${key}`)
    if (!Number.isInteger(entry.bytes) || entry.bytes <= 0) throw new Error(`manifest/aurum.json has a bad size for ${key}`)
    if (typeof entry.sha256 !== "string" || !HEX64.test(entry.sha256)) throw new Error(`manifest/aurum.json has a bad sha256 for ${key}`)
    if (typeof entry.url !== "string") throw new Error(`manifest/aurum.json has a bad URL for ${key}`)
    const assetMatch = PLUGIN_ASSET_PREFIX.exec(entry.url)
    if (assetMatch === null) throw new Error(`manifest/aurum.json URL for ${key} must point at a speech-plugin release asset: ${entry.url}`)
    const [, tag, file] = assetMatch
    if (file !== entry.name) throw new Error(`manifest/aurum.json URL for ${key} names ${file}, not ${entry.name}`)
    if (releaseTag === undefined) releaseTag = tag
    else if (releaseTag !== tag) throw new Error(`manifest/aurum.json mixes release tags ${releaseTag} and ${tag}`)
    assets.push({
      key,
      name: entry.name,
      bytes: entry.bytes,
      sha256: entry.sha256,
      sourceUrl: `https://github.com/${repo}/releases/download/${sourceTag}/${entry.name}`,
    })
  }
  const names = new Set(assets.map((asset) => asset.name))
  if (names.size !== assets.length) throw new Error("manifest/aurum.json contains duplicate asset names")
  if (names.has(NOTICES_NAME)) throw new Error(`manifest/aurum.json asset name collides with ${NOTICES_NAME}`)
  return { releaseTag, assets }
}

/** True only when the release tag being cut is the tag named by manifest/aurum.json. */
export function shouldAttach(pin, tag) {
  return pin.releaseTag === tag
}

async function fetchOnce(sourceUrl, dest, expected, fetchImpl) {
  const pinned = new URL(sourceUrl)
  if (!isAllowedUrl(pinned, pinned)) {
    return { retry: false, message: `${sourceUrl} is not a permitted HTTPS release URL` }
  }
  let url = pinned
  let response
  for (let hop = 0; ; hop += 1) {
    try {
      response = await fetchImpl(url, {
        redirect: "manual",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "user-agent": "speech-plugin-release" },
        signal: AbortSignal.timeout(15 * 60_000),
      })
    } catch (error) {
      return { retry: true, message: `downloading ${sourceUrl} failed: ${error instanceof Error ? error.message : String(error)}` }
    }
    if (!REDIRECT_STATUSES.has(response.status)) break
    await response.body?.cancel().catch(() => undefined)
    if (hop >= REDIRECT_LIMIT) return { retry: false, message: `${sourceUrl} redirected too many times` }
    const location = response.headers.get("location")
    if (location === null) return { retry: false, message: `${sourceUrl} redirected without a location` }
    let next
    try {
      next = new URL(location, url)
    } catch {
      return { retry: false, message: `${sourceUrl} redirected to an invalid URL` }
    }
    if (!isAllowedUrl(pinned, next)) return { retry: false, message: `${sourceUrl} redirected to a disallowed host: ${next.hostname}` }
    url = next
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel().catch(() => undefined)
    return { retry: RETRY_STATUSES.has(response.status), message: `downloading ${sourceUrl} returned HTTP ${response.status}` }
  }
  const temp = `${dest}.${randomUUID()}.part`
  let fd
  try {
    fd = openSync(temp, "wx", 0o644)
    const hash = createHash("sha256")
    let received = 0
    for await (const chunk of response.body) {
      const buf = Buffer.from(chunk)
      received += buf.byteLength
      if (received > expected.bytes) {
        return { retry: false, message: `${expected.name} exceeded pinned size ${expected.bytes}` }
      }
      hash.update(buf)
      writeSync(fd, buf)
    }
    closeSync(fd)
    fd = undefined
    if (received !== expected.bytes) {
      return { retry: false, message: `${expected.name} is ${received} bytes, not the pinned ${expected.bytes}` }
    }
    const actual = hash.digest("hex")
    if (actual !== expected.sha256) {
      return { retry: false, message: `${expected.name} sha256 ${actual} does not match pinned ${expected.sha256}` }
    }
    renameSync(temp, dest)
    return undefined
  } catch (error) {
    return { retry: true, message: `writing ${expected.name} failed: ${error instanceof Error ? error.message : String(error)}` }
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // Ignore close error during cleanup.
      }
    }
    rmSync(temp, { force: true })
  }
}

/** Downloads and verifies one pinned release asset, retrying transient failures. */
export async function fetchVerified(sourceUrl, dest, expected, { fetchImpl = fetch, attempts = 3, retryDelayMs = 2000 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    const failure = await fetchOnce(sourceUrl, dest, expected, fetchImpl)
    if (failure === undefined) return
    if (!failure.retry || attempt >= attempts) throw new Error(failure.message)
    await new Promise((resolveDelay) => setTimeout(resolveDelay, retryDelayMs * attempt))
  }
}

/** Stages the verified Aurum binaries and notice file into outDir, refusing anything else. */
export async function stageAurum({ pin, tag, outDir, noticesPath = join(ROOT, "manifest", NOTICES_NAME), fetchImpl = fetch, attempts = 3, retryDelayMs = 2000 }) {
  if (!shouldAttach(pin, tag)) {
    throw new Error(`tag ${tag} does not match manifest/aurum.json release tag ${pin.releaseTag}`)
  }
  mkdirSync(outDir, { recursive: true })
  const existing = readdirSync(outDir)
  if (existing.length > 0) {
    throw new Error(`output directory ${outDir} is not empty: ${existing.join(", ")}`)
  }
  const expectedNames = new Set(pin.assets.map((asset) => asset.name))
  expectedNames.add(NOTICES_NAME)
  try {
    for (const asset of pin.assets) {
      await fetchVerified(asset.sourceUrl, join(outDir, asset.name), asset, { fetchImpl, attempts, retryDelayMs })
    }
    copyFileSync(noticesPath, join(outDir, NOTICES_NAME))
    const staged = readdirSync(outDir).sort()
    const wanted = [...expectedNames].sort()
    if (staged.length !== wanted.length || staged.some((name, index) => name !== wanted[index])) {
      throw new Error(`staged files [${staged.join(", ")}] do not match expected [${wanted.join(", ")}]`)
    }
    return staged
  } catch (error) {
    for (const name of readdirSync(outDir)) rmSync(join(outDir, name), { recursive: true, force: true })
    throw error
  }
}

async function main() {
  const args = process.argv.slice(2)
  const tagIndex = args.indexOf("--tag")
  if (tagIndex === -1 || args[tagIndex + 1] === undefined) throw new Error("usage: stage-aurum.mjs --tag <tag> (--print-attach | --out <dir>)")
  const tag = args[tagIndex + 1]
  const pin = parsePin(JSON.parse(readFileSync(join(ROOT, "manifest", "aurum.json"), "utf8")))
  if (args.includes("--print-attach")) {
    console.log(`attach=${shouldAttach(pin, tag) ? "true" : "false"}`)
    return
  }
  const outIndex = args.indexOf("--out")
  if (outIndex === -1 || args[outIndex + 1] === undefined) throw new Error("usage: stage-aurum.mjs --tag <tag> (--print-attach | --out <dir>)")
  const staged = await stageAurum({ pin, tag, outDir: args[outIndex + 1] })
  console.log(`staged ${staged.join(", ")}`)
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`stage-aurum: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
}
