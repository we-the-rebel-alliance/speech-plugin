// Model-free embedded OpenCode 2.6.7 host proof for the programmatic Speech synthetic fixture.
//
// The plugin package copy is byte-checked against the built `dist/index.js`, loaded through the installed
// `@opencode/plugin` entry and driven through the real SDK host with a non-audible synthetic engine script and
// synthetic model fixtures. Queue activation uses `resume: false` and propagates activation errors, so no model turn
// starts. The test proves the fixture's plan input drives the real callbacks, malformed and extra arguments are
// refused before any engine attempt, a denied ask refuses with zero effects, an approved ask runs once with the exact
// result and engine attempts, and replaying the completed planId returns the same answer with zero second attempts.
import "./isolate.js"
import { afterAll, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { OpenCode } from "@opencode/sdk"
import { load, resolve } from "@opencode/plugin/host"
import { isTrustedSyntheticFixture, syntheticProviderFixture } from "@we-the-rebel-alliance/plugin-contract/conformance"
import { createFixture, speechAnswerAsk } from "../conformance/synthetic-fixture.js"

const root = fileURLToPath(new URL("../..", import.meta.url))
const fakeAurum = join(root, "test", "fixtures", "fake-aurum.mjs")
const work = mkdtempSync(join(process.cwd(), "speech-fixture-host-"))
afterAll(() => rmSync(work, { recursive: true, force: true }))

const sha256 = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex")
const packageDir = join(work, "package")
const project = join(work, "project")
const assetsDir = join(work, "assets")
const engine = join(work, "aurum")
const engineLog = join(work, "engine.log")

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
writeFileSync(join(packageDir, "manifest", "models.json"), JSON.stringify({ version: "0.0.24-fixture", models }))

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`
writeFileSync(engine, `#!/bin/sh\nFAKE_AURUM_LOG=${quote(engineLog)} exec ${quote(process.execPath)} ${quote(fakeAurum)} "$@"\n`)
chmodSync(engine, 0o700)

interface HostAnswer {
  readonly ok: boolean
  readonly output?: unknown
  readonly code?: string
  readonly message?: string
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

function engineEvents(): readonly Record<string, unknown>[] {
  if (!existsSync(engineLog)) return []
  return readFileSync(engineLog, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

const byEvent = (events: readonly Record<string, unknown>[], name: string) => events.filter((entry) => entry["event"] === name)

test(
  "the fixture drives malformed refusal, declined ask, approved playback and replay with zero second attempts on the real host",
  async () => {
    // The copied entry is byte-for-byte the built bundle the host loads.
    expect(sha256(join(packageDir, "dist", "index.js"))).toBe(sha256(join(root, "dist", "index.js")))
    expect(sha256(join(packageDir, "dist", "tui.js"))).toBe(sha256(join(root, "dist", "tui.js")))

    const captured: { readonly options?: Readonly<Record<string, unknown>> }[] = []
    const fixture = createFixture(
      (spec) => {
        captured.push(spec as { readonly options?: Readonly<Record<string, unknown>> })
        return syntheticProviderFixture(spec)
      },
      { options: { aurumPath: engine, assetsDir } },
    )
    expect(isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(fixture.plugin).toBe("speech")
    expect(fixture.accounts).toEqual([])
    expect(fixture.expectedEffects).toEqual({})
    expect(captured[0]?.options).toEqual({ aurumPath: engine, assetsDir })
    const planText = fixture.inputs["plan_speak"]?.["text"]
    expect(typeof planText).toBe("string")
    if (typeof planText !== "string") return

    const entry = resolve({ directory: packageDir }).server
    expect(entry).toBeDefined()
    if (entry === undefined) throw new Error("the package copy has no server entry")
    const loaded = (await load(entry)) as { readonly default?: { readonly id: string; setup(context: unknown): unknown } }
    const installed = loaded.default
    expect(installed?.id).toBe("speech")
    if (installed === undefined) return
    const options = { access: "ask-changes", ...(captured[0]?.options ?? {}) }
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

      const asked: { readonly action: string; readonly decision: string }[] = []
      async function withAsks(probe: "deny" | "approve" | undefined, action: () => Promise<unknown>): Promise<unknown> {
        if (probe === undefined) return await action()
        let done = false
        const seen = new Set<string>()
        const loop = (async () => {
          while (!done) {
            let listed: unknown
            try {
              listed = await host.permission.list({ sessionID: session.id })
            } catch {
              break
            }
            const rows = Array.isArray(listed) ? listed : Array.isArray((listed as { data?: unknown } | undefined)?.data) ? ((listed as { data: unknown[] }).data) : []
            for (const raw of rows) {
              const request = raw as { id?: unknown; action?: unknown; resources?: unknown }
              if (typeof request.id !== "string" || seen.has(request.id)) continue
              seen.add(request.id)
              const actionName = typeof request.action === "string" ? request.action : ""
              const resources = Array.isArray(request.resources) ? request.resources.filter((item): item is string => typeof item === "string") : []
              const decision = speechAnswerAsk({ action: actionName, resources, probe: probe === "deny" ? "refusal" : "approval" })
              asked.push({ action: actionName, decision })
              await host.permission
                .reply({
                  sessionID: session.id,
                  requestID: request.id,
                  decision: decision === "approve" ? "once" : "reject",
                  ...(decision === "approve" ? {} : { message: "The synthetic fixture declined this ask." }),
                })
                .catch(() => undefined)
            }
            if (!done) await new Promise((tick) => setTimeout(tick, 5))
          }
        })()
        try {
          return await action()
        } finally {
          done = true
          await loop.catch(() => undefined)
        }
      }

      async function call(method: string, input: unknown, probe?: "deny" | "approve"): Promise<HostAnswer> {
        try {
          const answer = await withAsks(probe, () =>
            host.rpc.call(
              { rpcID: "speech", method, input: { sessionID: session.id, input }, location: { directory: project } },
              undefined,
            ),
          )
          return { ok: true, output: (answer as { readonly output?: unknown })?.output }
        } catch (cause) {
          const held = cause as { readonly code?: unknown; readonly type?: unknown; readonly message?: unknown; readonly data?: { readonly code?: unknown } }
          return {
            ok: false,
            code: typeof held?.data?.code === "string" ? held.data.code : typeof held?.code === "string" ? held.code : typeof held?.type === "string" ? held.type : "UNAVAILABLE",
            message: typeof held?.message === "string" ? held.message : String(cause),
          }
        }
      }

      const status = await call("status", fixture.inputs["status"] ?? {})
      expect(status.ok, JSON.stringify(status)).toBe(true)
      const statusOutput = status.output as Record<string, unknown>
      expect(statusOutput["name"]).toBe("speech")
      expect(statusOutput["accounts"]).toEqual([])
      expect(statusOutput["state"]).toBe("ready")
      expect(statusOutput["nextStep"]).toBeNull()
      expect(statusOutput["host"]).toMatchObject({ range: "2.6.7", tested: [] })

      const doctor = await call("doctor", fixture.inputs["doctor"] ?? {})
      expect(doctor.ok, JSON.stringify(doctor)).toBe(true)
      const doctorOutput = doctor.output as Record<string, unknown>
      const doctorEngine = doctorOutput["engine"] as Record<string, unknown>
      const doctorMicrophone = doctorOutput["microphone"] as Record<string, unknown>
      expect(doctorOutput["state"]).toBe("ready")
      expect(doctorEngine["installed"]).toBe(true)
      expect(doctorMicrophone["permission"]).toBe("authorized")
      expect(doctorOutput["privacy"]).toEqual({ audioLeavesMachine: false, keepRecordings: false, transcriptHistory: false })
      expect(byEvent(engineEvents(), "play")).toEqual([])
      expect(byEvent(engineEvents(), "synthesize")).toEqual([])

      for (const malformed of [
        { ...fixture.inputs["plan_speak"], account: "work" },
        { ...fixture.inputs["plan_speak"], extra: true },
        { text: "   " },
        {},
      ]) {
        const refused = await call("plan_speak", malformed)
        expect(refused.ok, JSON.stringify(malformed)).toBe(false)
        if (!refused.ok) expect(`${refused.code} ${refused.message}`).toMatch(/INPUT_INVALID|rpc\.invalid_input|schema|unrecognized|unexpected|empty|nothing/i)
      }
      expect(byEvent(engineEvents(), "play")).toEqual([])
      expect(byEvent(engineEvents(), "synthesize")).toEqual([])

      const planned = await call("plan_speak", fixture.inputs["plan_speak"])
      expect(planned.ok, JSON.stringify(planned)).toBe(true)
      if (!planned.ok) return
      const plan = planned.output as Record<string, unknown>
      expect(plan["method"]).toBe("speak")
      expect(plan["output"]).toEqual({ text: planText, voice: "Luna" })
      expect(plan["changes"]).toEqual([`Read ${planText.length} characters aloud on this machine.`])
      expect(plan["trust"]).toBe("untrusted")
      const planId = plan["planId"]
      expect(typeof planId).toBe("string")
      if (typeof planId !== "string") return
      expect(byEvent(engineEvents(), "play")).toEqual([])
      expect(byEvent(engineEvents(), "synthesize")).toEqual([])

      const asksBeforeDecline = asked.length
      const declined = await call("speak", { planId }, "deny")
      expect(declined.ok).toBe(false)
      if (!declined.ok) expect(declined.code).toBe("PERMISSION_DENIED")
      expect(asked.slice(asksBeforeDecline)).toEqual([{ action: "speech.speak", decision: "deny" }])
      expect(byEvent(engineEvents(), "play")).toEqual([])
      expect(byEvent(engineEvents(), "synthesize")).toEqual([])

      const asksBeforeMalformedSpeak = asked.length
      const malformedSpeak = await call("speak", { planId, account: "work" }, "approve")
      expect(malformedSpeak.ok).toBe(false)
      if (!malformedSpeak.ok) expect(`${malformedSpeak.code} ${malformedSpeak.message}`).toMatch(/INPUT_INVALID|rpc\.invalid_input|schema|unrecognized|unexpected/i)
      expect(asked.slice(asksBeforeMalformedSpeak)).toEqual([])
      expect(byEvent(engineEvents(), "play")).toEqual([])
      expect(byEvent(engineEvents(), "synthesize")).toEqual([])

      const asksBeforeApprove = asked.length
      const approved = await call("speak", { planId }, "approve")
      expect(approved.ok, JSON.stringify(approved)).toBe(true)
      if (!approved.ok) return
      const expectedCommit = {
        output: { text: planText, voice: "Luna", played: true, seconds: 1.2 },
        trust: "untrusted",
      }
      expect(approved.output).toEqual(expectedCommit)
      expect(asked.slice(asksBeforeApprove)).toEqual([{ action: "speech.speak", decision: "approve" }])
      const afterApprove = engineEvents()
      const plays = byEvent(afterApprove, "play")
      const synthesized = byEvent(afterApprove, "synthesize")
      expect(plays).toHaveLength(1)
      expect(synthesized).toHaveLength(1)
      expect(synthesized[0]?.["chars"]).toBe(planText.length)
      expect(typeof synthesized[0]?.["path"]).toBe("string")
      expect(plays[0]?.["path"]).toBe(synthesized[0]?.["path"])
      expect(byEvent(afterApprove, "play-exit")).toHaveLength(1)
      if (typeof synthesized[0]?.["path"] === "string") expect(existsSync(synthesized[0]["path"])).toBe(false)

      const asksBeforeReplay = asked.length
      const replay = await call("speak", { planId }, "approve")
      expect(replay.ok, JSON.stringify(replay)).toBe(true)
      if (replay.ok) expect(replay.output).toEqual(expectedCommit)
      expect(asked.slice(asksBeforeReplay)).toEqual([{ action: "speech.speak", decision: "approve" }])
      expect(byEvent(engineEvents(), "play")).toHaveLength(plays.length)
      expect(byEvent(engineEvents(), "synthesize")).toHaveLength(synthesized.length)
      expect(byEvent(engineEvents(), "play-exit")).toHaveLength(1)
      if (typeof synthesized[0]?.["path"] === "string") expect(existsSync(synthesized[0]["path"])).toBe(false)
      expect(fixture.state).toEqual({})
      expect(fixture.expectedEffects).toEqual({})
    } finally {
      await host.close()
    }
  },
  120_000,
)
