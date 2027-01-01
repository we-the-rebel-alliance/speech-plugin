// Model-free embedded OpenCode 2.6.7 host proof for the programmatic Speech synthetic fixture.
//
// The plugin package copy is byte-checked against the built `dist/index.js`, loaded through the installed
// `@opencode/plugin` entry and driven through the real SDK host with a non-audible synthetic engine script and
// synthetic model fixtures. Queue activation uses `resume: false` and propagates activation errors, so no model turn
// starts. The test proves the fixture's plan input drives the real callbacks, malformed and extra arguments are
// refused before any engine attempt, a denied ask refuses with zero effects, an approved ask runs once with the exact
// result, exact ordered engine attempts at entry and complete resulting local state, and replaying the completed
// planId returns the same answer with zero second attempts and unchanged local state. It also checks the complete
// independent status and doctor answers with wrong-answer controls.
import "./isolate.js"
import { afterAll, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { OpenCode } from "@opencode/sdk"
import { load, resolve } from "@opencode/plugin/host"
import {
  isTrustedSyntheticFixture,
  type SyntheticAsk,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { SPEECH_ASK_RESOURCES, createFixture } from "../conformance/synthetic-fixture.js"

const root = fileURLToPath(new URL("../..", import.meta.url))
const fakeAurum = join(root, "test", "fixtures", "fake-aurum.mjs")
const work = mkdtempSync(join(process.cwd(), "speech-fixture-host-"))
afterAll(() => rmSync(work, { recursive: true, force: true }))

class CheckFailure extends Error {}

interface SeparateContract {
  readonly syntheticProviderFixture: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture
  readonly isTrustedSyntheticFixture: (value: unknown) => boolean
}

async function loadObservedSeparateContract(): Promise<{
  readonly contract: SeparateContract
  readonly observeSpec: (fixture: unknown) => SyntheticProviderFixtureSpec | undefined
}> {
  const sourceDist = dirname(fileURLToPath(import.meta.resolve("@we-the-rebel-alliance/plugin-contract/conformance")))
  const directory = join(work, "contract")
  cpSync(sourceDist, directory, { recursive: true })
  const chunks = join(directory, "chunks")
  const entries = readdirSync(chunks)
    .filter((file) => file.endsWith(".js"))
    .map((file) => join(chunks, file))
    .filter((file) => readFileSync(file, "utf8").includes("function serializeSyntheticFixture("))
  expect(entries.length).toBe(1)
  const entry = entries[0]
  if (entry === undefined) throw new Error("the pinned contract exposes one synthetic fixture chunk")
  appendFileSync(entry, "\nexport { syntheticFixtureSpec as observeFixtureSpec };\n")
  const contract = (await import(pathToFileURL(join(directory, "conformance.js")).href)) as SeparateContract
  const observer = (await import(pathToFileURL(entry).href)) as {
    readonly observeFixtureSpec: (fixture: unknown) => SyntheticProviderFixtureSpec | undefined
  }
  return { contract, observeSpec: observer.observeFixtureSpec }
}

const sha256Bytes = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex")
const sha256 = (path: string): string => sha256Bytes(readFileSync(path))
const packageDir = join(work, "package")
const project = join(work, "project")
const assetsDir = join(work, "assets")
const engine = join(work, "aurum")
const engineLog = join(work, "engine.log")
const cacheRoot = join(process.env.XDG_CACHE_HOME ?? join(process.env.HOME ?? "", ".cache"), "speech-plugin")

const modelSpecs = [
  { role: "stt", file: "ggml-tiny-q5_1.bin", body: "synthetic stt bytes" },
  { role: "tts-model", file: "kitten_tts_nano_v0_8.onnx", body: "synthetic tts model", group: "kitten-nano-int8" },
  { role: "tts-voices", file: "voices.npz", body: "synthetic tts voices", group: "kitten-nano-int8" },
  { role: "tts-config", file: "config.json", body: "{}", group: "kitten-nano-int8" },
] as const

mkdirSync(join(packageDir, "dist"), { recursive: true })
mkdirSync(join(packageDir, "manifest"), { recursive: true })
mkdirSync(assetsDir, { recursive: true })
mkdirSync(project, { recursive: true })
symlinkSync(join(root, "node_modules"), join(packageDir, "node_modules"), "dir")
copyFileSync(join(root, "package.json"), join(packageDir, "package.json"))
copyFileSync(join(root, "presentation.v1.json"), join(packageDir, "presentation.v1.json"))
copyFileSync(join(root, "dist", "index.js"), join(packageDir, "dist", "index.js"))
copyFileSync(join(root, "dist", "tui.js"), join(packageDir, "dist", "tui.js"))
copyFileSync(join(root, "manifest", "aurum.json"), join(packageDir, "manifest", "aurum.json"))
cpSync(join(root, "skills"), join(packageDir, "skills"), { recursive: true })
cpSync(join(root, "assets"), join(packageDir, "assets"), { recursive: true })

const models = modelSpecs.map((model) => {
  const bytes = Buffer.from(model.body, "utf8")
  writeFileSync(join(assetsDir, model.file), bytes)
  return {
    role: model.role,
    name: model.role,
    file: model.file,
    url: `https://example.invalid/${model.file}`,
    sha256: sha256Bytes(bytes),
    bytes: bytes.byteLength,
    licence: "MIT",
    revision: "fixture",
    ...("group" in model ? { group: model.group } : {}),
  }
})
writeFileSync(join(packageDir, "manifest", "models.json"), JSON.stringify({ version: "0.0.24-fixture", models }))

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`
writeFileSync(engine, `#!/bin/sh\nFAKE_AURUM_LOG=${quote(engineLog)} exec ${quote(process.execPath)} ${quote(fakeAurum)} "$@"\n`)
chmodSync(engine, 0o700)

interface HostAnswer {
  readonly ok: boolean
  readonly output?: unknown
  readonly code?: string
  readonly message?: string
  readonly next?: string
}

interface Host {
  readonly sessions: {
    create(input: Record<string, unknown>): Promise<{ readonly id: string }>
    prompt(input: Record<string, unknown>): Promise<unknown>
  }
  readonly plugin: {
    list(input: Record<string, unknown>): Promise<{ readonly data: readonly { readonly id?: string }[] }>
  }
  readonly permission: {
    list(input: Record<string, unknown>): Promise<unknown>
    reply(input: Record<string, unknown>): Promise<unknown>
  }
  readonly rpc: {
    call(input: Record<string, unknown>, options?: Record<string, unknown>): Promise<{ readonly output?: unknown }>
  }
  close(): Promise<void>
}

function rawEngineEvents(): readonly Record<string, unknown>[] {
  if (!existsSync(engineLog)) return []
  return readFileSync(engineLog, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

const byEvent = (events: readonly Record<string, unknown>[], name: string) => events.filter((entry) => entry["event"] === name)

function normalizeValue(value: unknown, tempPath: string): unknown {
  if (typeof value === "string") return value.split(tempPath).join("<TEMP_WAV>")
  if (Array.isArray(value)) return value.map((entry) => normalizeValue(entry, tempPath))
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, normalizeValue(entry, tempPath)]))
  }
  return value
}

function normalizedEngineEvents(events: readonly Record<string, unknown>[], tempPath?: string): readonly Record<string, unknown>[] {
  return events.map((event) => {
    const { at: _at, pid: _pid, ...rest } = event
    return tempPath === undefined ? rest : (normalizeValue(rest, tempPath) as Record<string, unknown>)
  })
}

function normalizeCachePath(relative: string): string {
  return relative
    .replace(/^tmp\/\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/, "tmp/<TEMP_DIR>")
    .replace(/\/speech-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.wav$/, "/<TEMP_WAV>")
}

function snapshotTree(directory: string, normalize: boolean): readonly string[] {
  if (!existsSync(directory)) return []
  const rows: string[] = []
  const walk = (current: string, relative: string): void => {
    const entries = readdirSync(current, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      const rawRelative = relative === "" ? entry.name : `${relative}/${entry.name}`
      const shown = normalize ? normalizeCachePath(rawRelative) : rawRelative
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        rows.push(`${shown}/`)
        walk(full, rawRelative)
      } else if (entry.isFile()) {
        const bytes = readFileSync(full)
        rows.push(`${shown}:${bytes.byteLength}:${sha256Bytes(bytes)}`)
      } else {
        rows.push(`${shown}:other`)
      }
    }
  }
  walk(directory, "")
  return rows
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`
}

function exactAnswerProblem(actual: unknown, expected: unknown, path = "answer"): string | undefined {
  if (canonical(actual) === canonical(expected)) return undefined
  const actualRecord = typeof actual === "object" && actual !== null && !Array.isArray(actual) ? (actual as Record<string, unknown>) : undefined
  const expectedRecord = typeof expected === "object" && expected !== null && !Array.isArray(expected) ? (expected as Record<string, unknown>) : undefined
  if (actualRecord === undefined || expectedRecord === undefined) return `${path} differs`
  const keys = new Set([...Object.keys(actualRecord), ...Object.keys(expectedRecord)])
  for (const key of [...keys].sort()) {
    if (!Object.hasOwn(actualRecord, key)) return `${path}.${key} is missing`
    if (!Object.hasOwn(expectedRecord, key)) return `${path}.${key} is an unexpected field`
    const nested = exactAnswerProblem(actualRecord[key], expectedRecord[key], `${path}.${key}`)
    if (nested !== undefined) return nested
  }
  return `${path} differs`
}

function assertExactAnswer(actual: unknown, expected: unknown, label: string): void {
  const problem = exactAnswerProblem(actual, expected)
  if (problem !== undefined) {
    throw new Error(`${label}: ${problem}\nactual: ${canonical(actual)}\nexpected: ${canonical(expected)}`)
  }
}

function exactTraceProblem(actual: readonly unknown[], expected: readonly unknown[]): string | undefined {
  return canonical(actual) === canonical(expected) ? undefined : "trace differs"
}

function concurrentReadTraceProblem(
  actual: readonly Record<string, unknown>[],
  versionEntry: Record<string, unknown>,
  versionEvent: Record<string, unknown>,
  doctorEntry: Record<string, unknown>,
  doctorEvent: Record<string, unknown>,
): string | undefined {
  const expected = [versionEntry, versionEvent, doctorEntry, doctorEvent]
  if (actual.length !== expected.length) return `expected ${expected.length} read probe events, got ${actual.length}`
  if (canonical(actual.map(canonical).sort()) !== canonical(expected.map(canonical).sort())) {
    return "read probe payloads differ from the exact version and doctor attempts"
  }
  const at = (event: Record<string, unknown>): number => actual.findIndex((entry) => canonical(entry) === canonical(event))
  if (at(versionEntry) >= at(versionEvent)) return "version exit event was not after its entry"
  if (at(doctorEntry) >= at(doctorEvent)) return "doctor event was not after its entry"
  return undefined
}

const bodyHash = (body: string): string => {
  const bytes = Buffer.from(body, "utf8")
  return `${bytes.byteLength}:${sha256Bytes(bytes)}`
}
const cacheFile = (relative: string, body: string): string => `${relative}:${bodyHash(body)}`
const expectedAssets = snapshotTree(assetsDir, false)
expect(expectedAssets).toEqual([
  cacheFile("config.json", "{}"),
  cacheFile("ggml-tiny-q5_1.bin", "synthetic stt bytes"),
  cacheFile("kitten_tts_nano_v0_8.onnx", "synthetic tts model"),
  cacheFile("voices.npz", "synthetic tts voices"),
])
const expectedCacheAfterApproval = [
  "engine/",
  "engine/models/",
  cacheFile("engine/models/ggml-tiny-q5_1.bin", "synthetic stt bytes"),
  "engine/tts/",
  "engine/tts/kitten-nano-int8/",
  cacheFile("engine/tts/kitten-nano-int8/config.json", "{}"),
  cacheFile("engine/tts/kitten-nano-int8/kitten_tts_nano_v0_8.onnx", "synthetic tts model"),
  cacheFile("engine/tts/kitten-nano-int8/voices.npz", "synthetic tts voices"),
  "tmp/",
  "tmp/<TEMP_DIR>/",
]
const expectedCacheAfterClose = expectedCacheAfterApproval.filter((entry) => entry !== "tmp/<TEMP_DIR>/")

test(
  "the fixture drives malformed refusal, declined ask, approved playback and replay with exact engine attempts and complete local state",
  async () => {
    // The copied entry is byte-for-byte the built bundle the host loads.
    expect(sha256(join(packageDir, "dist", "index.js"))).toBe(sha256(join(root, "dist", "index.js")))
    expect(sha256(join(packageDir, "dist", "tui.js"))).toBe(sha256(join(root, "dist", "tui.js")))
    expect(snapshotTree(cacheRoot, true)).toEqual([])
    expect(expectedAssets).toEqual(snapshotTree(assetsDir, false))

    const fixtureOptions = { aurumPath: engine, assetsDir }
    const separate = await loadObservedSeparateContract()
    const fixture = createFixture(separate.contract.syntheticProviderFixture, { options: fixtureOptions })
    expect(separate.contract.isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(isTrustedSyntheticFixture(fixture)).toBe(false)
    expect(fixture.plugin).toBe("speech")
    expect(fixture.accounts).toEqual([])
    expect(fixture.expectedEffects).toEqual({})
    const injectedSpec = separate.observeSpec(fixture)
    expect(injectedSpec).toBeDefined()
    if (injectedSpec === undefined) throw new Error("the isolated observer did not expose the injected fixture spec")
    expect(injectedSpec.plugin).toBe("speech")
    expect(typeof injectedSpec.answerAsk).toBe("function")
    expect(typeof (injectedSpec as unknown as { readonly fetch?: unknown }).fetch).toBe("function")
    if (typeof injectedSpec.answerAsk !== "function") throw new Error("the fixture injected no permission answer callback")
    const injectedAnswerAsk = injectedSpec.answerAsk as (ask: SyntheticAsk) => "approve" | "deny"
    const planText = fixture.inputs["plan_speak"]?.["text"]
    expect(typeof planText).toBe("string")
    if (typeof planText !== "string") return
    const expectedEngineCacheDir = join(cacheRoot, "engine")
    const expectedSidecarArgs = [
      "converse",
      "--stdio",
      "--local-only",
      "--model",
      "tiny-q5_1",
      "--language",
      "auto",
      "--voice",
      "Luna",
      "--preload",
      "--cache-dir",
      expectedEngineCacheDir,
    ]
    const expectedApprovalEvents = [
      { event: "entry", argv: ["--version"] },
      { event: "version", argv: ["--version"] },
      { event: "entry", argv: expectedSidecarArgs },
      { event: "converse-args", args: expectedSidecarArgs },
      { event: "ready-event" },
      { event: "sidecar-entry", line: JSON.stringify({ v: 1, type: "synthesize", text: planText, path: "<TEMP_WAV>" }) },
      {
        event: "synthesize",
        path: "<TEMP_WAV>",
        text: planText,
        chars: planText.length,
        command: { v: 1, type: "synthesize", text: planText, path: "<TEMP_WAV>" },
        argv: expectedSidecarArgs,
        voice: "Luna",
        sttModel: "tiny-q5_1",
        language: "auto",
        cacheDir: expectedEngineCacheDir,
      },
      { event: "synthesized-event", path: "<TEMP_WAV>", text: planText, argv: expectedSidecarArgs },
      { event: "entry", argv: ["play", "<TEMP_WAV>"] },
      { event: "play", path: "<TEMP_WAV>", argv: ["play", "<TEMP_WAV>"] },
      { event: "play-ready", path: "<TEMP_WAV>", argv: ["play", "<TEMP_WAV>"] },
      { event: "play-exit", path: "<TEMP_WAV>", argv: ["play", "<TEMP_WAV>"] },
    ]

    const entry = resolve({ directory: packageDir }).server
    expect(entry).toBeDefined()
    if (entry === undefined) throw new Error("the package copy has no server entry")
    const loaded = (await load(entry)) as { readonly default?: { readonly id: string; setup(context: unknown): unknown } }
    const installed = loaded.default
    expect(installed?.id).toBe("speech")
    if (installed === undefined) return
    const options = { access: "ask-changes", ...fixtureOptions }
    const definition = {
      id: installed.id,
      async setup(context: unknown) {
        const proxy = new Proxy(context as Record<PropertyKey, unknown>, {
          get(target, property, receiver) {
            if (property === "options") return options
            return Reflect.get(target, property, receiver)
          },
        })
        return await installed.setup(proxy)
      },
    }

    // The isolated environment holds no provider credential, and queue activation with resume:false starts no model turn.
    expect(Object.keys(process.env).filter((key) => /(?:API_KEY|OPENAI|ANTHROPIC|GEMINI|TOKEN|SECRET)/i.test(key))).toEqual([])
    const host = (await OpenCode.create({
      plugins: [definition],
      config: { directory: project },
      app: { name: "opencode", version: "2.6.7" },
      log: { level: "error", emit: () => undefined },
    })) as unknown as Host
    let tempPath: string | undefined
    let baselineCount = 0
    let baselineEvents: readonly Record<string, unknown>[] = []
    const seenPids = new Set<number>()
    try {
      const session = await host.sessions.create({ location: { directory: project }, agent: "build", permissions: [] })
      await host.sessions.prompt({ sessionID: session.id, text: "activate the speech fixture host", delivery: "queue", resume: false })
      const deadline = Date.now() + 20_000
      let active = false
      while (Date.now() < deadline) {
        const list = await host.plugin.list({ location: { directory: project } })
        if (list.data.some((plugin) => plugin.id === "speech")) {
          active = true
          break
        }
        await new Promise((done) => setTimeout(done, 25))
      }
      expect(active).toBe(true)
      if (!active) throw new Error("the speech fixture host did not activate")

      const asked: { readonly action: string; readonly resources: readonly string[]; readonly decision: string }[] = []
      const preReplySnapshots: { readonly label: string; readonly state: string }[] = []
      const rpcTraces: { readonly method: string; readonly probe?: "deny" | "approve" | undefined; readonly ok: boolean; readonly events: readonly Record<string, unknown>[] }[] = []
      const snapshotLocal = (): string =>
        canonical({
          events: normalizedEngineEvents(rawEngineEvents(), tempPath),
          cache: snapshotTree(cacheRoot, true),
          assets: snapshotTree(assetsDir, false),
          fixtureState: fixture.state,
          fixtureEffects: fixture.expectedEffects,
        })
      async function withAsks(
        probe: "deny" | "approve" | undefined,
        action: () => Promise<unknown>,
        beforeReply?: () => void,
      ): Promise<unknown> {
        if (probe === undefined) return await action()
        let done = false
        const seen = new Set<string>()
        let loopError: unknown
        let failLoop!: (error: unknown) => void
        const failed = new Promise<{ readonly error: unknown }>((resolveFailure) => {
          failLoop = (error) => resolveFailure({ error })
        })
        const loop = (async () => {
          try {
            while (!done) {
              const listed = await host.permission.list({ sessionID: session.id })
              const rows = Array.isArray(listed) ? listed : Array.isArray((listed as { data?: unknown } | undefined)?.data) ? (listed as { data: unknown[] }).data : []
              for (const raw of rows) {
                const request = raw as { id?: unknown; action?: unknown; resources?: unknown }
                if (typeof request.id !== "string" || seen.has(request.id)) continue
                seen.add(request.id)
                const actionName = typeof request.action === "string" ? request.action : ""
                const resources = request.resources
                // The real callback injected into the frozen spec decides every fresh ask before dispatch.
                const decision = injectedAnswerAsk({ action: actionName, resources, probe: probe === "deny" ? "refusal" : "approval" } as never)
                beforeReply?.()
                await host.permission.reply({
                  sessionID: session.id,
                  requestID: request.id,
                  decision: decision === "approve" ? "once" : "reject",
                  ...(decision === "approve" ? {} : { message: "The synthetic fixture declined this ask." }),
                })
                asked.push({ action: actionName, resources: resources as readonly string[], decision })
              }
              if (!done) await new Promise((tick) => setTimeout(tick, 5))
            }
          } catch (error) {
            loopError = error
            failLoop(error)
          }
        })()
        let outcome: { readonly kind: "value"; readonly value: unknown } | { readonly kind: "error"; readonly error: unknown }
        try {
          outcome = await Promise.race([
            action().then(
              (value) => ({ kind: "value" as const, value }),
              (error) => ({ kind: "error" as const, error }),
            ),
            failed.then(({ error }) => ({ kind: "error" as const, error })),
          ])
        } finally {
          done = true
          await loop
        }
        if (loopError !== undefined) throw loopError
        if (outcome.kind === "error") throw outcome.error
        return outcome.value
      }

      async function call(method: string, input: unknown, probe?: "deny" | "approve"): Promise<HostAnswer> {
        const traceStart = rawEngineEvents().length
        try {
          const baseline = snapshotLocal()
          const answer = await withAsks(
            probe,
            () =>
              host.rpc.call(
                { rpcID: "speech", method, input: { sessionID: session.id, input }, location: { directory: project } },
                undefined,
              ),
            probe === undefined
              ? undefined
              : () => {
                  const current = snapshotLocal()
                  preReplySnapshots.push({ label: method, state: current })
                  if (current !== baseline) {
                    throw new CheckFailure(`${method}: engine attempt or local state changed before the permission reply\nbefore=${baseline}\nafter=${current}`)
                  }
                },
          )
          rpcTraces.push({ method, probe, ok: true, events: rawEngineEvents().slice(traceStart) })
          return { ok: true, output: (answer as { readonly output?: unknown })?.output }
        } catch (cause) {
          if (cause instanceof CheckFailure) throw cause
          rpcTraces.push({ method, probe, ok: false, events: rawEngineEvents().slice(traceStart) })
          const held = cause as {
            readonly code?: unknown
            readonly type?: unknown
            readonly message?: unknown
            readonly data?: { readonly code?: unknown; readonly next?: unknown }
          }
          const data = typeof held?.data === "object" && held.data !== null ? held.data : undefined
          const next = typeof data?.next === "string" ? data.next : undefined
          return {
            ok: false,
            code: typeof data?.code === "string" ? data.code : typeof held?.code === "string" ? held.code : typeof held?.type === "string" ? held.type : "UNAVAILABLE",
            message: typeof held?.message === "string" ? held.message : String(cause),
            ...(next === undefined ? {} : { next }),
          }
        }
      }

      const expectedStatus = {
        name: "speech",
        version: "0.0.9",
        host: {
          version: "2.6.7",
          range: "2.6.7",
          tested: [],
          note: "OpenCode 2.6.7 is the supported target for speech, and has not been recorded as tested yet.",
        },
        state: "ready",
        accounts: [],
        unguardedAgents: [],
        nextStep: null,
      }
      const expectedDoctor = {
        name: "speech",
        version: "0.0.9",
        host: { version: "2.6.7", range: "2.6.7", tested: false },
        state: "ready",
        engine: {
          installed: true,
          version: "0.0.24",
          path: engine,
          verified: false,
          compatible: true,
          platform: `${process.platform}-${process.arch}`,
          source: "option",
          error: null,
        },
        models: {
          version: "0.0.24-fixture",
          stt: {
            name: "stt",
            bytes: Buffer.byteLength("synthetic stt bytes", "utf8"),
            licence: "MIT",
            state: "pre-seeded",
            path: join(assetsDir, "ggml-tiny-q5_1.bin"),
          },
          tts: {
            name: "tts-model",
            bytes: Buffer.byteLength("synthetic tts model", "utf8"),
            licence: "MIT",
            state: "pre-seeded",
            path: join(assetsDir, "kitten_tts_nano_v0_8.onnx"),
          },
        },
        microphone: { permission: "authorized", input: "Fixture Microphone", output: "Fixture Speakers" },
        dictation: { keybind: process.platform === "darwin" ? "ctrl+shift+space" : "ctrl+space", submit: "send" },
        access: "ask-changes",
        tools: { registered: 4, readable: 3 },
        privacy: { audioLeavesMachine: false, keepRecordings: false, transcriptHistory: false },
        unguardedAgents: [],
        nextStep: null,
        problems: [],
      }

      const status = await call("status", fixture.inputs["status"] ?? {})
      expect(status.ok, JSON.stringify(status)).toBe(true)
      assertExactAnswer(status.output, expectedStatus, "complete status answer")
      const doctor = await call("doctor", fixture.inputs["doctor"] ?? {})
      expect(doctor.ok, JSON.stringify(doctor)).toBe(true)
      assertExactAnswer(doctor.output, expectedDoctor, "complete doctor answer")

      // Wrong-answer controls: the same exact comparator detects changed values, extra fields and wrong nesting.
      expect(exactAnswerProblem({ ...expectedStatus, extra: true }, expectedStatus)).toContain("unexpected field")
      expect(exactAnswerProblem({ ...expectedStatus, state: "error" }, expectedStatus)).toContain("state")
      expect(exactAnswerProblem({ ...expectedDoctor, access: "all" }, expectedDoctor)).toContain("access")
      expect(exactAnswerProblem({ ...expectedDoctor, engine: { ...expectedDoctor.engine, path: "/wrong/aurum" } }, expectedDoctor)).toContain("engine.path")
      expect(exactAnswerProblem({ ...expectedDoctor, models: { ...expectedDoctor.models, tts: { ...expectedDoctor.models.tts, state: "missing" } } }, expectedDoctor)).toContain("models.tts.state")

      const expectedDoctorArgs = ["doctor", "--json", "--cache-dir", expectedEngineCacheDir]
      const versionEntry = { event: "entry", argv: ["--version"] }
      const versionEvent = { event: "version", argv: ["--version"] }
      const doctorEntry = { event: "entry", argv: expectedDoctorArgs }
      const doctorEvent = { event: "doctor", argv: expectedDoctorArgs, cacheDir: expectedEngineCacheDir }
      expect(rpcTraces.map(({ method, probe, ok }) => ({ method, probe: probe ?? null, ok }))).toEqual([
        { method: "status", probe: null, ok: true },
        { method: "doctor", probe: null, ok: true },
      ])
      const [statusTrace, doctorTrace] = rpcTraces
      if (statusTrace === undefined || doctorTrace === undefined) throw new Error("the read RPC traces were not captured")
      const statusTraceEvents = normalizedEngineEvents(statusTrace.events, tempPath)
      expect(concurrentReadTraceProblem(statusTraceEvents, versionEntry, versionEvent, doctorEntry, doctorEvent)).toBeUndefined()
      expect(exactTraceProblem(normalizedEngineEvents(doctorTrace.events, tempPath), [])).toBeUndefined()
      const readAttempts = rawEngineEvents()
      baselineCount = readAttempts.length
      baselineEvents = normalizedEngineEvents(readAttempts, tempPath)

      const expectLocalState = (label: string, expectedNewEvents: readonly Record<string, unknown>[], expectedCache: readonly string[]): void => {
        const raw = rawEngineEvents()
        expect(raw.length, `${label}: engine event count`).toBe(baselineCount + expectedNewEvents.length)
        expect(normalizedEngineEvents(raw.slice(0, baselineCount), tempPath), `${label}: prior read attempts unchanged`).toEqual(baselineEvents)
        expect(normalizedEngineEvents(raw.slice(baselineCount), tempPath), `${label}: exact ordered new engine events`).toEqual(expectedNewEvents)
        expect(snapshotTree(cacheRoot, true), `${label}: complete cache state`).toEqual(expectedCache)
        expect(snapshotTree(assetsDir, false), `${label}: assets unchanged`).toEqual(expectedAssets)
        expect(fixture.state, `${label}: fixture state`).toEqual({})
        expect(fixture.expectedEffects, `${label}: no fabricated effects`).toEqual({})
      }
      expectLocalState("initial reads", [], [])

      const malformedPlans = [
        {
          label: "account",
          input: { ...fixture.inputs["plan_speak"], account: "work" },
          expected: { ok: false, code: "rpc.invalid_input", message: 'input: Unrecognized key: "account"' },
        },
        {
          label: "extra",
          input: { ...fixture.inputs["plan_speak"], extra: true },
          expected: { ok: false, code: "rpc.invalid_input", message: 'input: Unrecognized key: "extra"' },
        },
        {
          label: "blank text",
          input: { text: "   " },
          expected: {
            ok: false,
            code: "INPUT_INVALID",
            message: "INPUT_INVALID: There is nothing to read aloud. Next step: Pass the text to speak, in the text field.",
            next: "Pass the text to speak, in the text field.",
          },
        },
        {
          label: "missing text",
          input: {},
          expected: { ok: false, code: "rpc.invalid_input", message: "input.text: Invalid input: expected string, received undefined" },
        },
      ] as const
      for (const item of malformedPlans) {
        const before = snapshotLocal()
        const refused = await call("plan_speak", item.input)
        assertExactAnswer(refused, item.expected, `malformed plan ${item.label} response`)
        expect(snapshotLocal(), `malformed plan ${item.label} per-case state`).toBe(before)
      }
      expectLocalState("malformed plans", [], [])

      const planned = await call("plan_speak", fixture.inputs["plan_speak"])
      expect(planned.ok, JSON.stringify(planned)).toBe(true)
      if (!planned.ok) return
      const planId = planned.output && typeof planned.output === "object" ? (planned.output as Record<string, unknown>)["planId"] : undefined
      expect(typeof planId).toBe("string")
      if (typeof planId !== "string") return
      expect(planId).toMatch(/^[A-Za-z0-9_-]{22}$/)
      assertExactAnswer(
        planned.output,
        {
          planId,
          method: "speak",
          output: { text: planText, voice: "Luna" },
          changes: [`Read ${planText.length} characters aloud on this machine.`],
          trust: "untrusted",
        },
        "complete plan_speak response",
      )
      expectLocalState("plan_speak", [], [])

      const declinedNext =
        "The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done."
      const expectedDecline = {
        ok: false,
        code: "PERMISSION_DENIED",
        message: `PERMISSION_DENIED: speech.speak was refused: The synthetic fixture declined this ask. Next step: ${declinedNext}`,
        next: declinedNext,
      }
      const asksBeforeDecline = asked.length
      const declined = await call("speak", { planId }, "deny")
      assertExactAnswer(declined, expectedDecline, "complete declined response")
      expect(asked.slice(asksBeforeDecline)).toEqual([{ action: "speech.speak", resources: [...SPEECH_ASK_RESOURCES], decision: "deny" }])
      expectLocalState("declined ask", [], [])

      const asksBeforeMalformedSpeak = asked.length
      const beforeMalformedSpeak = snapshotLocal()
      const malformedSpeak = await call("speak", { planId, account: "work" }, "approve")
      assertExactAnswer(malformedSpeak, { ok: false, code: "rpc.invalid_input", message: 'input: Unrecognized key: "account"' }, "malformed speak response")
      expect(asked.slice(asksBeforeMalformedSpeak)).toEqual([])
      expect(snapshotLocal(), "malformed speak per-case state").toBe(beforeMalformedSpeak)
      expectLocalState("malformed speak", [], [])

      const asksBeforeApprove = asked.length
      const approved = await call("speak", { planId }, "approve")
      expect(approved.ok, JSON.stringify(approved)).toBe(true)
      if (!approved.ok) return
      const expectedCommit = {
        output: { text: planText, voice: "Luna", played: true, seconds: 1.2 },
        trust: "untrusted",
      }
      expect(approved.output).toEqual(expectedCommit)
      expect(asked.slice(asksBeforeApprove)).toEqual([{ action: "speech.speak", resources: [...SPEECH_ASK_RESOURCES], decision: "approve" }])
      const rawAfterApprove = rawEngineEvents()
      const synthesized = byEvent(rawAfterApprove, "synthesize")
      expect(synthesized).toHaveLength(1)
      const observedTempPath = synthesized[0]?.["path"]
      expect(typeof observedTempPath).toBe("string")
      if (typeof observedTempPath !== "string") return
      tempPath = observedTempPath
      const escapedCache = cacheRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      expect(tempPath).toMatch(
        new RegExp(
          `^${escapedCache}/tmp/\\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/speech-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.wav$`,
        ),
      )
      expect(existsSync(tempPath)).toBe(false)
      for (const event of rawAfterApprove) if (typeof event["pid"] === "number") seenPids.add(event["pid"])
      expect(new Set(rawAfterApprove.map((event) => event["pid"])).size).toBe(5)
      expectLocalState("approved ask", expectedApprovalEvents, expectedCacheAfterApproval)

      const asksBeforeReplay = asked.length
      const replay = await call("speak", { planId }, "approve")
      expect(replay.ok, JSON.stringify(replay)).toBe(true)
      if (replay.ok) expect(replay.output).toEqual(expectedCommit)
      expect(asked.slice(asksBeforeReplay)).toEqual([{ action: "speech.speak", resources: [...SPEECH_ASK_RESOURCES], decision: "approve" }])
      expect(preReplySnapshots).toHaveLength(3)
      expectLocalState("replay", expectedApprovalEvents, expectedCacheAfterApproval)

      expect(rpcTraces.map(({ method, probe, ok }) => ({ method, probe: probe ?? null, ok }))).toEqual([
        { method: "status", probe: null, ok: true },
        { method: "doctor", probe: null, ok: true },
        { method: "plan_speak", probe: null, ok: false },
        { method: "plan_speak", probe: null, ok: false },
        { method: "plan_speak", probe: null, ok: false },
        { method: "plan_speak", probe: null, ok: false },
        { method: "plan_speak", probe: null, ok: true },
        { method: "speak", probe: "deny", ok: false },
        { method: "speak", probe: "approve", ok: false },
        { method: "speak", probe: "approve", ok: true },
        { method: "speak", probe: "approve", ok: true },
      ])
      const traceAt = (index: number): readonly Record<string, unknown>[] => {
        const trace = rpcTraces[index]
        if (trace === undefined) throw new Error(`missing RPC trace ${index}`)
        return normalizedEngineEvents(trace.events, tempPath)
      }
      expect(concurrentReadTraceProblem(traceAt(0), versionEntry, versionEvent, doctorEntry, doctorEvent)).toBeUndefined()
      for (const index of [1, 2, 3, 4, 5, 6, 7, 8, 10]) {
        expect(exactTraceProblem(traceAt(index), []), `RPC trace ${index} must be empty`).toBeUndefined()
      }
      expect(exactTraceProblem(traceAt(9), expectedApprovalEvents), "approved RPC trace").toBeUndefined()

      // Controls: wrong order, payload, duplicates, missing and extra events fail the same trace comparisons.
      expect(concurrentReadTraceProblem([versionEvent, versionEntry, doctorEntry, doctorEvent], versionEntry, versionEvent, doctorEntry, doctorEvent)).toBeDefined()
      expect(concurrentReadTraceProblem([versionEntry, versionEntry, versionEvent, doctorEntry, doctorEvent], versionEntry, versionEvent, doctorEntry, doctorEvent)).toBeDefined()
      expect(concurrentReadTraceProblem([{ ...versionEntry, argv: ["--version", "x"] }, versionEvent, doctorEntry, doctorEvent], versionEntry, versionEvent, doctorEntry, doctorEvent)).toBeDefined()
      expect(exactTraceProblem([...expectedApprovalEvents].reverse(), expectedApprovalEvents)).toBeDefined()
      expect(exactTraceProblem(expectedApprovalEvents.slice(0, -1), expectedApprovalEvents)).toBeDefined()
      expect(exactTraceProblem([...expectedApprovalEvents, { event: "extra" }], expectedApprovalEvents)).toBeDefined()
      expect(exactAnswerProblem({ ...expectedDecline, message: "wrong" }, expectedDecline)).toContain("message")
      expect(exactAnswerProblem({ ...expectedDecline, next: "wrong" }, expectedDecline)).toContain("next")
    } finally {
      await host.close()
    }

    expect(tempPath).toBeDefined()
    for (const pid of seenPids) expect(processAlive(pid), `engine process ${pid} teardown`).toBe(false)
    const finalNewEvents = [
      ...expectedApprovalEvents,
      { event: "sidecar-entry", line: JSON.stringify({ v: 1, type: "abort" }) },
      { event: "abort", command: { v: 1, type: "abort" } },
      { event: "sidecar-entry", line: JSON.stringify({ v: 1, type: "shutdown" }) },
      { event: "shutdown", command: { v: 1, type: "shutdown" } },
      { event: "converse-exit" },
    ]
    const finalRaw = rawEngineEvents()
    expect(normalizedEngineEvents(finalRaw.slice(0, baselineCount), tempPath), "prior read attempts unchanged after close").toEqual(baselineEvents)
    expect(normalizedEngineEvents(finalRaw.slice(baselineCount), tempPath), "complete final new engine events after close").toEqual(finalNewEvents)
    expect(snapshotTree(cacheRoot, true), "complete final cache state after close").toEqual(expectedCacheAfterClose)
    expect(snapshotTree(assetsDir, false), "assets unchanged after close").toEqual(expectedAssets)
    expect(fixture.state).toEqual({})
    expect(fixture.expectedEffects).toEqual({})
  },
  120_000,
)
