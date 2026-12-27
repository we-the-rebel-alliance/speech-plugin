// Provider lifecycle guarantees:
// - VP-1: after `/speech-install` (or an external install into the pinned cache), `engine`, `doctor` and `speak` work
//   immediately in the same process without reloading OpenCode.
// - VP-4: orphaned `<cacheRoot>/tmp/<pid>-*` folders left behind by a crashed host are swept on startup while folders
//   belonging to live processes remain untouched.
import { afterAll, describe, expect, test } from "vitest"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { createHandlers } from "../../src/handlers/index.js"
import { DictationFlow } from "../../src/dictation/flow.js"
import { parseOptions } from "../../src/options.js"
import { createProvider } from "../../src/provider/create.js"
import { SpeechEngine, sweepStaleTemp } from "../../src/provider/index.js"
import { cachePath } from "../../src/provider/native.js"
import { platformKey } from "../../src/provider/platform.js"
import { readRelease } from "../../src/provider/release.js"

const FAKE = new URL("../fixtures/fake-aurum.mjs", import.meta.url).pathname
const manifest = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { capabilities: Manifest }).capabilities
const dir = mkdtempSync(join(tmpdir(), "speech-lifecycle-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const call = (plan?: unknown): MethodCall =>
  ({
    sessionID: "ses_life",
    agent: "build",
    messageID: "msg_life",
    id: "call_life",
    signal: new AbortController().signal,
    progress: async () => undefined,
    account: "default",
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    ...(plan === undefined ? {} : { plan }),
    bus: { name: "speech", emit: async () => ({ ok: true }) },
    unguardedAgents: async () => ({ ok: true, agents: [] }),
    door: "tool",
  }) as unknown as MethodCall

/** Builds a temporary package whose pinned engine for the current platform is a runnable wrapper around fake-aurum. */
function runnablePackage(name: string) {
  const key = platformKey(process.platform, process.arch)
  if (key === undefined) throw new Error(`unsupported test platform ${process.platform}-${process.arch}`)
  const packageRoot = join(dir, `${name}-pkg`)
  const cacheRoot = join(dir, `${name}-cache`)
  mkdirSync(join(packageRoot, "manifest"), { recursive: true })
  const binary = Buffer.from(`#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)} "$@"\n`)
  const sha256 = createHash("sha256").update(binary).digest("hex")
  const assetName = `aurum-${key}`
  const pin = {
    version: "0.0.24",
    tag: "v0.0.24",
    commit: "a".repeat(40),
    source: "https://github.com/example/aurum/releases/tag/v0.0.24",
    licence: "MIT",
    assets: {
      [key]: {
        name: assetName,
        url: `https://github.com/example/aurum/releases/download/v0.0.24/${assetName}`,
        sha256,
        bytes: binary.byteLength,
      },
    },
  }
  writeFileSync(join(packageRoot, "manifest", "aurum.json"), JSON.stringify(pin))
  writeFileSync(join(packageRoot, "manifest", "models.json"), JSON.stringify({ version: "0.0.24", models: [] }))
  return { packageRoot, cacheRoot, binary, key }
}

/** Returns a PID that is guaranteed to have already exited on this machine. */
function deadPid(): number {
  const result = spawnSync(process.execPath, ["-e", ""], { stdio: "ignore" })
  if (typeof result.pid !== "number" || result.pid <= 0) throw new Error("failed to allocate a exited child PID")
  return result.pid
}

describe("fresh install without reload (VP-1)", () => {
  test("install immediately unlocks doctor and speak on the same provider", async () => {
    const { packageRoot, cacheRoot, binary } = runnablePackage("vp1-install")
    const parsed = parseOptions({})
    if (!parsed.ok) throw new Error("defaults must parse")
    const fetchImpl = (async () => new Response(binary, { status: 200 })) as unknown as typeof fetch
    const provider = createProvider({ packageRoot, cacheRoot, options: parsed.options, env: {}, fetchImpl })
    const handlers = createHandlers({ provider, manifest, version: "0.0.0", options: parsed.options, keybind: "ctrl+space", hostVersion: "2.6.7" })

    try {
      expect(provider.engine).toBeUndefined()
      const beforeDoctor = (await handlers.doctor.run({}, call())) as { state: string; engine: { installed: boolean } }
      expect(beforeDoctor.engine.installed).toBe(false)
      expect(beforeDoctor.state).toBe("not_configured")

      // A preview of a speak that cannot run refuses at plan time, not at the commit.
      const beforePlan = await handlers.plan_speak.run({ text: "hello" }, call()).then(
        () => undefined,
        (error: unknown) => error,
      )
      expect(String(beforePlan)).toContain("UNAVAILABLE")
      expect(String(beforePlan)).toContain("/speech-install")

      // A commit that reaches the engine with no plan is refused too, and writes nothing.
      const beforeSpeak = await handlers.speak.run({ planId: "plan_1" }, call()).then(
        () => undefined,
        (error: unknown) => error,
      )
      expect(String(beforeSpeak)).toContain("PLAN_INVALID")

      // Run the install in the same process.
      const installed = await provider.install(new AbortController().signal, async () => undefined)
      expect(installed.downloaded).toHaveLength(1)

      // Immediately after install, no reload: engine, doctor, preview and speak all work.
      expect(provider.engine).toBeDefined()

      const afterDoctor = (await handlers.doctor.run({}, call())) as { state: string; engine: { installed: boolean; verified: boolean } }
      expect(afterDoctor.engine.installed).toBe(true)
      expect(afterDoctor.engine.verified).toBe(true)
      expect(afterDoctor.state).toBe("ready")

      const planned = await handlers.plan_speak.run({ text: "hello" }, call())
      const spoken = await handlers.speak.run({ planId: "plan_1" }, call(planned))
      expect(spoken).toEqual({ output: { text: "hello", voice: "Luna", played: true, seconds: 1.2 }, trust: "untrusted" })
    } finally {
      await provider.dispose()
    }
  }, 20_000)

  test("a missing model refuses before spawning the engine, and a custom sttModel enters installRequest with its size", async () => {
    const key = platformKey(process.platform, process.arch)
    if (key === undefined) throw new Error(`unsupported test platform ${process.platform}-${process.arch}`)
    const packageRoot = join(dir, "custom-stt-pkg")
    const cacheRoot = join(dir, "custom-stt-cache")
    mkdirSync(join(packageRoot, "manifest"), { recursive: true })
    const log = join(dir, "custom-stt-spawn.log")
    const baseBody = Buffer.from("synthetic base model")
    const baseSha = createHash("sha256").update(baseBody).digest("hex")
    const script = [
      "#!/bin/sh",
      `if [ "$1" = "models" ]; then printf '%s' '${JSON.stringify({
        models: [{ id: "base", bytes: baseBody.byteLength, sha256: baseSha, url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/rev/ggml-base.bin", licence: "MIT", revision: "rev", files: [{ filename: "ggml-base.bin", size_bytes: baseBody.byteLength, sha256: baseSha }] }],
      })}'; exit 0; fi`,
      `if [ "$1" = "converse" ]; then echo spawned >> ${JSON.stringify(log)}; fi`,
      `exec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)} "$@"`,
    ].join("\n")
    const binary = Buffer.from(`${script}\n`)
    const sha256 = createHash("sha256").update(binary).digest("hex")
    writeFileSync(
      join(packageRoot, "manifest", "aurum.json"),
      JSON.stringify({
        version: "0.0.24",
        tag: "v0.0.24",
        commit: "a".repeat(40),
        source: "https://github.com/example/aurum/releases/tag/v0.0.24",
        licence: "MIT",
        assets: { [key]: { name: `aurum-${key}`, url: `https://github.com/example/aurum/releases/download/v0.0.24/aurum-${key}`, sha256, bytes: binary.byteLength } },
      }),
    )
    const tinyBody = Buffer.from("tiny")
    writeFileSync(
      join(packageRoot, "manifest", "models.json"),
      JSON.stringify({
        version: "0.0.24",
        models: [{ role: "stt", name: "tiny-q5_1", file: "ggml-tiny-q5_1.bin", url: "https://example.invalid/ggml-tiny-q5_1.bin", sha256: createHash("sha256").update(tinyBody).digest("hex"), bytes: tinyBody.byteLength, licence: "MIT", revision: "rev" }],
      }),
    )
    const parsed = parseOptions({ sttModel: "base" })
    if (!parsed.ok) throw new Error("custom sttModel must parse")
    const release = readRelease(packageRoot)
    if (release === undefined) throw new Error("expected a valid release pin")
    const target = cachePath({ manifest: release, key, cacheRoot })
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, binary)
    chmodSync(target, 0o755)
    const provider = createProvider({ packageRoot, cacheRoot, options: parsed.options, env: {} })
    try {
      const request = await provider.installRequest()
      expect(request.files).toEqual(["ggml-base.bin"])
      expect(request.bytes).toBe(baseBody.byteLength)
      expect(request.hosts).toEqual(["huggingface.co"])
      const ready = await provider.readiness()
      expect(ready.ok).toBe(false)
      expect(ready.next).toMatch(/\/speech-install/i)
      const error = await provider.engine!.synthesize("hello").then(() => undefined, (cause: unknown) => cause as { code?: string; next?: string })
      expect(error?.code).toBe("MODEL_MISSING")
      expect(error?.next).toMatch(/\/speech-install/i)
      expect(existsSync(log)).toBe(false)
    } finally {
      await provider.dispose()
    }
  }, 20_000)

  test("an engine installed by another process is picked up immediately by engine and facts", async () => {
    const { packageRoot, cacheRoot, binary, key } = runnablePackage("vp1-external")
    const parsed = parseOptions({})
    if (!parsed.ok) throw new Error("defaults must parse")
    const provider = createProvider({ packageRoot, cacheRoot, options: parsed.options, env: {} })
    try {
      expect(provider.engine).toBeUndefined()
      expect((await provider.facts()).engine).toBeUndefined()

      // Simulate the server process running /speech-install while the TUI already holds its provider.
      const release = readRelease(packageRoot)
      if (release === undefined) throw new Error("expected a valid release pin")
      const target = cachePath({ manifest: release, key, cacheRoot })
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, binary)
      chmodSync(target, 0o755)

      const facts = await provider.facts()
      expect(facts.engine?.path).toBe(target)
      expect(facts.engineError).toBeUndefined()
      expect(provider.engine).toBeDefined()
    } finally {
      await provider.dispose()
    }
  }, 20_000)
})

describe("stale mic WAV cache cleanup on startup (VP-4)", () => {
  test("sweepStaleTemp removes dead-PID recording folders and preserves live-PID folders", async () => {
    const cacheRoot = join(dir, "vp4-unit-cache")
    const deadFolder = join(cacheRoot, "tmp", "999991-crashed-session")
    const currentFolder = join(cacheRoot, "tmp", `${process.pid}-active-session`)
    const otherLiveFolder = join(cacheRoot, "tmp", "424242-live-sibling")
    for (const folder of [deadFolder, currentFolder, otherLiveFolder]) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, "speech-orphan.wav"), "RIFF")
    }

    const removed = await sweepStaleTemp(cacheRoot, (pid) => pid === 424242)
    expect(removed).toBe(1)
    expect(existsSync(deadFolder)).toBe(false)
    expect(existsSync(currentFolder)).toBe(true)
    expect(existsSync(otherLiveFolder)).toBe(true)
  })

  test("provider and engine startup sweep orphaned WAV folders left by a dead host process", async () => {
    const cacheRoot = join(dir, "vp4-startup-cache")
    const crashed = join(cacheRoot, "tmp", `${deadPid()}-crashed-turn`)
    mkdirSync(crashed, { recursive: true })
    writeFileSync(join(crashed, "speech-mic.wav"), "RIFF-raw-mic-audio")
    expect(existsSync(crashed)).toBe(true)

    const engine = new SpeechEngine({
      bin: FAKE,
      model: "tiny-q5_1",
      language: "auto",
      cacheRoot,
      voice: "Luna",
      maxRecordSeconds: 30,
    })
    await engine.dispose()
    expect(existsSync(crashed)).toBe(false)

    // Also verify createProvider sweeps even when no engine is installed yet.
    const crashedAgain = join(cacheRoot, "tmp", `${deadPid()}-crashed-before-install`)
    mkdirSync(crashedAgain, { recursive: true })
    writeFileSync(join(crashedAgain, "speech-mic.wav"), "RIFF-raw-mic-audio")
    const parsed = parseOptions({})
    if (!parsed.ok) throw new Error("defaults must parse")
    const provider = createProvider({ packageRoot: join(dir, "missing-pkg"), cacheRoot, options: parsed.options, env: {} })
    await provider.dispose()
    expect(existsSync(crashedAgain)).toBe(false)
  })
})

describe("Recorder + DictationFlow with Aurum v0.0.24 100 ms level events (VP-2)", () => {
  test("real Recorder stream at 100 ms cadence ends automatically and submits the transcript", async () => {
    const cacheRoot = join(dir, "vp2-e2e-cache")
    const engine = new SpeechEngine({
      bin: FAKE,
      model: "tiny-q5_1",
      language: "auto",
      cacheRoot,
      voice: "Luna",
      maxRecordSeconds: 10,
    })
    const submitted: string[] = []
    const toasts: string[] = []
    let done!: () => void
    const finished = new Promise<void>((resolve) => {
      done = resolve
    })
    const flow = new DictationFlow({
      engine,
      activeSession: () => "ses_vp2",
      submit: async (_sessionID, text) => {
        submitted.push(text)
        done()
      },
      review: async (text) => text,
      toast: (message) => void toasts.push(message),
      status: () => undefined,
      submitMode: () => "send",
      record: () => undefined,
    })
    try {
      await flow.start()
      await finished
      expect(submitted).toEqual(["hello from the fixture engine"])
      expect(toasts).not.toContain("No speech heard")
    } finally {
      flow.cancel()
      await engine.dispose()
    }
  }, 20_000)
})
