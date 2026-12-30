// One real host: the built bundle loads through OpenCode's own resolver in the embedded @opencode/sdk 2.6.7, registers
// its four tools, its one RPC id and its generated rules, answers a read, refuses a write over RPC without a
// confirmation, proves an approved local playback and replay without re-executing it, and writes every call's event in
// the contract's one envelope. `aurumPath` names the fixture engine and `assetsDir` holds a file of each pinned size,
// so `plan_speak` answers a plan on a machine that can speak and the RPC fence is proven on a real plan. The fixture
// engine is a script; nothing spawns a real engine and nothing reaches the network.
import "./isolate.js"
import { afterAll, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { validateEvent } from "@we-the-rebel-alliance/plugin-contract/telemetry"
import { createHost, type HostRun } from "@we-the-rebel-alliance/plugin-contract/kit"
import { manifest } from "../../src/manifest.js"

const REPO = fileURLToPath(new URL("../..", import.meta.url))
const FAKE = fileURLToPath(new URL("../fixtures/fake-aurum.mjs", import.meta.url))
const ALLOW = [{ action: "*", resource: "*", effect: "allow" as const }]
const ASK_SPEAK = [{ action: "speech.speak", resource: "*", effect: "ask" as const }]
const DENY_SPEAK = [{ action: "speech.speak", resource: "*", effect: "deny" as const }]

/**
 * A machine that can speak: a synthetic fixture engine and synthetic model files whose digests match a test manifest
 * in a temporary copy of the built package. The embedded host isolates its worker environment, so the test manifest
 * travels with the package copy rather than through an inherited environment variable.
 */
function speakableMachine(): {
  readonly aurumPath: string
  readonly assetsDir: string
  readonly dir: string
  readonly log: string
  readonly packageDir: string
} {
  const dir = mkdtempSync(join(tmpdir(), "speech-host-engine-"))
  const bin = join(dir, "aurum")
  const log = join(dir, "engine-events.log")
  writeFileSync(bin, `#!/bin/sh\nFAKE_AURUM_LOG=${JSON.stringify(log)} exec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)} "$@"\n`)
  chmodSync(bin, 0o700)
  const assetsDir = join(dir, "assets")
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
  const packageDir = join(dir, "package")
  mkdirSync(join(packageDir, "dist"), { recursive: true })
  mkdirSync(join(packageDir, "manifest"), { recursive: true })
  symlinkSync(join(REPO, "node_modules"), join(packageDir, "node_modules"), "dir")
  copyFileSync(join(REPO, "package.json"), join(packageDir, "package.json"))
  copyFileSync(join(REPO, "presentation.v1.json"), join(packageDir, "presentation.v1.json"))
  copyFileSync(join(REPO, "dist", "index.js"), join(packageDir, "dist", "index.js"))
  copyFileSync(join(REPO, "dist", "tui.js"), join(packageDir, "dist", "tui.js"))
  copyFileSync(join(REPO, "manifest", "aurum.json"), join(packageDir, "manifest", "aurum.json"))
  cpSync(join(REPO, "skills"), join(packageDir, "skills"), { recursive: true })
  cpSync(join(REPO, "assets"), join(packageDir, "assets"), { recursive: true })
  writeFileSync(join(packageDir, "manifest", "models.json"), JSON.stringify({ version: "0.0.24-fixture", models }))
  return { aurumPath: bin, assetsDir, dir, log, packageDir }
}

const machine = speakableMachine()
const LOG = machine.log
const NO_OUTPUT_LOG = join(machine.dir, "engine-no-output.log")
const NO_OUTPUT = join(machine.dir, "aurum-no-output")
writeFileSync(
  NO_OUTPUT,
  `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "aurum 0.0.24-fixture"; exit 0; fi\nif [ "$1" = "play" ]; then export FAKE_AURUM_PLAY_FAIL="No output device is available."; fi\nFAKE_AURUM_LOG=${JSON.stringify(NO_OUTPUT_LOG)} exec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)} "$@"\n`,
)
chmodSync(NO_OUTPUT, 0o700)
afterAll(() => {
  rmSync(machine.dir, { recursive: true, force: true })
})

const engineEvents = (name?: string): { event?: string; chars?: number; path?: string }[] => {
  if (!existsSync(LOG)) return []
  const all = readFileSync(LOG, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { event?: string; chars?: number; path?: string })
  return name === undefined ? all : all.filter((entry) => entry.event === name)
}

let run: HostRun | undefined
afterAll(async () => {
  await run?.close()
})

describe("speech in the embedded 2.6.7 host", () => {
  test("loads, registers the namespace, the four tools and the speech RPC id", async () => {
    run = await createHost({
      directory: machine.packageDir,
      version: "2.6.7",
      pluginId: manifest.plugin.name,
      options: { access: "all", aurumPath: machine.aurumPath, assetsDir: machine.assetsDir },
    })
    expect(run.failure).toBeUndefined()
    expect(run.refusal).toBeUndefined()
    expect(run.definition?.id).toBe("speech")
    expect(run.namespace).toBeDefined()
    expect(run.namespace?.name).toBe("speech")
    expect(run.namespace?.description).toBe(manifest.plugin.summary)
    expect(run.tools.map((tool) => `${tool.permission}:${tool.codemode === false ? "hidden" : "codemode"}`).sort()).toEqual([
      "speech.doctor:codemode",
      "speech.plan_speak:codemode",
      "speech.speak:codemode",
      "speech.status:codemode",
    ])
    expect(run.tools.map((tool) => tool.id).sort()).toEqual(["speech_doctor", "speech_plan_speak", "speech_speak", "speech_status"])
    expect(run.rpc).toEqual({ id: "speech", methods: ["status", "doctor", "plan_speak", "speak"], events: [] })
  }, 180_000)

  test("status answers through the RPC door with the contract shape", async () => {
    expect(run).toBeDefined()
    const answer = await run!.call("status", {}, { rules: ALLOW })
    expect(answer.ok).toBe(true)
    if (!answer.ok) return
    const status = answer.output as Record<string, unknown>
    expect(status["name"]).toBe("speech")
    expect(status["accounts"]).toEqual([])
    expect(status["host"]).toMatchObject({ range: "2.6.7", tested: [] })
    expect(Array.isArray(status["unguardedAgents"])).toBe(true)
  }, 120_000)

  test("a user ask rule rejected or a deny rule refuses the RPC commit before any effect, while an allow rule runs it under allow-by-default and a replay does not re-execute it", async () => {
    expect(run).toBeDefined()
    const planned = await run!.call("plan_speak", { text: "approved playback" }, { rules: ALLOW })
    expect(planned.ok, JSON.stringify(planned)).toBe(true)
    if (!planned.ok) return
    const planId = (planned.output as { planId?: unknown }).planId
    expect(typeof planId).toBe("string")
    if (typeof planId !== "string") return

    const refused = await run!.call("speak", { planId }, { rules: ASK_SPEAK, askProbe: "refusal" })
    expect(refused.ok).toBe(false)
    if (refused.ok) return
    expect(refused.code).toBe("PERMISSION_DENIED")
    const denied = await run!.call("speak", { planId }, { rules: DENY_SPEAK })
    expect(denied.ok).toBe(false)
    if (denied.ok) return
    expect(denied.code).toBe("PERMISSION_DENIED")
    expect(engineEvents("synthesize")).toEqual([])
    expect(engineEvents("play")).toEqual([])
    const asked = run!.promptedAsks.filter((ask) => ask.action === "speech.speak")
    expect(asked.some((ask) => ask.decision === "deny")).toBe(true)

    const allowed = await run!.call("speak", { planId }, { rules: ALLOW })
    if (!allowed.ok) throw new Error(`allow-by-default RPC commit failed: ${allowed.code}: ${allowed.message}`)
    expect(allowed.output).toMatchObject({
      output: { text: "approved playback", voice: "Luna", played: true },
      trust: "untrusted",
    })
    const played = engineEvents("play")
    const synthesized = engineEvents("synthesize")
    expect(played).toHaveLength(1)
    expect(synthesized).toHaveLength(1)

    const replay = await run!.invokeTool("speech.speak", { planId }, { rules: ALLOW, codemode: true })
    expect(replay.ok).toBe(true)
    if (!replay.ok) return
    expect(replay.output).toEqual(allowed.output)
    expect(engineEvents("play")).toHaveLength(played.length)
    expect(engineEvents("synthesize")).toHaveLength(synthesized.length)
  }, 120_000)

  test("an unavailable output device keeps its output-device next step and a failed plan, not an uncertain one", async () => {
    const failRun = await createHost({
      directory: machine.packageDir,
      version: "2.6.7",
      pluginId: manifest.plugin.name,
      options: { access: "all", aurumPath: NO_OUTPUT, assetsDir: machine.assetsDir },
    })
    try {
      expect(failRun.failure).toBeUndefined()
      const planned = await failRun.call("plan_speak", { text: "output fixture" }, { rules: ALLOW })
      expect(planned.ok, JSON.stringify(planned)).toBe(true)
      if (!planned.ok) return
      const planId = (planned.output as { planId?: unknown }).planId
      expect(typeof planId).toBe("string")
      if (typeof planId !== "string") return

      const failed = await failRun.call("speak", { planId }, { rules: ALLOW })
      expect(failed.ok).toBe(false)
      if (failed.ok) return
      expect(failed.code).toBe("UNAVAILABLE")
      expect(failed.message).toContain("UNAVAILABLE: No output device is available. Next step: Connect an output device, then try again.")

      const repeated = await failRun.call("speak", { planId }, { rules: ALLOW })
      expect(repeated.ok).toBe(false)
      if (repeated.ok) return
      expect(repeated.code).toBe("PLAN_USED")
      expect(repeated.message).toContain("failed before completion")
      expect(repeated.message).not.toContain("uncertain outcome")
      const plays = existsSync(NO_OUTPUT_LOG)
        ? readFileSync(NO_OUTPUT_LOG, "utf8").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as { event?: string }).filter((entry) => entry.event === "play")
        : []
      expect(plays).toHaveLength(1)
    } finally {
      await failRun.close()
    }
  }, 120_000)

  test("every call writes its event in the contract's one envelope", async () => {
    expect(run).toBeDefined()
    expect((await run!.call("status", {}, { rules: ALLOW })).ok).toBe(true)
    const planned = await run!.call("plan_speak", { text: "hello" }, { rules: ALLOW })
    expect(planned.ok, JSON.stringify(planned)).toBe(true)
    if (!planned.ok) return
    const planId = (planned.output as { planId?: unknown }).planId
    expect((await run!.call("speak", { planId }, { rules: ASK_SPEAK, askProbe: "refusal" })).ok).toBe(false)
    const data = run!.dataHome ?? ""
    expect(data).not.toBe("")
    const log = readFileSync(join(data, "opencode", "plugin-data", manifest.plugin.name, "events.jsonl"), "utf8")
    const events = log
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => {
        const checked = validateEvent(JSON.parse(line))
        expect({ line, problems: checked.ok ? [] : checked.problems }).toEqual({ line, problems: [] })
        if (!checked.ok) throw new Error(checked.problems.join("; "))
        return checked.value
      })
    const typeOf = new Map(events.flatMap((event) => {
      const method = event.data["method"]
      return typeof method === "string" ? [[method, event.type] as const] : []
    }))
    expect(typeOf.get("status")).toBe("plugin.read@1")
    expect(typeOf.get("plan_speak")).toBe("plugin.plan@1")
    expect(typeOf.get("speak")).toBe("plugin.refused@1")
    expect(events.filter((event) => !event.source.startsWith(`plugin://${manifest.plugin.name}/`))).toEqual([])
    const refused = events.find((event) => event.type === "plugin.refused@1")
    expect(refused?.data["outcome"]).toBe("PERMISSION_DENIED")
  }, 120_000)
})
