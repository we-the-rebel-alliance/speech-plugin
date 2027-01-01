// The installed-package speak proof: a freshly packed or PACK_TARBALL archive is installed into a clean consumer with
// the pinned OpenCode 2.6.7 SDK and plugin host packages, then loaded by the real embedded SDK against a synthetic
// engine, model fixture and counted audio sink. No real engine, microphone, speaker or user text is used. The restart
// test runs two separate host processes over one durable journal, and the crash test kills one process group after the
// sink accepts playback so the ledger's uncertain outcome is exercised through a real restart.
import { afterAll, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isTrustedSyntheticFixture, syntheticProviderFixture } from "@we-the-rebel-alliance/plugin-contract/conformance"
import { createFixture } from "../conformance/synthetic-fixture.js"

const root = fileURLToPath(new URL("../..", import.meta.url))
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { name: string; version: string }
const work = realpathSync(mkdtempSync(join(realpathSync("/tmp"), "speech-speak-proof-")))
afterAll(() => rmSync(work, { recursive: true, force: true }), { timeout: 120_000 })

const BASE_ENV: Record<string, string> = Object.fromEntries(
  Object.entries(process.env)
    .filter(([key, value]) => value !== undefined && (["PATH", "LANG", "TZ", "TERM", "SHELL"].includes(key) || key.startsWith("BUN_")))
    .map(([key, value]) => [key, value!]),
)

function childEnv(overrides: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = { ...BASE_ENV }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key]
    else env[key] = value
  }
  for (const key of Object.keys(env)) if (key.startsWith("OPENCODE")) delete env[key]
  return env
}

function run(command: string, args: string[], cwd: string, env: Record<string, string | undefined> = process.env): string {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: 600_000,
  })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status}): ${result.stderr || result.stdout}`)
  return result.stdout
}

type Packed = { readonly filename: string }
let packed: Packed | undefined
function pack(): Packed {
  if (packed !== undefined) return packed
  const given = process.env.PACK_TARBALL
  if (given !== undefined) {
    const tarball = resolve(given)
    copyFileSync(tarball, join(work, basename(tarball)))
    packed = { filename: basename(tarball) }
    return packed
  }
  run("node", [join(root, "scripts", "bundle.mjs")], root)
  const result = run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", work], root)
  packed = (JSON.parse(result) as Packed[])[0]!
  return packed
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}

function packedEntryHash(): string {
  const result = spawnSync("tar", ["-xOzf", join(work, pack().filename), "package/dist/index.js"], { maxBuffer: 16 * 1024 * 1024 })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(`tar -xOzf failed: ${String(result.stderr)}`)
  return sha256(result.stdout)
}

const consumerDir = join(work, "consumer")
mkdirSync(consumerDir, { recursive: true })
writeFileSync(join(consumerDir, "package.json"), JSON.stringify({ name: "speech-speak-proof-consumer", private: true, type: "module" }))
run(
  "npm",
  [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--prefer-offline",
    join(work, pack().filename),
    "@opencode/plugin@2.6.7",
    "@opencode/sdk@2.6.7",
  ],
  consumerDir,
)
const installedDir = join(consumerDir, "node_modules", pkg.name)
copyFileSync(join(root, "test", "fixtures", "speak-host.mjs"), join(consumerDir, "speak-host.mjs"))

const fixtureDir = join(work, "fixture")
const assetsDir = join(fixtureDir, "assets")
mkdirSync(assetsDir, { recursive: true })
const models = [
  { role: "stt", file: "ggml-tiny-q5_1.bin", body: "synthetic stt bytes" },
  { role: "tts-model", file: "kitten_tts_nano_v0_8.onnx", body: "synthetic tts model", group: "kitten-nano-int8" },
  { role: "tts-voices", file: "voices.npz", body: "synthetic tts voices", group: "kitten-nano-int8" },
  { role: "tts-config", file: "config.json", body: "{}", group: "kitten-nano-int8" },
].map((model) => {
  const bytes = Buffer.from(model.body, "utf8")
  writeFileSync(join(assetsDir, model.file), bytes)
  return {
    role: model.role,
    name: model.role,
    file: model.file,
    url: `https://example.invalid/${model.file}`,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.byteLength,
    licence: "MIT",
    revision: "fixture",
    ...(model.group === undefined ? {} : { group: model.group }),
  }
})
const modelsFile = join(fixtureDir, "models.json")
writeFileSync(modelsFile, JSON.stringify({ version: "0.0.24-fixture", models }))

const fakeAurum = join(work, "fake-aurum.mjs")
copyFileSync(join(root, "test", "fixtures", "fake-aurum.mjs"), fakeAurum)
const normalEngine = join(fixtureDir, "aurum")
writeFileSync(
  normalEngine,
  `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "aurum 0.0.24-fixture"; exit 0; fi\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fakeAurum)} "$@"\n`,
)
chmodSync(normalEngine, 0o755)
const noOutputEngine = join(fixtureDir, "aurum-no-output")
writeFileSync(
  noOutputEngine,
  `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "aurum 0.0.24-fixture"; exit 0; fi\nif [ "$1" = "play" ]; then export FAKE_AURUM_PLAY_FAIL="No output device is available."; fi\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fakeAurum)} "$@"\n`,
)
chmodSync(noOutputEngine, 0o755)

interface HostAnswer {
  readonly ok: boolean
  readonly output?: unknown
  readonly code?: string
  readonly message?: string
}
interface StepResult {
  readonly kind: string
  readonly text?: string
  readonly planId?: string
  readonly answer?: HostAnswer
  readonly acknowledged?: boolean
  readonly answerOk?: boolean
  readonly sinkPid?: number
  readonly sinkAlive?: boolean
}
interface HostOut {
  readonly packageVersion: string
  readonly sdkVersion: string
  readonly pluginVersion: string
  readonly hostVersion: string
  readonly entry: string
  readonly asks: readonly { readonly action: string; readonly decision: string }[]
  readonly steps: readonly StepResult[]
  readonly plans: Record<string, string>
  readonly error?: string
}
interface HostConfig {
  readonly consumer: string
  readonly packageDir: string
  readonly project: string
  readonly options: Record<string, unknown>
  readonly steps: readonly unknown[]
  readonly out: string
  readonly hostLog: string
}
interface EngineEvent {
  readonly event?: string
  readonly path?: string
  readonly pid?: number
  readonly chars?: number
}

function makeRun(name: string): string {
  const dir = join(work, `run-${name}`)
  for (const sub of ["home", "data", "cache", "config", "state", "tmp", "project"]) mkdirSync(join(dir, sub), { recursive: true })
  return dir
}

function hostEnv(runDir: string, extra: Record<string, string | undefined> = {}): Record<string, string> {
  return childEnv({
    HOME: join(runDir, "home"),
    XDG_DATA_HOME: join(runDir, "data"),
    XDG_CACHE_HOME: join(runDir, "cache"),
    XDG_CONFIG_HOME: join(runDir, "config"),
    XDG_STATE_HOME: join(runDir, "state"),
    TMPDIR: join(runDir, "tmp"),
    SPEECH_MODELS_MANIFEST: modelsFile,
    FAKE_AURUM_LOG: join(runDir, "engine.log"),
    ...extra,
  })
}

function hostConfig(runDir: string, session: string, options: Record<string, unknown>, steps: readonly unknown[]): { cfg: HostConfig; path: string } {
  return {
    cfg: {
      consumer: consumerDir,
      packageDir: installedDir,
      project: join(runDir, "project"),
      options,
      steps,
      out: join(runDir, `out-${session}.json`),
      hostLog: join(runDir, `host-${session}.log`),
    },
    path: join(runDir, `config-${session}.json`),
  }
}

function readOut(path: string, result: ReturnType<typeof spawnSync>): HostOut {
  const out = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as HostOut) : undefined
  if (result.error !== undefined) throw result.error
  if (result.status !== 0 || out === undefined || out.error !== undefined) {
    throw new Error(`speak host failed (${String(result.status)}): ${String(result.stderr)} ${JSON.stringify(out)}`)
  }
  return out
}

function startHost(
  runDir: string,
  session: string,
  options: Record<string, unknown>,
  steps: readonly unknown[],
  extraEnv: Record<string, string | undefined> = {},
): { out: HostOut; engineLog: string; hostLog: string } {
  const { cfg, path } = hostConfig(runDir, session, options, steps)
  writeFileSync(path, JSON.stringify(cfg))
  const result = spawnSync(process.execPath, [join(consumerDir, "speak-host.mjs"), path], {
    cwd: cfg.project,
    env: hostEnv(runDir, extraEnv),
    encoding: "utf8",
    timeout: 90_000,
  })
  return { out: readOut(cfg.out, result), engineLog: join(runDir, "engine.log"), hostLog: cfg.hostLog }
}

function engineEvents(path: string): EngineEvent[] {
  if (!existsSync(path)) return []
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as EngineEvent)
}

const byEvent = (events: readonly EngineEvent[], name: string) => events.filter((entry) => entry.event === name)
const outputOf = (answer: HostAnswer | undefined): Record<string, unknown> => (answer?.output ?? {}) as Record<string, unknown>
const playedOutput = (answer: HostAnswer | undefined): Record<string, unknown> => {
  const outer = outputOf(answer)
  return (outer["output"] ?? {}) as Record<string, unknown>
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  )
}
const playbackTempFiles = (runDir: string) => filesUnder(join(runDir, "cache", "speech-plugin", "tmp"))

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

async function waitDead(pid: number, timeoutMs = 3_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (processAlive(pid) && Date.now() < deadline) await new Promise((tick) => setTimeout(tick, 25))
  return !processAlive(pid)
}

async function waitForFile(path: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!existsSync(path)) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${path}`)
    await new Promise((tick) => setTimeout(tick, 10))
  }
}

test(
  "T1.synthetic-fixture: installed archive loads in the real 2.6.7 SDK and speaks through the counted synthetic sink",
  () => {
    const captured: { readonly options?: Readonly<Record<string, unknown>> }[] = []
    const fixture = createFixture(
      (spec) => {
        captured.push(spec as { readonly options?: Readonly<Record<string, unknown>> })
        return syntheticProviderFixture(spec)
      },
      { options: { aurumPath: normalEngine, assetsDir } },
    )
    expect(isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(fixture.plugin).toBe("speech")
    expect(fixture.accounts).toEqual([])
    expect(fixture.expectedEffects).toEqual({})
    expect(captured[0]?.options).toEqual({ aurumPath: normalEngine, assetsDir })
    const text = fixture.inputs["plan_speak"]?.["text"]
    expect(typeof text).toBe("string")
    if (typeof text !== "string") return

    expect(packedEntryHash()).toBe(sha256(readFileSync(join(root, "dist", "index.js"))))
    expect(sha256(readFileSync(join(installedDir, "dist", "index.js")))).toBe(packedEntryHash())

    const runDir = makeRun("synthetic")
    const { out, engineLog } = startHost(runDir, "one", { access: "all", aurumPath: normalEngine, assetsDir }, [
      { kind: "status" },
      { kind: "plan", name: "ready", text },
      { kind: "speak", planId: "ready" },
    ])
    expect(out.packageVersion).toBe(pkg.version)
    expect(out.sdkVersion).toBe("2.6.7")
    expect(out.pluginVersion).toBe("2.6.7")
    expect(out.hostVersion).toBe("2.6.7")
    const [status, plan, speak] = out.steps
    expect(status?.answer?.ok).toBe(true)
    expect(outputOf(status?.answer)).toMatchObject({
      name: "speech",
      version: pkg.version,
      state: "ready",
      accounts: [],
      host: { range: "2.6.7", tested: [] },
    })
    expect(plan?.answer?.ok).toBe(true)
    expect(outputOf(plan?.answer)).toMatchObject({
      method: "speak",
      output: { text, voice: "Luna" },
      changes: [`Read ${text.length} characters aloud on this machine.`],
      trust: "untrusted",
    })
    expect(typeof out.plans["ready"]).toBe("string")
    expect(speak?.answer?.ok).toBe(true)
    expect(outputOf(speak?.answer)).toEqual({
      output: { text, voice: "Luna", played: true, seconds: 1.2 },
      trust: "untrusted",
    })
    const events = engineEvents(engineLog)
    expect(byEvent(events, "play")).toHaveLength(1)
    expect(byEvent(events, "synthesize")).toHaveLength(1)
    expect(byEvent(events, "synthesize")[0]?.chars).toBe(text.length)
    expect(playbackTempFiles(runDir)).toEqual([])
  },
  120_000,
)

test(
  "a missing engine refuses the preview before planning with the install step and no sink request",
  () => {
    const runDir = makeRun("no-engine")
    const { out, engineLog } = startHost(runDir, "one", { access: "all" }, [
      { kind: "status" },
      { kind: "plan", name: "missing", text: "synthetic missing" },
    ])
    const [status, plan] = out.steps
    expect(status?.answer?.ok).toBe(true)
    expect(outputOf(status?.answer)["state"]).toBe("error")
    expect(String(outputOf(status?.answer)["nextStep"])).toContain("/speech-install")
    expect(plan?.answer).toMatchObject({ ok: false, code: "UNAVAILABLE" })
    expect(String(plan?.answer?.message)).toContain("/speech-install")
    expect(out.plans).toEqual({})
    expect(engineEvents(engineLog)).toEqual([])
  },
  120_000,
)

test(
  "an unavailable output device fails the commit explicitly, consumes the plan and leaves no playback",
  async () => {
    const runDir = makeRun("no-output")
    const { out, engineLog } = startHost(runDir, "one", { access: "all", aurumPath: noOutputEngine, assetsDir }, [
      { kind: "plan", name: "no-output", text: "synthetic output" },
      { kind: "speak", planId: "no-output" },
      { kind: "speak", planId: "no-output" },
    ])
    const [plan, failed, repeated] = out.steps
    expect(plan?.answer?.ok).toBe(true)
    expect(failed?.answer).toMatchObject({ ok: false, code: "UNAVAILABLE" })
    expect(String(failed?.answer?.message)).toContain("No output device is available")
    expect(repeated?.answer).toMatchObject({ ok: false, code: "PLAN_USED" })
    const events = engineEvents(engineLog)
    const plays = byEvent(events, "play")
    expect(plays).toHaveLength(1)
    expect(plays[0]?.pid).toBeNumber()
    expect(await waitDead(plays[0]!.pid!)).toBe(true)
    expect(playbackTempFiles(runDir)).toEqual([])
  },
  120_000,
)

test(
  "T1.rpc-confirmation: ask-changes declines with zero playback and approves a fresh plan exactly once",
  () => {
    const deniedRun = makeRun("confirm-denied")
    const denied = startHost(deniedRun, "one", { access: "ask-changes", aurumPath: normalEngine, assetsDir }, [
      { kind: "plan", name: "declined", text: "synthetic declined" },
      { kind: "speak", planId: "declined", probe: "deny" },
    ])
    expect(denied.out.steps[0]?.answer?.ok).toBe(true)
    expect(denied.out.steps[1]?.answer).toMatchObject({ ok: false, code: "PERMISSION_DENIED" })
    expect(denied.out.asks).toEqual([{ action: "speech.speak", decision: "deny" }])
    expect(engineEvents(denied.engineLog)).toEqual([])

    const approvedRun = makeRun("confirm-approved")
    const approved = startHost(approvedRun, "one", { access: "ask-changes", aurumPath: normalEngine, assetsDir }, [
      { kind: "plan", name: "approved", text: "synthetic approved" },
      { kind: "speak", planId: "approved", probe: "approve" },
      { kind: "speak", planId: "approved", probe: "approve" },
    ])
    expect(approved.out.asks).toEqual([
      { action: "speech.speak", decision: "approve" },
      { action: "speech.speak", decision: "approve" },
    ])
    expect(approved.out.steps[1]?.answer?.ok).toBe(true)
    expect(approved.out.steps[2]?.answer?.ok).toBe(true)
    expect(approved.out.steps[2]?.answer?.output).toEqual(approved.out.steps[1]?.answer?.output)
    expect(playedOutput(approved.out.steps[1]?.answer)).toMatchObject({ text: "synthetic approved", played: true })
    const events = engineEvents(approved.engineLog)
    expect(byEvent(events, "play")).toHaveLength(1)
    expect(byEvent(events, "synthesize")).toHaveLength(1)
    expect(playbackTempFiles(approvedRun)).toEqual([])
  },
  120_000,
)

test(
  "T1.replay-safe: a successful playback with its acknowledgement discarded replays without a second reading",
  async () => {
    const runDir = makeRun("lost-ack")
    const { out, engineLog } = startHost(runDir, "one", { access: "ask-changes", aurumPath: normalEngine, assetsDir }, [
      { kind: "plan", name: "lost", text: "synthetic lost" },
      { kind: "speak_discard_ack", planId: "lost", probe: "approve" },
      { kind: "speak", planId: "lost", probe: "approve" },
    ])
    expect(out.steps[0]?.answer?.ok).toBe(true)
    expect(out.steps[1]).toMatchObject({ kind: "speak_discard_ack", acknowledged: false, answerOk: true })
    expect(out.steps[1]?.answer).toBeUndefined()
    expect(out.steps[2]?.answer?.ok).toBe(true)
    expect(outputOf(out.steps[2]?.answer)).toEqual({
      output: { text: "synthetic lost", voice: "Luna", played: true, seconds: 1.2 },
      trust: "untrusted",
    })
    const events = engineEvents(engineLog)
    expect(byEvent(events, "play")).toHaveLength(1)
    expect(byEvent(events, "play-exit")).toHaveLength(1)
    expect(byEvent(events, "play-sigterm")).toEqual([])
    expect(byEvent(events, "synthesize")).toHaveLength(1)
    expect(await waitDead(byEvent(events, "play")[0]!.pid!)).toBe(true)
    expect(playbackTempFiles(runDir)).toEqual([])
  },
  120_000,
)

test(
  "T1.replay-safe: a restart replays a known completion without a second reading and plays a fresh plan",
  () => {
    const runDir = makeRun("restart-known")
    const first = startHost(runDir, "one", { access: "ask-changes", aurumPath: normalEngine, assetsDir }, [
      { kind: "plan", name: "known", text: "synthetic known" },
      { kind: "speak", planId: "known", probe: "approve" },
    ])
    expect(first.out.steps[1]?.answer?.ok).toBe(true)
    const firstOutput = first.out.steps[1]?.answer?.output
    const knownPlanId = first.out.plans["known"]!
    expect(typeof knownPlanId).toBe("string")
    expect(byEvent(engineEvents(first.engineLog), "play")).toHaveLength(1)

    const restarted = startHost(runDir, "two", { access: "ask-changes", aurumPath: normalEngine, assetsDir }, [
      { kind: "speak", planId: knownPlanId, probe: "approve" },
      { kind: "plan", name: "fresh", text: "synthetic known" },
      { kind: "speak", planId: "fresh", probe: "approve" },
    ])
    expect(restarted.out.steps[0]?.answer?.ok).toBe(true)
    expect(restarted.out.steps[0]?.answer?.output).toEqual(firstOutput)
    expect(restarted.out.steps[1]?.answer?.ok).toBe(true)
    expect(restarted.out.plans["fresh"]).not.toBe(knownPlanId)
    expect(restarted.out.steps[2]?.answer?.ok).toBe(true)
    expect(playedOutput(restarted.out.steps[2]?.answer)).toMatchObject({ text: "synthetic known", played: true })
    const events = engineEvents(restarted.engineLog)
    expect(byEvent(events, "play")).toHaveLength(2)
    expect(byEvent(events, "synthesize")).toHaveLength(2)
    expect(playbackTempFiles(runDir)).toEqual([])
  },
  120_000,
)

test(
  "T1.replay-safe: after a crash mid-playback a restart refuses the uncertain plan and plays only a fresh request",
  async () => {
    const runDir = makeRun("restart-unknown")
    const readyFile = join(runDir, "play-ready")
    const holdFile = join(runDir, "play-hold")
    writeFileSync(holdFile, "1")
    const { cfg, path } = hostConfig(runDir, "one", { access: "ask-changes", aurumPath: normalEngine, assetsDir }, [
      { kind: "plan", name: "unknown", text: "synthetic unknown" },
      { kind: "speak_crash", planId: "unknown", probe: "approve", readyFile },
    ])
    writeFileSync(path, JSON.stringify(cfg))
    const child = spawn(process.execPath, [join(consumerDir, "speak-host.mjs"), path], {
      cwd: cfg.project,
      env: hostEnv(runDir, {
        FAKE_AURUM_PLAY_READY: readyFile,
        FAKE_AURUM_PLAY_HOLD_FILE: holdFile,
        FAKE_AURUM_PLAY_MS: "30000",
      }),
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    })
    child.stderr?.resume()
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) => {
      child.once("exit", (code, signal) => done({ code, signal }))
    })
    try {
      await waitForFile(readyFile)
      const crashed = JSON.parse(readFileSync(cfg.out, "utf8")) as HostOut
      const unknownPlanId = crashed.plans["unknown"]
      expect(typeof unknownPlanId).toBe("string")
      expect(crashed.steps.some((step) => step.kind === "speak")).toBe(false)
      process.kill(-child.pid!, "SIGKILL")
      const killed = await exited
      expect(killed.signal).toBe("SIGKILL")
      const crashEvents = engineEvents(join(runDir, "engine.log"))
      const firstPlays = byEvent(crashEvents, "play")
      expect(firstPlays).toHaveLength(1)
      expect(firstPlays[0]?.pid).toBeNumber()
      expect(await waitDead(firstPlays[0]!.pid!)).toBe(true)

      const restarted = startHost(runDir, "two", { access: "ask-changes", aurumPath: normalEngine, assetsDir }, [
        { kind: "speak", planId: unknownPlanId, probe: "approve" },
        { kind: "plan", name: "fresh", text: "synthetic unknown" },
        { kind: "speak", planId: "fresh", probe: "approve" },
      ])
      expect(restarted.out.steps[0]?.answer).toMatchObject({ ok: false, code: "PLAN_USED" })
      expect(String(restarted.out.steps[0]?.answer?.message)).toContain("uncertain outcome")
      expect(String(restarted.out.steps[0]?.answer?.message)).toContain("Reconcile the outcome from the provider")
      expect(String(restarted.out.steps[0]?.answer?.message)).toContain("Do not retry automatically")
      expect(restarted.out.steps[1]?.answer?.ok).toBe(true)
      expect(restarted.out.plans["fresh"]).not.toBe(unknownPlanId)
      expect(restarted.out.steps[2]?.answer?.ok).toBe(true)
      expect(playedOutput(restarted.out.steps[2]?.answer)).toMatchObject({ text: "synthetic unknown", played: true })
      const events = engineEvents(restarted.engineLog)
      expect(byEvent(events, "play")).toHaveLength(2)
      expect(playbackTempFiles(runDir)).toEqual([])
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          process.kill(-child.pid!, "SIGKILL")
        } catch {
          // The process group already exited.
        }
        await exited.catch(() => undefined)
      }
    }
  },
  120_000,
)

test(
  "cancelling a commit during playback stops the sink, releases the file and leaves no running playback",
  async () => {
    const runDir = makeRun("cancel")
    const readyFile = join(runDir, "play-ready")
    const holdFile = join(runDir, "play-hold")
    writeFileSync(holdFile, "1")
    const { out, engineLog } = startHost(
      runDir,
      "one",
      { access: "ask-changes", aurumPath: normalEngine, assetsDir },
      [
        { kind: "plan", name: "cancel", text: "synthetic cancel" },
        { kind: "speak_abort", planId: "cancel", probe: "approve", readyFile, settleMs: 500 },
      ],
      { FAKE_AURUM_PLAY_READY: readyFile, FAKE_AURUM_PLAY_HOLD_FILE: holdFile, FAKE_AURUM_PLAY_MS: "30000" },
    )
    expect(out.steps[0]?.answer?.ok).toBe(true)
    const aborted = out.steps[1]
    expect(aborted?.answer?.ok).toBe(false)
    expect(aborted?.sinkPid).toBeNumber()
    expect(aborted?.sinkAlive).toBe(false)
    const events = engineEvents(engineLog)
    expect(byEvent(events, "play")).toHaveLength(1)
    expect(byEvent(events, "play-exit")).toHaveLength(1)
    expect(await waitDead(aborted!.sinkPid!)).toBe(true)
    expect(playbackTempFiles(runDir)).toEqual([])
  },
  120_000,
)
