// The one `speech.speak` action through the contract's own `act` door: a preview answers the plan the register mints, a
// person confirms, and the commit runs the commit method. `act` checks both answers against `capabilities.actions[0]`:
// `trust: "untrusted"`, an `output` the declared schema describes, and, for the commit, the grant's account. The host
// here runs the real handler table, so a shape the declaration and the handlers disagree on fails here.
import { describe, expect, test } from "vitest"
import { readFileSync } from "node:fs"
import { act, type ActHost, type ActOutcome } from "@we-the-rebel-alliance/plugin-contract/act"
import { manifestHash, type Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import type { Provider } from "../../src/provider/create.js"
import { createHandlers } from "../../src/handlers/index.js"
import { DEFAULTS, type Options } from "../../src/options.js"

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { name: string; version: string; capabilities: Manifest }
const options = { ...(DEFAULTS as unknown as Options) }
const installed = { package: pkg.name, version: pkg.version, directory: ".", manifest: pkg.capabilities, hash: manifestHash(pkg.capabilities) }
const ACTION = "speech.speak"
const CONSUMER = "consumer:test"

const call = (): MethodCall =>
  ({
    sessionID: "ses_act",
    agent: "build",
    messageID: "msg_act",
    id: "call_act",
    signal: new AbortController().signal,
    progress: async () => undefined,
    account: "default",
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    bus: { name: "speech", emit: async () => ({ ok: true }) },
    unguardedAgents: async () => ({ ok: true, agents: [] }),
    door: "tool",
  }) as unknown as MethodCall

/** A provider whose stub engine records each call, so tests prove previews have no effect and commits run once. */
function provider(effects: string[] = []): Provider {
  return {
    engine: {
      synthesize: async (text: string) => {
        effects.push(`synthesize:${text}`)
        return { path: "/tmp/speech.wav", spoken: text, durationMs: 1_500, voice: "Luna" }
      },
      play: async (path: string) => {
        effects.push(`play:${path}`)
      },
      release: async (path: string) => {
        effects.push(`release:${path}`)
      },
    } as unknown as Provider["engine"],
    installRequest: async () => ({ files: [], bytes: 0, hosts: [], engine: false }),
    install: async () => ({ downloaded: [], bytes: 0 }),
    facts: async () => ({ microphone: "authorized" }),
    readiness: async () => ({ ok: true, what: "", next: "" }),
    dispose: async () => undefined,
  }
}

/** The register's plan fields, as its plan door publishes them beside the minted planId. */
const PLAN_FIELDS = ["method", "output", "reaches", "changes", "cost", "trust"] as const

/**
 * The contract's `act` host over the real handler table. A preview gets the register's `{ planId, method, output, … }`
 * answer; a commit runs the handler with the plan its own preview stored and answers the handler's `{ output, trust }`.
 */
function actHost(effects: string[] = []): ActHost {
  const table = createHandlers({ provider: provider(effects), manifest: pkg.capabilities, version: pkg.version, options, keybind: "ctrl+space", hostVersion: "2.6.7" })
  const plans = new Map<string, unknown>()
  let next = 0
  return {
    openSession: async () => ({ sessionID: "ses_act", close: async () => undefined }),
    status: async () => table["status"]!.run({}, call()),
    call: async (request: { readonly method: string; readonly input: Readonly<Record<string, unknown>> }) => {
      const handler = table[request.method]
      if (handler === undefined) throw new Error(`no handler for ${request.method}`)
      if (pkg.capabilities.methods[request.method]?.plans === true) {
        const answer = (await handler.run(request.input, call())) as Record<string, unknown>
        next += 1
        const planId = `plan_${next}`
        plans.set(planId, answer)
        return { planId, ...Object.fromEntries(PLAN_FIELDS.filter((field) => Object.hasOwn(answer, field)).map((field) => [field, answer[field]])) }
      }
      const planId = String(request.input["planId"])
      const plan = plans.get(planId)
      if (plan === undefined) throw new Error(`no plan ${planId}`)
      return handler.run(request.input, { ...call(), plan } as MethodCall)
    },
  } as ActHost
}

const grant = { consumer: CONSUMER, action: ACTION, account: "default", manifestHash: installed.hash }

const preview = (host: ActHost, input: Readonly<Record<string, unknown>>): Promise<ActOutcome> =>
  act(host, { installed, action: ACTION, grant, consumer: CONSUMER, phase: "preview", input })

const commit = (host: ActHost, planId: string, confirmation: string): Promise<ActOutcome> =>
  act(host, { installed, action: ACTION, grant, consumer: CONSUMER, phase: "commit", planId, grantToken: confirmation })

describe("the speech.speak action through the contract's act", () => {
  test("the preview answers the text and voice a person confirms, explains the one change, and has no effect", async () => {
    const effects: string[] = []
    const outcome = await preview(actHost(effects), { text: "hello" })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok || outcome.phase !== "preview") return
    expect(outcome.preview.method).toBe("speak")
    expect(outcome.preview.output).toEqual({ text: "hello", voice: "Luna" })
    expect(outcome.preview.changes).toEqual(["Read 5 characters aloud on this machine."])
    expect(outcome.preview.trust).toBe("untrusted")
    expect(typeof outcome.preview.planId).toBe("string")
    expect(outcome.preview.planId).not.toBe("")
    expect(effects).toEqual([])
  })

  test("the commit answers the same text and voice, that it played, and its length, as the action's output", async () => {
    const effects: string[] = []
    const host = actHost(effects)
    const planned = await preview(host, { text: "hello" })
    expect(planned.ok).toBe(true)
    if (!planned.ok || planned.phase !== "preview") return
    expect(effects).toEqual([])
    const committed = await commit(host, planned.preview.planId, "synthetic-action-grant")
    expect(committed.ok).toBe(true)
    if (!committed.ok || committed.phase !== "commit") return
    expect(committed.result.output).toEqual({ text: "hello", voice: "Luna", played: true, seconds: 1.5 })
    expect(committed.result.trust).toBe("untrusted")
    expect(effects).toEqual(["synthesize:hello", "play:/tmp/speech.wav", "release:/tmp/speech.wav"])
  })

  test("a commit with an empty confirmation token is GRANT_INVALID before any effect", async () => {
    const effects: string[] = []
    const host = actHost(effects)
    const planned = await preview(host, { text: "hello" })
    expect(planned.ok).toBe(true)
    if (!planned.ok || planned.phase !== "preview") return
    const refused = await commit(host, planned.preview.planId, "")
    expect(refused.ok).toBe(false)
    if (refused.ok) return
    expect(refused.failure.code).toBe("GRANT_INVALID")
    expect(effects).toEqual([])
  })

  test("a file path is not action input, so an export or file-transcription attempt is refused", async () => {
    const effects: string[] = []
    for (const input of [{ text: "hello", file: "/tmp/audio.wav" }, { path: "/tmp/audio.wav" }, { text: "hello", output: "/tmp/out.wav" }]) {
      const outcome = await preview(actHost(effects), input)
      expect(outcome.ok).toBe(false)
      if (outcome.ok) continue
      expect(outcome.failure.code).toBe("SCHEMA_VIOLATION")
    }
    expect(effects).toEqual([])
  })

  test("the action declares its complete v2 metadata and local-only effects", () => {
    const action = pkg.capabilities.actions.find((entry) => entry.id === ACTION)
    expect(action).toMatchObject({
      title: "Speak aloud",
      description: "Read the planned text aloud on this machine with the local voice.",
      reversible: false,
      effects: ["local"],
    })
    expect(action?.undo).toBeUndefined()
    expect(action?.effects).toEqual(["local"])
    expect(action?.effects.includes("irreversible")).toBe(false)
  })

  test("a preview of no text is refused before any handler answers", async () => {
    const outcome = await preview(actHost(), { text: "" })
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.failure.code).toBe("SCHEMA_VIOLATION")
  })

  test("the declared output, the preview's output and the commit's output are one shape", async () => {
    const declared = pkg.capabilities.actions.find((action) => action.id === ACTION)?.output as Record<string, unknown>
    const table = createHandlers({ provider: provider(), manifest: pkg.capabilities, version: pkg.version, options, keybind: "ctrl+space", hostVersion: "2.6.7" })
    // The action's output is the `output` of both the preview's answer and the commit's answer, so `act` checks one
    // schema for both. A property here that one answer omits must be optional in the declaration.
    const previewOutput = ((table["plan_speak"]!.output as Record<string, unknown>)["properties"] as Record<string, Record<string, unknown>>)["output"]
    const commitOutput = ((table["speak"]!.output as Record<string, unknown>)["properties"] as Record<string, Record<string, unknown>>)["output"]
    expect(previewOutput).toEqual(declared)
    expect(commitOutput).toEqual(declared)
  })
})
