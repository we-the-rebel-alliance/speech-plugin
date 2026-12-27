import { homedir } from "node:os"
import { join } from "node:path"
import type { Options } from "../options.js"
import { DEFAULTS } from "../options.js"
import { ModelStore, defaultCacheRoot, type InspectedAsset } from "./assets.js"
import { probeEngine, resolveEngine, type EngineInfo, type EngineProbe } from "./binary.js"
import { deviceName, microphonePermission, runDoctor, type DoctorCheck } from "./doctor.js"
import { EngineError, engineFailure, NEXT_STEPS } from "./errors.js"
import { SpeechEngine, sweepStaleTemp } from "./index.js"
import { installAll, installRequest, type InstallRequest } from "./install.js"
import { readAurumSttModel } from "./models.js"

/** The live engine facts a status or doctor answer is built from. Absent facts mean unknown, never zero. */
export interface EngineFacts {
  readonly engine?: EngineInfo | undefined
  readonly probe?: EngineProbe | undefined
  readonly doctor?: readonly DoctorCheck[] | undefined
  readonly microphone: "authorized" | "denied" | "restricted" | "not_determined" | "unknown"
  readonly input?: string | undefined
  readonly output?: string | undefined
  readonly models?: readonly InspectedAsset[] | undefined
  readonly modelsVersion?: string | undefined
  /** Set when the engine could not be resolved or verified: the precise reason, never a path. */
  readonly engineError?: EngineError | undefined
  /** The model manifest or the cache could not be read: redacted, one line each. Absent when they could. */
  readonly problems?: readonly string[] | undefined
}

interface ProviderInput {
  readonly packageRoot: string
  readonly options: Options
  readonly cacheRoot?: string
  readonly home?: string
  readonly platform?: string
  readonly arch?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  /** Injected by tests: the only seam that can reach the network, and only an install uses it. */
  readonly fetchImpl?: typeof fetch
}

/** What a speak would need on this machine, answered without starting the engine. */
interface SpeakReadiness {
  readonly ok: boolean
  /** When not ok: the redacted fact, without an internal code. Empty when ok. */
  readonly what: string
  /** When not ok: the one next step. Empty when ok. */
  readonly next: string
}

/** The one place the speech engine, the model cache and the pinned release are named. */
export interface Provider {
  /** Absent when the engine is not installed: the plugin's reads still work. */
  readonly engine: SpeechEngine | undefined
  /** What an install would fetch, for the one ask. */
  installRequest(): Promise<InstallRequest>
  /** Downloads the engine and the missing models after `ask` answers with yes. */
  install(signal: AbortSignal, ask: (request: InstallRequest) => Promise<void>): Promise<{ downloaded: string[]; bytes: number }>
  /** The engine, model, microphone and doctor facts, with a 30-second probe cache. */
  facts(): Promise<EngineFacts>
  /** Whether this machine can read text aloud now: the engine and the TTS models, checked without starting it. */
  readiness(): Promise<SpeakReadiness>
  dispose(): Promise<void>
}

const PROBE_TTL_MS = 30_000

export function createProvider(input: ProviderInput): Provider {
  const platform = input.platform ?? process.platform
  const arch = input.arch ?? process.arch
  const env = input.env ?? process.env
  const cacheRoot = input.cacheRoot ?? defaultCacheRoot(input.home ?? homedir(), platform, env)
  const engineCacheDir = join(cacheRoot, "engine")
  const options = input.options

  let engineInfo: EngineInfo | undefined
  let engineError: EngineError | undefined
  let engine: SpeechEngine | undefined
  let disposed = false
  let probe: { readonly at: number; readonly version: EngineProbe; readonly check: readonly DoctorCheck[] | undefined } | undefined

  const store = new ModelStore({
    cacheRoot,
    manifestPath: env.SPEECH_MODELS_MANIFEST ?? join(input.packageRoot, "manifest", "models.json"),
    sttModel: options.sttModel,
    defaultSttModel: String(DEFAULTS.sttModel),
    resolveModel: async (id) => {
      if (engineInfo === undefined) return { ok: false, reason: "unavailable" }
      return readAurumSttModel(engineInfo.path, id, { env, cacheDir: engineCacheDir })
    },
    ...(options.assetsDir === undefined ? {} : { assetsDir: options.assetsDir }),
    ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
  })

  const sweeping = sweepStaleTemp(cacheRoot).catch(() => 0)

  const makeEngine = (info: EngineInfo): SpeechEngine =>
    new SpeechEngine({
      bin: info.path,
      model: options.sttModel,
      language: options.language,
      cacheRoot,
      voice: options.voice,
      maxRecordSeconds: options.maxRecordSeconds,
      env,
      // The sidecar always starts with `--model <sttModel> --preload`, so TTS also verifies and prepares the STT model.
      preflight: (role: "stt" | "tts") =>
        store.verifyRoles(role === "stt" ? ["stt"] : ["stt", "tts-model", "tts-voices", "tts-config"]),
    })

  /** Resolves the engine binary, creating a SpeechEngine when newly present (for example after `/speech-install`). */
  const resolveNow = (force = false): void => {
    if (disposed) return
    if (!force && engineInfo !== undefined && engine !== undefined) return
    try {
      const resolved = resolveEngine({
        packageRoot: input.packageRoot,
        cacheRoot,
        env,
        platform,
        arch,
        ...(options.aurumPath === undefined ? {} : { optionPath: options.aurumPath }),
      })
      const previous = engine
      const changed = engineInfo?.path !== resolved.path || previous === undefined
      engineInfo = resolved
      engineError = undefined
      if (changed) {
        probe = undefined
        engine = makeEngine(resolved)
        if (previous !== undefined) void previous.dispose().catch(() => undefined)
      }
    } catch (error) {
      engineInfo = undefined
      engineError = error instanceof EngineError ? error : new EngineError("ENGINE_MISSING", "The speech engine could not be resolved.")
    }
  }

  resolveNow(true)

  const probeFor = async (info: EngineInfo) => {
    if (probe !== undefined && Date.now() - probe.at < PROBE_TTL_MS) return probe
    const [version, check] = await Promise.all([
      probeEngine(info.path, env),
      runDoctor(info.path, { env, cacheDir: engineCacheDir }).catch(() => undefined),
    ])
    probe = { at: Date.now(), version, check }
    return probe
  }

  return {
    get engine(): SpeechEngine | undefined {
      if (engine === undefined && !disposed) resolveNow()
      return engine
    },
    async facts(): Promise<EngineFacts> {
      resolveNow()
      const live = engineInfo === undefined ? undefined : await probeFor(engineInfo)
      const problems: string[] = []
      const manifest = await store.manifest().catch((error: unknown) => {
        problems.push(engineFailure(error).what)
        return undefined
      })
      const models = await store.inspect().catch((error: unknown) => {
        problems.push(engineFailure(error).what)
        return undefined
      })
      return {
        ...(problems.length === 0 ? {} : { problems }),
        ...(engineInfo === undefined ? {} : { engine: engineInfo }),
        ...(live === undefined ? {} : { probe: live.version }),
        ...(models === undefined ? {} : { models }),
        ...(manifest === undefined ? {} : { modelsVersion: manifest.version }),
        ...(live?.check === undefined ? {} : { doctor: live.check }),
        microphone: live?.check === undefined ? "unknown" : microphonePermission(live.check),
        ...(live?.check === undefined ? {} : { input: deviceName(live.check, "input") ?? undefined }),
        ...(live?.check === undefined ? {} : { output: deviceName(live.check, "output") ?? undefined }),
        ...(engineError === undefined ? {} : { engineError }),
      }
    },
    async readiness(): Promise<SpeakReadiness> {
      resolveNow()
      if (engineError !== undefined) {
        const failure = engineFailure(engineError)
        return { ok: false, what: failure.what, next: failure.next }
      }
      if (engineInfo === undefined || engine === undefined) {
        return {
          ok: false,
          what: "The pinned speech engine is not installed, so there is nothing to speak with",
          next: NEXT_STEPS.ENGINE_MISSING!,
        }
      }
      if (!engineInfo.supported) return { ok: false, what: "There is no speech engine for this platform", next: NEXT_STEPS.UNSUPPORTED_PLATFORM! }
      // An engine that answered `--version` as too old is unavailable: use the cached probe when status or doctor already
      // started one, and never spawn the engine from a read-only preview.
      if (probe !== undefined && Date.now() - probe.at < PROBE_TTL_MS && !probe.version.compatible) {
        return {
          ok: false,
          what: probe.version.version === null ? "The speech engine did not report a version, so it cannot be used" : `The speech engine reported ${probe.version.version}, and this plugin needs a compatible one`,
          next: NEXT_STEPS.ENGINE_INCOMPATIBLE!,
        }
      }
      // The sidecar always starts with `--model <sttModel> --preload`, so a missing STT or TTS file refuses at plan time.
      const inspected = await store.inspect().catch((error: unknown) => (error instanceof Error ? error : new Error("The speech models could not be read.")))
      if (inspected instanceof Error) {
        const failure = engineFailure(inspected)
        return { ok: false, what: failure.what, next: failure.next }
      }
      const missing = inspected.filter((asset) => ["stt", "tts-model", "tts-voices", "tts-config"].includes(asset.role) && asset.state === "missing")
      if (missing.length > 0) {
        return {
          ok: false,
          what: `The speech model ${missing[0]!.file} is not installed, so there is nothing to speak with`,
          next: NEXT_STEPS.MODEL_MISSING!,
        }
      }
      return { ok: true, what: "", next: "" }
    },
    installRequest: () =>
      installRequest({
        packageRoot: input.packageRoot,
        cacheRoot,
        platform,
        arch,
        store,
      }),
    async install(signal, ask) {
      try {
        return await installAll(
          {
            packageRoot: input.packageRoot,
            cacheRoot,
            platform,
            arch,
            store,
            onEngineInstalled: () => resolveNow(true),
            ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
          },
          signal,
          ask,
        )
      } finally {
        probe = undefined
        resolveNow(true)
      }
    },
    async dispose() {
      disposed = true
      const current = engine
      engine = undefined
      await Promise.allSettled([sweeping, current?.dispose()])
    },
  }
}
