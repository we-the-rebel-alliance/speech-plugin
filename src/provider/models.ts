import { spawn, type ChildProcess } from "node:child_process"
import type { ModelAsset } from "./assets.js"

/** What looking up a model ID in the installed engine returned. */
export type ModelLookupResult =
  | { readonly ok: true; readonly asset: ModelAsset }
  | { readonly ok: false; readonly reason: "unknown" | "unavailable" }

const HASH = /^[a-f0-9]{64}$/
const TIMEOUT_MS = 15_000
const KILL_MS = 1_000
const MAX_OUTPUT = 1_000_000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const plainFile = (value: unknown): value is string =>
  typeof value === "string" && value !== "" && value !== "." && value !== ".." && !value.includes("/") && !value.includes("\\")

/**
 * Parses `aurum models --json` output for one local STT model ID. A malformed entry or unknown ID never invents a URL
 * or size; only an exact registry entry becomes a downloadable asset.
 */
export function parseAurumSttModel(stdout: string, modelId: string): ModelLookupResult {
  let value: unknown
  try {
    value = JSON.parse(stdout)
  } catch {
    return { ok: false, reason: "unavailable" }
  }
  if (!isRecord(value) || !Array.isArray(value.models)) return { ok: false, reason: "unavailable" }
  const entry = value.models.find((item): item is Record<string, unknown> => isRecord(item) && item.id === modelId)
  if (entry === undefined) return { ok: false, reason: "unknown" }
  const files = Array.isArray(entry.files) ? entry.files : []
  const file = files.length === 1 && isRecord(files[0]) ? files[0] : undefined
  const filename = file?.filename
  const bytes = entry.bytes
  const sha256 = entry.sha256
  const url = entry.url
  const licence = entry.licence
  const revision = entry.revision
  if (
    !plainFile(filename) ||
    typeof bytes !== "number" ||
    !Number.isInteger(bytes) ||
    bytes <= 0 ||
    typeof sha256 !== "string" ||
    !HASH.test(sha256) ||
    typeof url !== "string" ||
    !url.startsWith("https://") ||
    typeof licence !== "string" ||
    typeof revision !== "string" ||
    (file?.size_bytes !== undefined && file.size_bytes !== bytes) ||
    (file?.sha256 !== undefined && file.sha256 !== sha256)
  ) {
    return { ok: false, reason: "unavailable" }
  }
  return {
    ok: true,
    asset: {
      role: "stt",
      name: modelId,
      file: filename,
      url,
      sha256,
      bytes,
      licence,
      revision,
    },
  }
}

/**
 * Reads one local STT model's pinned metadata from the installed engine (`aurum models --json`). This command is
 * read-only and offline: it only reports the engine's built-in pins and local cache state.
 */
export function readAurumSttModel(
  bin: string,
  modelId: string,
  options: { env?: Readonly<Record<string, string | undefined>>; cacheDir?: string } = {},
): Promise<ModelLookupResult> {
  return new Promise((resolve) => {
    let child: ChildProcess
    const args = ["models", "--json", ...(options.cacheDir === undefined ? [] : ["--cache-dir", options.cacheDir])]
    try {
      child = spawn(bin, args, { env: { ...process.env, ...options.env }, stdio: ["ignore", "pipe", "ignore"] })
    } catch {
      resolve({ ok: false, reason: "unavailable" })
      return
    }
    let stdout = ""
    let oversized = false
    let settled = false
    const finish = (result: ModelLookupResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(kill)
      resolve(result)
    }
    const kill = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL")
    }, TIMEOUT_MS + KILL_MS)
    const timer = setTimeout(() => {
      child.kill("SIGTERM")
      setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL")
      }, KILL_MS).unref?.()
      finish({ ok: false, reason: "unavailable" })
    }, TIMEOUT_MS)
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length + chunk.length > MAX_OUTPUT) {
        oversized = true
        child.kill("SIGTERM")
        return
      }
      stdout += chunk.toString("utf8")
    })
    child.on("error", () => finish({ ok: false, reason: "unavailable" }))
    child.on("exit", (code) => {
      if (oversized || code !== 0) {
        finish({ ok: false, reason: "unavailable" })
        return
      }
      finish(parseAurumSttModel(stdout, modelId))
    })
  })
}
