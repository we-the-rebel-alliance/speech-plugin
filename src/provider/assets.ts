import { createHash, randomUUID } from "node:crypto"
import { constants } from "node:fs"
import { copyFile, lstat, open, mkdir, readFile, rename, rm, stat, unlink } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { stripTraceHeaders } from "@we-the-rebel-alliance/plugin-contract/telemetry"
import { EngineError } from "./errors.js"
import type { ModelLookupResult } from "./models.js"
import { isRedirectStatus, permittedDownloadUrl, REDIRECT_LIMIT } from "./redirect.js"

type AssetRole = "stt" | "tts-model" | "tts-voices" | "tts-config"

export interface ModelAsset {
  readonly role: AssetRole
  readonly name: string
  /** The TTS model directory Aurum expects: `<cache>/tts/<group>/`. */
  readonly group?: string
  readonly file: string
  readonly url: string
  readonly sha256: string
  readonly bytes: number
  readonly licence: string
  readonly revision: string
}

interface ModelManifest {
  readonly version: string
  readonly models: readonly ModelAsset[]
}

type AssetState = "cached" | "pre-seeded" | "missing"

export interface InspectedAsset extends ModelAsset {
  readonly path: string
  readonly state: AssetState
}

const ROLES: readonly AssetRole[] = ["stt", "tts-model", "tts-voices", "tts-config"]
const HASH = /^[a-f0-9]{64}$/
const STALL_MS = 60_000
const LOCK_WAIT_MS = 30_000
const LOCK_STALE_MS = 10 * 60_000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Reads and validates the manifest the build writes. A malformed manifest is a build bug, so it fails closed. */
export function parseManifest(raw: unknown): ModelManifest {
  if (!isRecord(raw) || typeof raw.version !== "string" || !Array.isArray(raw.models)) {
    throw new EngineError("MODEL_MISSING", "The model manifest is malformed.")
  }
  const models = raw.models.map((entry: unknown): ModelAsset => {
    if (!isRecord(entry)) throw new EngineError("MODEL_MISSING", "The model manifest is malformed.")
    const { role, name, file, url, sha256, bytes, licence, revision, group } = entry
    if (
      typeof role !== "string" ||
      !ROLES.includes(role as AssetRole) ||
      typeof name !== "string" ||
      typeof file !== "string" ||
      typeof url !== "string" ||
      !url.startsWith("https://") ||
      typeof sha256 !== "string" ||
      !HASH.test(sha256) ||
      typeof bytes !== "number" ||
      !Number.isInteger(bytes) ||
      bytes <= 0 ||
      typeof licence !== "string" ||
      typeof revision !== "string" ||
      (group !== undefined && typeof group !== "string")
    ) {
      throw new EngineError("MODEL_MISSING", "The model manifest has an entry the plugin cannot use.")
    }
    if ((role === "tts-model" || role === "tts-voices" || role === "tts-config") && typeof group !== "string") {
      throw new EngineError("MODEL_MISSING", "A TTS model entry has no group directory.")
    }
    return { role: role as AssetRole, name, file, url, sha256, bytes, licence, revision, ...(group === undefined ? {} : { group }) }
  })
  if (new Set(models.map((model) => model.role)).size !== models.length) {
    throw new EngineError("MODEL_MISSING", "The model manifest names a role twice.")
  }
  return { version: raw.version, models }
}

interface ModelStoreInput {
  readonly cacheRoot: string
  readonly manifestPath: string
  readonly assetsDir?: string
  /** Configured STT model name; defaults to the built-in manifest's model. */
  readonly sttModel?: string
  /** The plugin's built-in default STT model name (`tiny-q5_1`). */
  readonly defaultSttModel?: string
  /** Resolves a non-default STT model ID from the installed engine's offline registry. */
  readonly resolveModel?: (id: string) => Promise<ModelLookupResult>
  /** Injected by tests: the only seam that can reach the network. Never called by status or transcription. */
  readonly fetchImpl?: typeof fetch
}

function sha256File(path: string): Promise<string> {
  return stat(path).then(async (info) => {
    if (!info.isFile()) throw new EngineError("MODEL_MISSING", "A speech model is not a regular file.")
    return createHash("sha256").update(await readFile(path)).digest("hex")
  })
}

/** The pinned models, their cache and their one explicit download path. */
export class ModelStore {
  private cached: ModelManifest | undefined
  private baseCached: ModelManifest | undefined

  private readonly input: ModelStoreInput

  constructor(input: ModelStoreInput) {
    this.input = input
  }

  private async baseManifest(): Promise<ModelManifest> {
    if (this.baseCached !== undefined) return this.baseCached
    let raw: unknown
    try {
      raw = JSON.parse(await readFile(this.input.manifestPath, "utf8"))
    } catch {
      throw new EngineError("MODEL_MISSING", "The model manifest is missing from the package.")
    }
    this.baseCached = parseManifest(raw)
    return this.baseCached
  }

  async manifest(): Promise<ModelManifest> {
    if (this.cached !== undefined) return this.cached
    const base = await this.baseManifest()
    const wanted = this.input.sttModel
    const builtIn = base.models.find((model) => model.role === "stt")?.name
    const isDefault = wanted === undefined || wanted === (this.input.defaultSttModel ?? "tiny-q5_1") || wanted === builtIn
    if (isDefault) {
      this.cached = base
      return base
    }
    const lookup = this.input.resolveModel === undefined ? ({ ok: false, reason: "unavailable" } as const) : await this.input.resolveModel(wanted)
    if (!lookup.ok) {
      if (lookup.reason === "unknown") {
        throw new EngineError(
          "MODEL_MISSING",
          `The speech-to-text model ${wanted} is not supported by this speech engine.`,
          "Set sttModel to a model supported by the engine, such as tiny-q5_1.",
        )
      }
      throw new EngineError(
        "MODEL_MISSING",
        `The speech-to-text model ${wanted} is not installed in the engine cache.`,
        "Run /speech-install to download the speech models.",
      )
    }
    const models = [...base.models.filter((model) => model.role !== "stt"), lookup.asset]
    this.cached = { version: base.version, models }
    return this.cached
  }

  /**
   * The Aurum-compatible engine cache root: `<cache>/engine`, with `models/` and `tts/` below it. It is passed to the
   * engine as `--cache-dir`, so the file the plugin downloads is the file the engine reads.
   */
  get engineRoot(): string {
    return join(this.input.cacheRoot, "engine")
  }

  /** Where the engine itself expects an asset under `--cache-dir`. */
  enginePathOf(asset: ModelAsset): string {
    if (asset.role === "stt") return join(this.engineRoot, "models", asset.file)
    return join(this.engineRoot, "tts", asset.group ?? "custom", asset.file)
  }

  /** Where a pinned asset lives: the pre-seeded folder when configured, else the engine's own cache layout. */
  pathOf(asset: ModelAsset): string {
    if (this.input.assetsDir !== undefined) return join(this.input.assetsDir, asset.file)
    return this.enginePathOf(asset)
  }

  /** Each asset, its path and whether a file of the pinned size is there. Status never hashes a model. */
  async inspect(): Promise<readonly InspectedAsset[]> {
    const manifest = await this.manifest()
    return Promise.all(
      manifest.models.map(async (asset): Promise<InspectedAsset> => {
        const path = this.pathOf(asset)
        const state: AssetState = await stat(path)
          .then((info) => (info.isFile() && info.size === asset.bytes ? (this.input.assetsDir !== undefined ? "pre-seeded" : "cached") : "missing"))
          .catch(() => "missing")
        return { ...asset, path, state }
      }),
    )
  }

  /** The missing assets, by role, for the install action. */
  async missing(): Promise<readonly InspectedAsset[]> {
    return (await this.inspect()).filter((asset) => asset.state === "missing")
  }

  /** Missing built-in assets without the STT model: a custom one can be listed only once the engine is installed. */
  async missingBase(): Promise<readonly InspectedAsset[]> {
    const manifest = await this.baseManifest()
    const inspected = await Promise.all(
      manifest.models.map(async (asset): Promise<InspectedAsset> => {
        const path = this.pathOf(asset)
        const state: AssetState = await stat(path)
          .then((info) => (info.isFile() && info.size === asset.bytes ? (this.input.assetsDir !== undefined ? "pre-seeded" : "cached") : "missing"))
          .catch(() => "missing")
        return { ...asset, path, state }
      }),
    )
    return inspected.filter((asset) => asset.state === "missing" && asset.role !== "stt")
  }


  /**
   * Downloads one missing asset: bytes to a private temporary file in the same directory, never above the pinned size,
   * a SHA-256 check, then a rename. A pre-seeded install never downloads.
   */
  async download(asset: ModelAsset, signal: AbortSignal): Promise<InspectedAsset> {
    if (this.input.assetsDir !== undefined) {
      throw new EngineError(
        "MODEL_MISSING",
        `The model ${asset.file} is missing from assetsDir, or does not match its pinned size.`,
      )
    }
    const target = this.pathOf(asset)
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const temp = join(dirname(target), `.download-${randomUUID()}`)
    const stall = new AbortController()
    const request = AbortSignal.any([signal, stall.signal])
    let watchdog = setTimeout(() => stall.abort(), STALL_MS)
    const handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    let renamed = false
    try {
      const response = await this.fetchPinned(asset, request)
      if (!response.ok || response.body === null) {
        throw new EngineError("MODEL_DOWNLOAD_FAILED", `Downloading ${asset.file} failed with HTTP status ${response.status}.`)
      }
      const hash = createHash("sha256")
      let received = 0
      for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
        clearTimeout(watchdog)
        watchdog = setTimeout(() => stall.abort(), STALL_MS)
        received += chunk.byteLength
        if (received > asset.bytes) throw new EngineError("MODEL_DOWNLOAD_FAILED", `The download of ${asset.file} is larger than its pinned size.`)
        hash.update(chunk)
        await handle.write(chunk)
      }
      if (received !== asset.bytes) throw new EngineError("MODEL_DOWNLOAD_FAILED", `The download of ${asset.file} has the wrong size.`)
      if (hash.digest("hex") !== asset.sha256) {
        throw new EngineError("INTEGRITY_MISMATCH", `The downloaded ${asset.file} does not match its pinned SHA-256 hash, so it was discarded.`)
      }
      await handle.sync()
      await handle.close()
      if (signal.aborted) throw new EngineError("CANCELLED", "The download was cancelled.")
      await rename(temp, target)
      renamed = true
      return { ...asset, path: target, state: "cached" }
    } catch (error) {
      if (error instanceof EngineError) throw error
      if (signal.aborted) throw new EngineError("CANCELLED", "The download was cancelled.")
      throw new EngineError("MODEL_DOWNLOAD_FAILED", stall.signal.aborted ? `Downloading ${asset.file} stalled.` : `Downloading ${asset.file} was interrupted.`)
    } finally {
      clearTimeout(watchdog)
      await handle.close().catch(() => undefined)
      if (!renamed) await rm(temp, { force: true })
    }
  }

  /**
   * Follows at most three redirects, each to `https` on the asset's pinned host. A redirect elsewhere is refused: the
   * manifest names the host, and the SHA-256 alone is not a reason to fetch from anywhere.
   */
  private async fetchPinned(asset: ModelAsset, signal: AbortSignal): Promise<Response> {
    const pinned = new URL(asset.url)
    if (!permittedDownloadUrl(pinned, pinned, { hfCdn: true })) {
      throw new EngineError("MODEL_DOWNLOAD_FAILED", `The pinned address for ${asset.file} is not a permitted HTTPS address.`)
    }
    let url = pinned
    for (let hop = 0; hop <= REDIRECT_LIMIT; hop += 1) {
      const response = await (this.input.fetchImpl ?? fetch)(url, {
        headers: stripTraceHeaders(),
        signal,
        redirect: "manual",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      })
      if (!isRedirectStatus(response.status)) return response
      await response.body?.cancel().catch(() => undefined)
      const location = response.headers.get("location")
      if (location === null) throw new EngineError("MODEL_DOWNLOAD_FAILED", `Downloading ${asset.file} was redirected without a location.`)
      const next = (() => {
        try {
          return new URL(location, url)
        } catch {
          throw new EngineError("MODEL_DOWNLOAD_FAILED", `Downloading ${asset.file} was redirected to an invalid address.`)
        }
      })()
      if (!permittedDownloadUrl(pinned, next, { hfCdn: true })) {
        throw new EngineError("MODEL_DOWNLOAD_FAILED", `Downloading ${asset.file} was redirected away from ${pinned.host}, so it was refused.`)
      }
      url = next
    }
    throw new EngineError("MODEL_DOWNLOAD_FAILED", `Downloading ${asset.file} was redirected too many times.`)
  }

  /** One install at a time across processes: a lock file in the cache root, stale after ten minutes. */
  async withInstallLock<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    await mkdir(this.input.cacheRoot, { recursive: true, mode: 0o700 })
    const path = join(this.input.cacheRoot, ".install.lock")
    const deadline = Date.now() + LOCK_WAIT_MS
    for (;;) {
      try {
        const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
        await handle.write(`${process.pid}
`)
        await handle.close()
        break
      } catch (error) {
        const code = (error as { code?: string }).code
        if (code !== "EEXIST") throw error
        const info = await stat(path).catch(() => undefined)
        if (info === undefined) continue
        if (Date.now() - info.mtimeMs > LOCK_STALE_MS) {
          await unlink(path).catch(() => undefined)
          continue
        }
        if (Date.now() > deadline) throw new EngineError("MODEL_DOWNLOAD_FAILED", "Another install is still running; try again when it finishes.")
        if (signal.aborted) throw new EngineError("CANCELLED", "The download was cancelled.")
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    try {
      return await work()
    } finally {
      await unlink(path).catch(() => undefined)
    }
  }

  /** Fully verifies a model before the engine reads it; used after a download, on first use and by the doctor. */
  async verify(asset: ModelAsset): Promise<boolean> {
    const path = this.pathOf(asset)
    const info = await stat(path).catch(() => undefined)
    if (info === undefined || !info.isFile() || info.size !== asset.bytes) return false
    return (await sha256File(path)) === asset.sha256
  }

  /**
   * Ensures a verified `assetsDir` file is also present at the engine's own cache path so `--cache-dir` never triggers
   * a download. The file is copied, because the engine refuses a model that is a symlink.
   */
  private async ensureInEngineCache(asset: ModelAsset): Promise<void> {
    if (this.input.assetsDir === undefined) return
    const source = resolve(this.pathOf(asset))
    const target = this.enginePathOf(asset)
    if (source === resolve(target)) return
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const existing = await lstat(target).catch(() => undefined)
    if (existing !== undefined) {
      if (existing.isFile() && existing.size === asset.bytes && (await sha256File(target)) === asset.sha256) return
      await rm(target, { force: true })
    }
    const temp = join(dirname(target), `.copy-${randomUUID()}`)
    try {
      await copyFile(source, temp)
      await rename(temp, target)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined)
      throw error
    }
  }

  /**
   * Verifies every asset of these roles before the engine starts: missing files refuse with MODEL_MISSING (asking to
   * run `/speech-install`), altered files refuse with INTEGRITY_MISMATCH, and `assetsDir` files are copied
   * into the engine's own cache directory so the engine never downloads them itself.
   */
  async verifyRoles(roles: readonly AssetRole[]): Promise<void> {
    const manifest = await this.manifest()
    for (const asset of manifest.models.filter((model) => roles.includes(model.role))) {
      const path = this.pathOf(asset)
      const info = await stat(path).catch(() => undefined)
      if (info === undefined) {
        throw new EngineError("MODEL_MISSING", `The model ${asset.file} is not installed in the engine cache.`)
      }
      if (!info.isFile() || info.size !== asset.bytes || (await sha256File(path)) !== asset.sha256) {
        throw new EngineError("INTEGRITY_MISMATCH", `The model ${asset.file} does not match its pinned SHA-256 hash, so it was not used.`)
      }
      await this.ensureInEngineCache(asset)
    }
  }
}

/**
 * The cache directory for a user: the platform's cache root, then the plugin's folder. The engine and the models live
 * under `<root>/engine`, the layout Aurum expects, and are passed to every engine command as `--cache-dir`.
 */
export function defaultCacheRoot(home: string, platform: string = process.platform, env: Readonly<Record<string, string | undefined>> = process.env): string {
  if (platform === "darwin") return join(home, "Library", "Caches", "speech-plugin")
  return join(env.XDG_CACHE_HOME ?? join(home, ".cache"), "speech-plugin")
}
