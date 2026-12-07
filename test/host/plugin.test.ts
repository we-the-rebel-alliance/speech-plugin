// One real host: the built bundle loads through OpenCode's own resolver in the embedded @opencode/sdk 2.4.1, registers
// its four tools, its one RPC id and its generated rules, answers a read, refuses a write over RPC without a
// confirmation, and writes every call's event in the contract's one envelope. `aurumPath` names the fixture engine and
// `assetsDir` holds a file of each pinned size, so `plan_speak` answers a plan on a machine that can speak and the RPC
// fence is proven on a real plan. The fixture engine is a script; nothing spawns a real engine and nothing reaches the
// network.
import "./isolate.js"
import { afterAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { validateEvent } from "@we-the-rebel-alliance/plugin-contract/telemetry"
import { createHost, type HostRun } from "@we-the-rebel-alliance/plugin-contract/kit"
import { manifest } from "../../src/manifest.js"

const REPO = fileURLToPath(new URL("../..", import.meta.url))
const FAKE = fileURLToPath(new URL("../fixtures/fake-aurum.mjs", import.meta.url))
const ALLOW = [{ action: "*", resource: "*", effect: "allow" as const }]

/** A machine that can speak: the fixture engine, and a file of each pinned model size in a pre-seeded folder. */
function speakableMachine(): { readonly aurumPath: string; readonly assetsDir: string; readonly dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "speech-host-engine-"))
  const bin = join(dir, "aurum")
  writeFileSync(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)} "$@"\n`)
  chmodSync(bin, 0o700)
  const assetsDir = join(dir, "assets")
  mkdirSync(assetsDir, { recursive: true })
  const models = JSON.parse(readFileSync(join(REPO, "manifest", "models.json"), "utf8")) as { models: readonly { file: string; bytes: number }[] }
  for (const model of models.models) writeFileSync(join(assetsDir, model.file), Buffer.alloc(model.bytes))
  return { aurumPath: bin, assetsDir, dir }
}

const machine = speakableMachine()
afterAll(() => rmSync(machine.dir, { recursive: true, force: true }))

let run: HostRun | undefined
afterAll(async () => {
  await run?.close()
})

describe("speech in the embedded 2.4.1 host", () => {
  test("loads, registers the namespace, the four tools and the speech RPC id", async () => {
    run = await createHost({
      directory: REPO,
      version: "2.4.1",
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
    expect(status["host"]).toMatchObject({ range: ">=2.4.1 <2.5.0", tested: ["2.4.1"] })
    expect(Array.isArray(status["unguardedAgents"])).toBe(true)
  }, 120_000)

  test("a write over RPC with an allow rule and no grant is refused", async () => {
    expect(run).toBeDefined()
    const planned = await run!.call("plan_speak", { text: "hello" }, { rules: ALLOW })
    expect(planned.ok).toBe(true)
    if (!planned.ok) return
    const planId = (planned.output as { planId?: unknown }).planId
    expect(typeof planId).toBe("string")
    const answer = await run!.call("speak", { planId }, { rules: ALLOW })
    expect(answer.ok).toBe(false)
    if (answer.ok) return
    expect(answer.code).toBe("PERMISSION_DENIED")
  }, 120_000)

  test("every call writes its event in the contract's one envelope", async () => {
    expect(run).toBeDefined()
    expect((await run!.call("status", {}, { rules: ALLOW })).ok).toBe(true)
    const planned = await run!.call("plan_speak", { text: "hello" }, { rules: ALLOW })
    expect(planned.ok).toBe(true)
    if (!planned.ok) return
    const planId = (planned.output as { planId?: unknown }).planId
    expect((await run!.call("speak", { planId }, { rules: ALLOW })).ok).toBe(false)
    const data = process.env["XDG_DATA_HOME"] ?? ""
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
      const method = event.data["method"]?.value
      return typeof method === "string" ? [[method, event.type] as const] : []
    }))
    expect(typeOf.get("status")).toBe("plugin.read.v1")
    expect(typeOf.get("plan_speak")).toBe("plugin.plan.v1")
    expect(typeOf.get("speak")).toBe("plugin.refused.v1")
    expect(events.filter((event) => !event.source.startsWith(`plugin://${manifest.plugin.name}/`))).toEqual([])
    const refused = events.find((event) => event.type === "plugin.refused.v1")
    expect(refused?.data["outcome"]?.value).toBe("PERMISSION_DENIED")
  }, 120_000)
})
