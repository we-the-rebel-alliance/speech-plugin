// Direct tests for the public Speech synthetic fixture module.
//
// They prove the frozen complete pre-factory reference, an actually separate public contract module's own trust
// identity, exact returned identity and field comparison, opt-in newer-kit controls, deterministic permission ask
// answers with exact declared resources, malformed-call refusal, the fail-closed synthetic network adapter with no
// state or effect, and wrong-answer controls for substituted plugin, state, inputs, accounts, effects and fields. No
// generic worker, network, real engine, microphone, sound, model or provider is involved.
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticEffectInput,
  type SyntheticFetchRequest,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { manifest } from "../../src/manifest.js"
import {
  SPEECH_ASK_RESOURCES,
  SPEECH_FIXTURE_INPUTS,
  SPEECH_FIXTURE_PLUGIN_MATCHES_MANIFEST,
  SPEECH_FIXTURE_REFERENCE,
  SPEECH_FIXTURE_STATE,
  createFixture,
  speechAnswerAsk,
  speechFixtureFetch,
  speechSyntheticFixture,
} from "./synthetic-fixture.js"

type Json = Record<string, unknown>

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  const entries = Object.entries(value as Json)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`
}

/** Load the pinned contract's own synthetic fixture chunk under a query string as a genuinely separate module. */
async function separateContractFactory(): Promise<{
  readonly syntheticProviderFixture: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture
  readonly isTrustedSyntheticFixture: (value: unknown) => boolean
}> {
  const resolved = import.meta.resolve("@we-the-rebel-alliance/plugin-contract/conformance")
  const distDirectory = dirname(fileURLToPath(resolved))
  const chunks = join(distDirectory, "chunks")
  const chunk = readdirSync(chunks)
    .filter((name) => name.endsWith(".js"))
    .find((name) => {
      const text = readFileSync(join(chunks, name), "utf8")
      return text.includes("function syntheticProviderFixture") && text.includes("isTrustedSyntheticFixture")
    })
  expect(chunk).toBeDefined()
  if (chunk === undefined) throw new Error("the pinned contract exposes a synthetic fixture chunk")
  // Bun deduplicates a file URL with a query against the package's own chunk; an absolute path with the query loads
  // a genuinely separate module instance while keeping the pinned package untouched.
  return (await import(`${join(chunks, chunk)}?separate=speech-fixture`)) as {
    readonly syntheticProviderFixture: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture
    readonly isTrustedSyntheticFixture: (value: unknown) => boolean
  }
}

function contextFor(state: Json, effects: SyntheticEffectInput[]): SyntheticProviderContext {
  return {
    state,
    credentials: {},
    recordEffect(input) {
      effects.push(input)
    },
  }
}

function requestOf(overrides: Partial<SyntheticFetchRequest> = {}): SyntheticFetchRequest {
  return {
    url: "https://github.com/we-the-rebel-alliance/speech-plugin/releases/tag/v0.0.24",
    method: "GET",
    headers: {},
    body: "",
    json: null,
    ...overrides,
  }
}

function askOf(overrides: Partial<{ action: string; resources: readonly string[]; probe: string }> = {}) {
  return {
    action: "speech.speak",
    resources: [...SPEECH_ASK_RESOURCES],
    probe: "refusal",
    ...overrides,
  }
}

describe("the programmatic Speech synthetic fixture", () => {
  test("freezes the complete independent pre-factory reference and matches the account-free manifest", () => {
    expect(SPEECH_FIXTURE_PLUGIN_MATCHES_MANIFEST).toBe(true)
    expect(manifest.plugin.name).toBe("speech")
    expect(Object.hasOwn(manifest, "accounts")).toBe(false)
    expect(Object.isFrozen(SPEECH_FIXTURE_REFERENCE)).toBe(true)
    expect(Object.isFrozen(SPEECH_FIXTURE_REFERENCE.accounts)).toBe(true)
    expect(Object.isFrozen(SPEECH_FIXTURE_REFERENCE.state)).toBe(true)
    expect(Object.isFrozen(SPEECH_FIXTURE_REFERENCE.inputs)).toBe(true)
    expect(Object.isFrozen(SPEECH_FIXTURE_REFERENCE.inputs["plan_speak"])).toBe(true)
    expect(Object.isFrozen(SPEECH_FIXTURE_REFERENCE.expectedEffects)).toBe(true)
    expect(SPEECH_FIXTURE_REFERENCE).toEqual({
      plugin: "speech",
      accounts: [],
      state: {},
      inputs: { status: {}, doctor: {}, plan_speak: { text: "Fixture speech." } },
      expectedEffects: {},
    })
    expect(SPEECH_ASK_RESOURCES).toEqual(["default:speech.speak"])
    expect(Object.isFrozen(SPEECH_ASK_RESOURCES)).toBe(true)
    expect(SPEECH_FIXTURE_INPUTS).toEqual({ status: {}, doctor: {}, plan_speak: { text: "Fixture speech." } })
    expect(SPEECH_FIXTURE_STATE).toEqual({})

    const fixture = speechSyntheticFixture
    expect(createFixture()).toEqual(fixture)
    expect(isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(fixture.kind).toBe("synthetic-provider-fixture")
    expect(fixture.plugin).toBe(SPEECH_FIXTURE_REFERENCE.plugin)
    expect(fixture.accounts).toEqual(SPEECH_FIXTURE_REFERENCE.accounts)
    expect(fixture.state).toEqual(SPEECH_FIXTURE_REFERENCE.state)
    expect(fixture.inputs).toEqual(SPEECH_FIXTURE_REFERENCE.inputs)
    expect(fixture.expectedEffects).toEqual(SPEECH_FIXTURE_REFERENCE.expectedEffects)
    expect(Object.keys(fixture.inputs).sort()).toEqual(["doctor", "plan_speak", "status"])
    expect(JSON.stringify(fixture.inputs)).not.toContain("account")
    expect(canonical(fixture)).not.toContain("options")
    expect(canonical(fixture)).not.toContain("mcpStatus")
    expect(Object.isFrozen(fixture.state)).toBe(true)
    expect(Object.isFrozen(fixture.inputs)).toBe(true)
    expect(Object.isFrozen(fixture.expectedEffects)).toBe(true)
  })

  test("captures a frozen reference before invoking an actually separate public factory and returns its exact identity", async () => {
    const referenceBefore = clone(SPEECH_FIXTURE_REFERENCE)
    const second = await separateContractFactory()
    expect(second.syntheticProviderFixture).not.toBe(syntheticProviderFixture)

    let calls = 0
    let captured: Json | undefined
    let produced: SyntheticProviderFixture | undefined
    const factory = (spec: SyntheticProviderFixtureSpec): SyntheticProviderFixture => {
      calls += 1
      const ask = spec.answerAsk as (input: ReturnType<typeof askOf>) => string
      captured = {
        plugin: spec.plugin,
        accounts: clone(spec.accounts),
        state: clone(spec.state),
        inputs: clone(spec.inputs),
        expectedEffects: clone(spec.expectedEffects),
        hasFetch: typeof (spec as unknown as { readonly fetch?: unknown }).fetch === "function",
        hasAnswerAsk: typeof spec.answerAsk === "function",
        refusalDecision: ask(askOf({ probe: "refusal" })),
        approvalDecision: ask(askOf({ probe: "approval" })),
      }
      produced = second.syntheticProviderFixture(spec)
      return produced
    }
    const fixture = createFixture(factory, {}, second.isTrustedSyntheticFixture)
    expect(calls).toBe(1)
    expect(produced).toBeDefined()
    if (produced === undefined) throw new Error("the injected factory produced no fixture")
    expect(fixture).toBe(produced)
    expect(second.isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(isTrustedSyntheticFixture(fixture)).toBe(false)
    expect(canonical(SPEECH_FIXTURE_REFERENCE)).toBe(canonical(referenceBefore))
    expect(captured).toEqual({
      plugin: "speech",
      accounts: [],
      state: {},
      inputs: referenceBefore.inputs,
      expectedEffects: {},
      hasFetch: true,
      hasAnswerAsk: true,
      refusalDecision: "deny",
      approvalDecision: "approve",
    })
    expect(canonical(fixture)).toBe(canonical(clone(speechSyntheticFixture)))
    expect(fixture.plugin).toBe("speech")
    expect(fixture.accounts).toEqual([])
    expect(fixture.state).toEqual({})
    expect(fixture.inputs).toEqual(referenceBefore.inputs)
    expect(fixture.expectedEffects).toEqual({})
    expect(isTrustedSyntheticFixture(createFixture())).toBe(true)
    expect(canonical(createFixture())).toBe(canonical(fixture))
  })

  test("rejects substituted, untrusted or mutated factory results and keeps controls opt-in", async () => {
    const second = await separateContractFactory()
    expect(() => createFixture(second.syntheticProviderFixture)).toThrow(/SYNTHETIC_FIXTURE_UNTRUSTED/)
    expect(() => createFixture("not-a-factory" as never)).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    expect(() => createFixture(syntheticProviderFixture, {}, "not-a-verifier" as never)).toThrow(/SYNTHETIC_FIXTURE_INVALID/)

    const good = speechSyntheticFixture
    const wrongPlugin = syntheticProviderFixture({
      plugin: "other",
      accounts: good.accounts,
      state: good.state,
      inputs: good.inputs,
      expectedEffects: good.expectedEffects,
    })
    const wrongInputs = () =>
      createFixture((spec) =>
        syntheticProviderFixture({
          ...spec,
          inputs: { ...spec.inputs, plan_speak: { text: "Other speech." } },
        }),
      )
    const wrongState = () =>
      createFixture((spec) =>
        syntheticProviderFixture({
          ...spec,
          state: { local: { played: [] } },
        }),
      )
    const wrongAccounts = () =>
      createFixture((spec) =>
        syntheticProviderFixture({
          ...spec,
          accounts: [{ alias: "work", credential: "synthetic-speech-work" }],
        }),
      )
    const wrongEffects = () =>
      createFixture((spec) =>
        syntheticProviderFixture({
          ...spec,
          expectedEffects: {
            speak: {
              operation: "speech.speak",
              account: "default",
              target: "Fixture speech.",
              state: { path: ["played"], after: { text: "Fixture speech." } },
            },
          },
        }),
      )
    const accepted = (): boolean => true
    const extraField = () =>
      createFixture(
        ((spec: SyntheticProviderFixtureSpec) => ({
          ...syntheticProviderFixture(spec),
          extra: true,
        })) as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture,
        {},
        accepted,
      )
    const wrongOptions = () =>
      createFixture(
        ((spec: SyntheticProviderFixtureSpec) => ({
          ...syntheticProviderFixture(spec),
          options: { voice: "Injected Voice" },
        })) as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture,
        { options: { voice: "Fixture Voice" } },
        accepted,
      )
    const wrongMcpStatus = () =>
      createFixture(
        ((spec: SyntheticProviderFixtureSpec) => ({
          ...syntheticProviderFixture(spec),
          mcpStatus: { "speech-fixture": { status: "connected" } },
        })) as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture,
        { mcpStatus: { "speech-fixture": { status: "disabled" } } },
        accepted,
      )
    const forged = {
      kind: "synthetic-provider-fixture",
      plugin: "speech",
      accounts: [],
      state: {},
      inputs: clone(SPEECH_FIXTURE_REFERENCE.inputs),
      expectedEffects: {},
    } as unknown as SyntheticProviderFixture
    const fakeMarker = { ...forged, trusted: true } as unknown as SyntheticProviderFixture
    const mutating = () =>
      createFixture((spec) => {
        const inputs = (spec as unknown as { inputs: Record<string, unknown> }).inputs
        inputs["plan_speak"] = { text: "Other speech." }
        return syntheticProviderFixture(spec)
      })
    const cases: readonly { readonly label: string; readonly action: () => unknown; readonly pattern: RegExp }[] = [
      { label: "wrong plugin", action: () => createFixture(() => wrongPlugin), pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "wrong inputs", action: wrongInputs, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "wrong state", action: wrongState, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "wrong accounts", action: wrongAccounts, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "fabricated effects", action: wrongEffects, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "unexpected extra field", action: extraField, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "changed options", action: wrongOptions, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "changed mcpStatus", action: wrongMcpStatus, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "plain untrusted fixture", action: () => createFixture(() => forged), pattern: /SYNTHETIC_FIXTURE_UNTRUSTED/u },
      { label: "fake trust marker", action: () => createFixture(() => fakeMarker), pattern: /SYNTHETIC_FIXTURE_UNTRUSTED/u },
      { label: "wrong kind", action: () => createFixture(() => ({ kind: "wrong", plugin: "speech" }) as never), pattern: /SYNTHETIC_FIXTURE_UNTRUSTED|SYNTHETIC_FIXTURE_INVALID/u },
      { label: "mutating supplied spec", action: mutating, pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "custom verifier on wrong plugin", action: () => createFixture(() => wrongPlugin, {}, accepted), pattern: /SYNTHETIC_FIXTURE_INVALID/u },
    ]
    for (const item of cases) expect(() => item.action(), item.label).toThrow(item.pattern)

    const options = { voice: "Fixture Voice", language: "en" }
    const mcpStatus = { "speech-fixture": { status: "connected" as const } }
    let injectedSpec: Json | undefined
    const injected = createFixture(
      (spec) => {
        injectedSpec = spec as unknown as Json
        return syntheticProviderFixture(spec)
      },
      { options, mcpStatus },
    )
    expect(isTrustedSyntheticFixture(injected)).toBe(true)
    expect(injectedSpec?.["options"]).toEqual(options)
    expect(injectedSpec?.["mcpStatus"]).toEqual(mcpStatus)
    options.voice = "Changed Later"
    const injectedOptions = injectedSpec?.["options"] as Json | undefined
    expect(injectedOptions?.["voice"]).toBe("Fixture Voice")
    expect(injectedSpec?.["plugin"]).toBe("speech")

    let overloadedSpec: Json | undefined
    const overloaded = createFixture({
      options: { voice: "Overload Voice" },
    })
    expect(isTrustedSyntheticFixture(overloaded)).toBe(true)
    const overloadedFactory = createFixture(
      (spec) => {
        overloadedSpec = spec as unknown as Json
        return syntheticProviderFixture(spec)
      },
      { options: { voice: "Overload Voice" } },
    )
    expect(isTrustedSyntheticFixture(overloadedFactory)).toBe(true)
    expect(overloadedSpec?.["options"]).toEqual({ voice: "Overload Voice" })
  })

  test("rejects malformed controls and authority options without widening permissions", () => {
    const invalidControls: readonly { readonly label: string; readonly make: () => unknown }[] = [
      { label: "null controls", make: () => createFixture(null as never) },
      { label: "array controls", make: () => createFixture([] as never) },
      { label: "unknown control key", make: () => createFixture({ permission: { allow: "*" } } as never) },
      { label: "null options", make: () => createFixture({ options: null as never }) },
      { label: "array options", make: () => createFixture({ options: [] as never }) },
      { label: "access option", make: () => createFixture({ options: { access: "all" } }) },
      { label: "accounts option", make: () => createFixture({ options: { accounts: {} } }) },
      { label: "allowUntestedHost option", make: () => createFixture({ options: { allowUntestedHost: true } }) },
      { label: "execution option", make: () => createFixture({ options: { execution: {} } }) },
      { label: "nested reserved option", make: () => createFixture({ options: { nested: { access: "all" } } }) },
      { label: "constructor option", make: () => createFixture({ options: { constructor: "x" } }) },
      { label: "null mcpStatus", make: () => createFixture({ mcpStatus: null as never }) },
      { label: "array mcpStatus", make: () => createFixture({ mcpStatus: [] as never }) },
      { label: "invalid mcp status", make: () => createFixture({ mcpStatus: { "speech-fixture": { status: "broken" } } as never }) },
      { label: "failed mcp status without error", make: () => createFixture({ mcpStatus: { "speech-fixture": { status: "failed" } } as never }) },
      { label: "failed mcp status with extra field", make: () => createFixture({ mcpStatus: { "speech-fixture": { status: "failed", error: "synthetic", extra: true } } as never }) },
      { label: "connected mcp status with extra field", make: () => createFixture({ mcpStatus: { "speech-fixture": { status: "connected", error: "synthetic" } } as never }) },
    ]
    for (const item of invalidControls) {
      expect(() => item.make(), item.label).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    }
  })

  test("answers only exact speech.speak asks with exact resources and rejects malformed resources", () => {
    const before = askOf({ probe: "refusal" })
    expect(speechAnswerAsk(before as never)).toBe("deny")
    expect(before).toEqual(askOf({ probe: "refusal" }))
    for (const probe of ["normal", "approval", "repeat", "uncertain"] as const) {
      expect(speechAnswerAsk(askOf({ probe }) as never)).toBe("approve")
      expect(speechAnswerAsk(askOf({ probe }) as never)).toBe("approve")
    }
    const invalid: readonly unknown[] = [
      null,
      {},
      askOf({ action: "speech.plan_speak" }),
      askOf({ action: "other.speak" }),
      askOf({ resources: [] }),
      askOf({ resources: ["*"] }),
      askOf({ resources: ["work:speech.speak"] }),
      askOf({ resources: ["default:speech.plan_speak"] }),
      askOf({ resources: ["default:speech.speak", "default:speech.speak"] }),
      askOf({ resources: ["default:speech.speak", "default:speech.status"] }),
      askOf({ resources: "not-a-list" as never }),
      askOf({ resources: [1] as never }),
      askOf({ resources: [""] }),
      askOf({ probe: "bogus" }),
      { ...askOf(), extra: true },
    ]
    for (const ask of invalid) expect(() => speechAnswerAsk(ask as never), JSON.stringify(ask)).toThrow(/INPUT_INVALID/)
  })

  test("the fail-closed synthetic network adapter rejects every request with no state or effect", () => {
    const state = clone(SPEECH_FIXTURE_STATE) as Json
    const before = clone(state)
    const effects: SyntheticEffectInput[] = []
    const context = contextFor(state, effects)
    const attempts: SyntheticFetchRequest[] = []
    const requests = [
      requestOf(),
      requestOf({ method: "POST", url: "https://huggingface.co/fixture/model", body: "synthetic" }),
      requestOf({ method: "GET", url: "https://example.invalid/unexpected" }),
    ]
    for (const request of requests) {
      const frozen = clone(request)
      attempts.push(frozen)
      expect(() => speechFixtureFetch(request, context), `${request.method} ${request.url}`).toThrow(/UNAVAILABLE/)
      expect(request).toEqual(frozen)
      expect(state).toEqual(before)
      expect(effects).toEqual([])
    }
    expect(attempts).toHaveLength(3)
    expect(state).toEqual(before)
    expect(effects).toEqual([])
  })

  test("the synthetic network adapter rejects malformed requests and contexts before any effect", () => {
    const state = clone(SPEECH_FIXTURE_STATE) as Json
    const effects: SyntheticEffectInput[] = []
    const context = contextFor(state, effects)
    const bad = [
      () => speechFixtureFetch(null as never, context),
      () => speechFixtureFetch([] as never, context),
      () => speechFixtureFetch({ ...requestOf(), method: 1 } as never, context),
      () => speechFixtureFetch({ ...requestOf(), method: "   " }, context),
      () => speechFixtureFetch({ ...requestOf(), url: 1 } as never, context),
      () => speechFixtureFetch({ ...requestOf(), url: "" }, context),
      () => speechFixtureFetch(requestOf(), null as never),
      () => speechFixtureFetch(requestOf(), { state, credentials: {} } as never),
      () => speechFixtureFetch(requestOf(), { state: [], credentials: {}, recordEffect() {} } as never),
    ]
    for (const attempt of bad) {
      expect(attempt).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    }
    expect(state).toEqual({})
    expect(effects).toEqual([])
  })
})
