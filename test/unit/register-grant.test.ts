// Actual register/act path tests: the plugin's real handler table and register call run against a synthetic host
// context; the contract's act door previews and commits; the synthetic host signs short-lived Ed25519 grants for the
// exact input. No real engine, device, model, provider, credential or OpenCode host is used.
import { afterEach, describe, expect, test } from "vitest"
import { generateKeyPairSync, type KeyObject } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { act, type ActHost, type ActOutcome } from "@we-the-rebel-alliance/plugin-contract/act"
import { evaluate, type PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import { createHostExecution, openExecutionJournal } from "@we-the-rebel-alliance/plugin-contract/execution"
import { signGrant, type GrantKeyMaterial, type GrantStore, type SignGrantRequest } from "@we-the-rebel-alliance/plugin-contract/grant"
import { consentHash, manifestHash, type Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { createHostRegistration } from "@we-the-rebel-alliance/plugin-contract/register"
import { PACKAGE_NAME } from "../../src/constants.js"
import { createHandlers } from "../../src/handlers/index.js"
import { registerForHost, resolveHostGrantWiring, type HostGrantAuthority, type HostRegistrationDependencies } from "../../src/host-grants.js"
import { DEFAULTS, parseOptions, type Options } from "../../src/options.js"
import type { Provider } from "../../src/provider/create.js"
import { EngineError } from "../../src/provider/errors.js"

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
  name: string
  version: string
  capabilities: Manifest
}
const manifest = pkg.capabilities
const installed = { package: pkg.name, version: pkg.version, directory: ".", manifest, hash: manifestHash(manifest) }
const ACTION = "speech.speak"
const CONSUMER = "consumer:test"
const KID = "host_synthetic_2026"
const NOW = 1_800_000_000

interface TestAgent {
  readonly id: string
  permissions: PermissionRule[]
}
interface TestSession {
  readonly agent: string
  readonly permissions: PermissionRule[]
}

interface Harness {
  readonly effects: string[]
  readonly host: ActHost
  readonly installed: typeof installed
  readonly actGrant: { readonly consumer: string; readonly action: string; readonly account: string; readonly manifestHash: string }
  rpcCall(method: string, input: unknown, options?: { readonly sessionID?: string; readonly grant?: string; readonly consumer?: string }): Promise<unknown>
  preview(text: string): Promise<ActOutcome>
  commit(planId: string, token: string, target?: typeof installed, grantOverride?: Harness["actGrant"]): Promise<ActOutcome>
  sign(planId: string, overrides?: Partial<SignGrantRequest>): string
  dispose(): Promise<void>
}

const openHarnesses: Harness[] = []
afterEach(async () => {
  for (const harness of openHarnesses.splice(0).reverse()) await harness.dispose()
})

function stubProvider(effects: string[], failPlay: boolean, playError?: EngineError): Provider {
  return {
    engine: {
      synthesize: async (text: string) => {
        effects.push(`synthesize:${text}`)
        return { path: "/tmp/speech-stub.wav", spoken: text, durationMs: 1_200, voice: "Luna" }
      },
      play: async (path: string, options?: { signal?: AbortSignal }) => {
        effects.push(`play:${path}`)
        if (options?.signal?.aborted === true) throw new EngineError("CANCELLED", "Playback was stopped.")
        if (playError !== undefined) throw playError
        if (failPlay) throw new EngineError("SIDECAR_FAILED", "The reply could not be played.")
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

function makeContext(options: Record<string, unknown>) {
  const agents: TestAgent[] = [{ id: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] }]
  const sessions = new Map<string, TestSession>([["host_status", { agent: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] }]])
  const hooks = new Set<(event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } }) => void | Promise<void>>()
  let handlers: Record<string, (raw: unknown, call: { signal: AbortSignal; error(type: string, message: string, data?: unknown): unknown }) => Promise<unknown>> = {}
  let namespace: { name: string; description: string } | undefined

  const rulesFor = (sessionID: string, agentID = "build"): readonly PermissionRule[] => {
    const session = sessions.get(sessionID)
    if (session === undefined) throw Object.assign(new Error(`Session not found: ${sessionID}`), { _tag: "Session.NotFoundError" })
    const agent = agents.find((entry) => entry.id === (session.agent ?? agentID))
    return [...(agent?.permissions ?? []), ...session.permissions]
  }

  const ctx: Record<string | symbol, unknown> = {
    options,
    agent: {
      async list() {
        return { data: agents.map((agent) => ({ id: agent.id, permissions: [...agent.permissions] })) }
      },
      async transform(callback: (editor: { list(): TestAgent[]; update(id: string, update: (target: TestAgent) => void): void }) => void) {
        callback({
          list: () => agents,
          update(id, update) {
            const agent = agents.find((entry) => entry.id === id)
            if (agent !== undefined) update(agent)
          },
        })
        return { dispose: async () => undefined }
      },
      async get(input: { readonly agentID: string }) {
        const agent = agents.find((entry) => entry.id === input.agentID)
        if (agent === undefined) throw Object.assign(new Error(`Agent not found: ${input.agentID}`), { _tag: "Agent.NotFoundError" })
        return { data: { permissions: agent.permissions } }
      },
    },
    tool: {
      async transform(callback: (editor: { namespace(value: { name: string; description: string }): void; add(tool: unknown): void; list(): readonly unknown[] }) => void) {
        let added = 0
        callback({
          namespace(value) {
            namespace = value
          },
          list: () => [],
          add() {
            added += 1
          },
        })
        return {
          async dispose() {
            added = 0
            namespace = undefined
          },
        }
      },
    },
    session: {
      async get(input: { readonly sessionID: string }) {
        const session = sessions.get(input.sessionID)
        if (session === undefined) throw Object.assign(new Error(`Session not found: ${input.sessionID}`), { _tag: "Session.NotFoundError" })
        return { agent: session.agent, permissions: session.permissions }
      },
    },
    permission: {
      async hook(name: string, callback: (event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } }) => void | Promise<void>) {
        if (name !== "evaluate") return { dispose: async () => undefined }
        hooks.add(callback)
        return { dispose: async () => void hooks.delete(callback) }
      },
      async assert(input: { readonly sessionID: string; readonly agent?: string; readonly action: string; readonly resources: readonly string[]; readonly source?: { readonly id: string } }) {
        const rules = rulesFor(input.sessionID, input.agent)
        const resources = input.resources.length === 0 ? ["*"] : input.resources
        let effect: "allow" | "deny" | "ask" = "allow"
        for (const resource of resources) {
          const result = evaluate(rules, input.action, resource)
          if (result === "deny") {
            throw Object.assign(new Error(`Permission denied: ${input.action}`), { _tag: "Permission.DeclinedError" })
          }
          if (result === "ask") effect = "ask"
        }
        const event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } } = {
          effect,
          ...(input.source === undefined ? {} : { source: input.source }),
        }
        for (const callback of hooks) await callback(event)
        if (event.effect === "deny") throw Object.assign(new Error(`Permission denied: ${input.action}`), { _tag: "Permission.DeclinedError" })
        // The synthetic host answers a permission ask yes; no real prompt is opened.
      },
    },
    rpc: {
      async register(_definition: { readonly id: string }, registered: typeof handlers) {
        handlers = registered
        return {
          events: { emit: async () => undefined },
          dispose: async () => {
            handlers = {}
          },
        }
      },
    },
  }
  return { ctx, sessions, handlers: () => handlers, hooks, namespace: () => namespace }
}

async function makeHarness(overrides: { failPlay?: boolean; playError?: EngineError; injected?: HostGrantAuthority | undefined; useDefaultInjection?: boolean; options?: Record<string, unknown> } = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), "speech-register-grant-"))
  const effects: string[] = []
  let signed = 0
  const store: GrantStore = {
    async consume() {
      return true
    },
  }
  const keyPair = generateKeyPairSync("ed25519")
  const publicKey = keyPair.publicKey as KeyObject
  const injection: HostGrantAuthority = {
    audience: PACKAGE_NAME,
    keys: { keys: { [KID]: publicKey as GrantKeyMaterial } },
    store,
    now: () => NOW,
  }
  const injected = overrides.useDefaultInjection === true ? injection : overrides.injected
  const options = overrides.options ?? { ...(DEFAULTS as unknown as Options) }
  const context = makeContext(options)
  const handlers = createHandlers({
    provider: stubProvider(effects, overrides.failPlay === true, overrides.playError),
    manifest,
    version: pkg.version,
    options: { ...(DEFAULTS as unknown as Options) },
    keybind: "ctrl+space",
    hostVersion: "2.6.7",
  })
  const dependencies: HostRegistrationDependencies = injected === undefined ? {} : { grant: injected }
  const executionJournal = openExecutionJournal({ path: join(dir, "execution.sqlite") })
  const hostExecution = createHostExecution({
    journal: executionJournal,
    authorize(request) {
      return {
        operationId: `op:speech-test:${request.plugin}:${request.method}:${request.planId ?? request.account}`,
        package: request.package,
        principal: { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_speech_test" } },
        credential: `credential:${request.account}`,
        policyVersion: "policy:speech-test:1",
        authority: { grantRev: 1, scope: "test" },
        authorityExpiresAt: 41024448e5,
        targets: { package: request.package, plugin: request.plugin, account: request.account, resource: request.action ?? "plugin" },
      }
    },
  })
  const hostRegistration = createHostRegistration({
    execution: hostExecution,
    authenticateInvocation(request) {
      return {
        sessionID: request.claimedSessionID,
        agent: "build",
        consumer: request.claimedConsumer ?? "build",
      }
    },
  })
  const registration = await registerForHost(
    context.ctx as never,
    manifest,
    handlers,
    { path: join(dir, "events.jsonl"), version: pkg.version },
    dependencies,
    hostRegistration.register,
  )
  let sessionCounter = 0

  const rpcCall: Harness["rpcCall"] = async (method, input, callOptions = {}) => {
    const sessionID = callOptions.sessionID ?? "host_status"
    const envelope = {
      sessionID,
      input,
      ...(callOptions.consumer === undefined ? {} : { consumer: callOptions.consumer }),
      ...(callOptions.grant === undefined ? {} : { grant: callOptions.grant }),
    }
    const handler = context.handlers()[method]
    if (handler === undefined) throw new Error(`no RPC handler for ${method}`)
    const result = await handler(envelope as never, {
      signal: new AbortController().signal,
      error: (type, message, data) => Object.assign(new Error(message), { type, data }),
    })
    if (result instanceof Error) throw result
    return result
  }

  const host: ActHost = {
    async openSession({ rules }) {
      sessionCounter += 1
      const sessionID = `ses_${sessionCounter}`
      context.sessions.set(sessionID, { agent: "build", permissions: [...rules] })
      return {
        sessionID,
        close: async () => {
          context.sessions.delete(sessionID)
        },
      }
    },
    async status() {
      return await rpcCall("status", {}, { sessionID: "host_status" })
    },
    async call(request) {
      return await rpcCall(request.method, request.input, {
        sessionID: request.sessionID,
        ...(request.consumer === undefined ? {} : { consumer: request.consumer }),
        ...(request.grant === undefined ? {} : { grant: request.grant }),
      })
    },
  }
  const actGrant = { consumer: CONSUMER, action: ACTION, account: "default", manifestHash: installed.hash }
  const preview = (text: string) => act(host, { installed, action: ACTION, grant: actGrant, consumer: CONSUMER, phase: "preview", input: { text } })
  const commit = (planId: string, token: string, target = installed, grantOverride = actGrant) =>
    act(host, { installed: target, action: ACTION, grant: grantOverride, consumer: CONSUMER, phase: "commit", planId, grantToken: token })
  const sign = (planId: string, overrides: Partial<SignGrantRequest> = {}) =>
    signGrant({
      key: keyPair.privateKey,
      kid: KID,
      audience: pkg.name,
      consumer: CONSUMER,
      capability: ACTION,
      account: "default",
      act: ACTION,
      input: { planId },
      manifest: installed.hash,
      iat: NOW - 5,
      exp: NOW + 55,
      jti: `grant_${++signed}`,
      cfm: true,
      ...overrides,
    })

  const harness: Harness = {
    effects,
    host,
    installed,
    actGrant,
    rpcCall,
    preview,
    commit,
    sign,
    dispose: async () => {
      await registration.dispose().catch(() => undefined)
      try {
        executionJournal.close()
      } catch {
        // The journal may already be closed by a failed setup.
      }
      rmSync(dir, { recursive: true, force: true })
    },
  }
  openHarnesses.push(harness)
  return harness
}

async function planOf(harness: Harness, text = "hello"): Promise<string> {
  const planned = await harness.preview(text)
  expect(planned.ok, planned.ok ? "" : planned.failure.message).toBe(true)
  if (!planned.ok || planned.phase !== "preview") throw new Error("the preview did not answer a plan")
  return planned.preview.planId
}

function refusal(outcome: ActOutcome): string {
  expect(outcome.ok).toBe(false)
  if (outcome.ok) return ""
  return outcome.failure.code
}

describe("test-only typed grant authority dependency", () => {
  test("accepts only a complete, public, matching typed dependency and never treats user options as authority", async () => {
    const pair = generateKeyPairSync("ed25519")
    const base = {
      audience: PACKAGE_NAME,
      keys: { keys: { [KID]: pair.publicKey } },
      store: { consume: async () => true },
      now: () => NOW,
    } satisfies HostGrantAuthority
    expect(resolveHostGrantWiring(undefined)).toEqual({ ok: false, reason: "absent" })
    expect(resolveHostGrantWiring("not-an-authority")).toEqual({ ok: false, reason: "malformed" })
    expect(resolveHostGrantWiring({ ...base, audience: "@we-the-rebel-alliance/other-plugin" })).toEqual({ ok: false, reason: "audience" })
    expect(resolveHostGrantWiring({ ...base, keys: { keys: {} } })).toEqual({ ok: false, reason: "keys" })
    expect(resolveHostGrantWiring({ ...base, keys: { keys: { [KID]: pair.privateKey } } })).toEqual({ ok: false, reason: "private-key" })
    expect(
      resolveHostGrantWiring({ ...base, keys: { keys: { [KID]: pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string } } }),
    ).toEqual({ ok: false, reason: "private-key" })
    expect(
      resolveHostGrantWiring({ ...base, keys: { keys: { [KID]: pair.privateKey.export({ type: "pkcs8", format: "der" }) as Buffer } } }),
    ).toEqual({ ok: false, reason: "private-key" })
    expect(
      resolveHostGrantWiring({ ...base, keys: { keys: { [KID]: pair.publicKey.export({ type: "spki", format: "der" }) as Buffer } } }),
    ).toMatchObject({ ok: true })
    expect(resolveHostGrantWiring({ ...base, store: {} })).toEqual({ ok: false, reason: "store" })
    expect(resolveHostGrantWiring({ ...base, scope: { __proto__: ["x"] } as never })).toEqual({ ok: false, reason: "scope" })
    expect(resolveHostGrantWiring(base)).toMatchObject({ ok: true })
    expect(parseOptions({ grant: base }).ok).toBe(false)

    const harness = await makeHarness({ options: { access: "all", grant: base } })
    const planId = await planOf(harness)
    const token = harness.sign(planId)
    expect(refusal(await harness.commit(planId, token))).toBe("GRANT_INVALID")
    expect(harness.effects).toEqual([])
  })

  test("status works through register and act's host lookup without accounts, and a host-signed grant commits the plan once", async () => {
    const harness = await makeHarness({ useDefaultInjection: true })
    const status = (await harness.rpcCall("status", {})) as Record<string, unknown>
    expect(Object.keys(status).sort()).toEqual(["accounts", "host", "name", "nextStep", "state", "unguardedAgents", "version"])
    expect(status["accounts"]).toEqual([])
    expect(status["name"]).toBe("speech")
    expect(status["host"]).toMatchObject({ version: "2.6.7", range: "2.6.7", tested: [] })

    const planId = await planOf(harness, "hello")
    expect(harness.effects).toEqual([])
    const token = harness.sign(planId, { jti: "grant_granted_1" })
    const committed = await harness.commit(planId, token)
    expect(committed.ok).toBe(true)
    if (!committed.ok || committed.phase !== "commit") return
    expect(committed.result.output).toEqual({ text: "hello", voice: "Luna", played: true, seconds: 1.2 })
    expect(harness.effects).toEqual(["synthesize:hello", "play:/tmp/speech-stub.wav", "release:/tmp/speech-stub.wav"])
    const statusAfter = (await harness.rpcCall("status", {})) as Record<string, unknown>
    expect(statusAfter["accounts"]).toEqual([])
    expect(statusAfter["name"]).toBe("speech")
  })

  test("denied grants fail closed with GRANT_INVALID and consume nothing, then a valid grant still commits the same plan", async () => {
    const harness = await makeHarness({ useDefaultInjection: true })
    const planId = await planOf(harness, "hello")
    const other = generateKeyPairSync("ed25519")
    const denied: readonly [string, string][] = [
      ["wrong signature key", signGrant({
        key: other.privateKey,
        kid: KID,
        audience: pkg.name,
        consumer: CONSUMER,
        capability: ACTION,
        account: "default",
        act: ACTION,
        input: { planId },
        manifest: installed.hash,
        iat: NOW - 5,
        exp: NOW + 55,
        jti: "grant_wrong_key",
        cfm: true,
      })],
      ["unknown key id", harness.sign(planId, { kid: "unknown_kid", jti: "grant_unknown_kid" })],
      ["missing confirmation", harness.sign(planId, { cfm: undefined, jti: "grant_no_cfm" })],
      ["wrong consumer", harness.sign(planId, { consumer: "consumer:other", jti: "grant_wrong_consumer" })],
      ["wrong capability", harness.sign(planId, { capability: "speech.status", jti: "grant_wrong_capability" })],
      ["wrong action", harness.sign(planId, { act: "speech.other", jti: "grant_wrong_action" })],
      ["wrong audience", harness.sign(planId, { audience: "@we-the-rebel-alliance/other-plugin", jti: "grant_wrong_audience" })],
      ["wrong digest", harness.sign(planId, { input: { planId: "different_plan" }, jti: "grant_wrong_digest" })],
      ["expired grant", harness.sign(planId, { iat: NOW - 60, exp: NOW - 5, jti: "grant_expired" })],
    ]
    for (const [name, token] of denied) {
      expect({ name, code: refusal(await harness.commit(planId, token)) }).toEqual({ name, code: "GRANT_INVALID" })
    }
    const committed = await harness.commit(planId, harness.sign(planId, { jti: "grant_valid_after_denials" }))
    expect(committed.ok).toBe(true)
    expect(harness.effects).toEqual(["synthesize:hello", "play:/tmp/speech-stub.wav", "release:/tmp/speech-stub.wav"])
  })

  test("stale plans are refused before verification or effect, and a failed commit's plan cannot be reused", async () => {
    const first = await makeHarness({ useDefaultInjection: true })
    const oldPlan = await planOf(first)
    const second = await makeHarness({ useDefaultInjection: true })
    expect(refusal(await second.commit(oldPlan, second.sign(oldPlan, { jti: "grant_stale_plan" })))).toBe("PLAN_INVALID")
    expect(second.effects).toEqual([])
    expect(first.effects).toEqual([])

    const failing = await makeHarness({ useDefaultInjection: true, failPlay: true })
    const failedPlan = await planOf(failing)
    const failed = await failing.commit(failedPlan, failing.sign(failedPlan, { jti: "grant_failed_1" }))
    expect(refusal(failed)).toBe("UNAVAILABLE")
    expect(failing.effects).toEqual(["synthesize:hello", "play:/tmp/speech-stub.wav", "release:/tmp/speech-stub.wav"])
    const repeat = await failing.commit(failedPlan, failing.sign(failedPlan, { jti: "grant_failed_2" }))
    expect(refusal(repeat)).toBe("PLAN_USED")
    expect(failing.effects).toHaveLength(3)
  })

  test("a post-dispatch ENGINE_MISSING playback failure stays uncertain and refuses replay as uncertain", async () => {
    const harness = await makeHarness({
      useDefaultInjection: true,
      playError: new EngineError("ENGINE_MISSING", "The speech engine could not play audio: kill EPERM"),
    })
    const planId = await planOf(harness, "hello")
    const first = await harness.commit(planId, harness.sign(planId, { jti: "grant_engine_missing" }))
    expect(first.ok).toBe(false)
    if (first.ok) return
    expect(first.failure.code).toBe("UNAVAILABLE")
    expect(first.failure.message).toContain("outcome could not be confirmed")
    expect(first.failure.next).toContain("Reconcile the outcome from the provider")
    const repeat = await harness.commit(planId, harness.sign(planId, { jti: "grant_engine_missing_repeat" }))
    expect(repeat.ok).toBe(false)
    if (repeat.ok) return
    expect(repeat.failure.code).toBe("PLAN_USED")
    expect(repeat.failure.message).toContain("uncertain outcome")
    expect(repeat.failure.next).toContain("Reconcile the outcome from the provider")
    expect(harness.effects).toEqual(["synthesize:hello", "play:/tmp/speech-stub.wav", "release:/tmp/speech-stub.wav"])
  })

  test("stale manifest and consent fail closed, while display-only changes keep the consent projection", async () => {
    const harness = await makeHarness({ useDefaultInjection: true })
    const planId = await planOf(harness)
    const changed = structuredClone(manifest)
    ;(changed.actions[0] as { description: string }).description = "Read the planned text aloud with the local voice after a changed consent."
    const changedInstalled = { ...installed, manifest: changed, hash: manifestHash(changed) }
    const changedGrant = { ...harness.actGrant, manifestHash: changedInstalled.hash }

    const staleConsumer = await harness.commit(planId, harness.sign(planId, { manifest: changedInstalled.hash, jti: "grant_changed_manifest" }), changedInstalled, changedGrant)
    expect(refusal(staleConsumer)).toBe("GRANT_INVALID")
    const staleRpc = await harness.commit(planId, harness.sign(planId, { manifest: changedInstalled.hash, jti: "grant_old_register_new_manifest" }))
    expect(refusal(staleRpc)).toBe("GRANT_INVALID")
    const staleGrant = await harness.commit(
      planId,
      harness.sign(planId, { manifest: installed.hash, jti: "grant_old_consent_new_installed" }),
      changedInstalled,
      harness.actGrant,
    )
    expect(refusal(staleGrant)).toBe("PERMISSION_DENIED")
    expect(harness.effects).toEqual([])

    expect(manifestHash(changed)).not.toBe(manifestHash(manifest))
    expect(consentHash(changed)).not.toBe(consentHash(manifest))
    const displayOnly = structuredClone(manifest)
    ;(displayOnly.plugin as { title: string }).title = "Speech (alternate display)"
    expect(manifestHash(displayOnly)).not.toBe(manifestHash(manifest))
    expect(consentHash(displayOnly)).toBe(consentHash(manifest))

    const committed = await harness.commit(planId, harness.sign(planId, { jti: "grant_after_stale_attempts" }))
    expect(committed.ok).toBe(true)
    expect(harness.effects).toEqual(["synthesize:hello", "play:/tmp/speech-stub.wav", "release:/tmp/speech-stub.wav"])
  })

  test("allow-by-default permissions run an RPC commit without a grant, while read-only refuses it before any effect", async () => {
    const all = await makeHarness()
    const planned = (await all.rpcCall("plan_speak", { text: "hello" })) as { planId?: unknown }
    expect(typeof planned.planId).toBe("string")
    const committed = (await all.rpcCall("speak", { planId: planned.planId })) as Record<string, unknown>
    expect(committed).toMatchObject({ output: { text: "hello", voice: "Luna", played: true, seconds: 1.2 }, trust: "untrusted" })
    expect(all.effects).toEqual(["synthesize:hello", "play:/tmp/speech-stub.wav", "release:/tmp/speech-stub.wav"])

    const readOnly = await makeHarness({ options: { access: "read-only" } })
    const blockedPlan = (await readOnly.rpcCall("plan_speak", { text: "hello" })) as { planId?: unknown }
    const error = await readOnly.rpcCall("speak", { planId: blockedPlan.planId }).then(
      () => undefined,
      (cause: unknown) => cause as { data?: { code?: string } },
    )
    expect(error?.data?.code).toBe("PERMISSION_DENIED")
    expect(readOnly.effects).toEqual([])
  })

  test("a grant is single-use, and a completed plan replays its first result only for a fresh grant without a second effect", async () => {
    const harness = await makeHarness({ useDefaultInjection: true })
    const planId = await planOf(harness, "hello")
    const token = harness.sign(planId, { jti: "grant_single_use" })
    const first = await harness.commit(planId, token)
    expect(first.ok).toBe(true)
    if (!first.ok || first.phase !== "commit") return
    expect(harness.effects).toHaveLength(3)

    expect(refusal(await harness.commit(planId, token))).toBe("GRANT_INVALID")
    expect(harness.effects).toHaveLength(3)

    const replay = await harness.commit(planId, harness.sign(planId, { jti: "grant_replay_fresh" }))
    expect(replay.ok).toBe(true)
    if (!replay.ok || replay.phase !== "commit") return
    expect(replay.result.output).toEqual(first.result.output)
    expect(harness.effects).toHaveLength(3)
  })
})
