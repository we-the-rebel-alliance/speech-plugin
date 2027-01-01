// Direct tests for the programmatic Speech synthetic fixture.
//
// They prove the trusted fixture shape, factory identity delegation, opt-in newer-kit controls, the exact positive
// inputs, deterministic permission ask answers, strict malformed-call refusal, the fail-closed synthetic network
// adapter with no state or effect, and that no provider mutation effect is fabricated for local playback. No generic
// worker, network, real engine, microphone, sound, model or provider is involved.
import { describe, expect, test } from "bun:test"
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
  SPEECH_FIXTURE_INPUTS,
  SPEECH_FIXTURE_STATE,
  createFixture,
  speechAnswerAsk,
  speechFixtureFetch,
  speechSyntheticFixture,
} from "./synthetic-fixture.js"

type Json = Record<string, unknown>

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

describe("the programmatic Speech synthetic fixture", () => {
  test("is trusted, matches the account-free manifest and declares no fabricated provider mutation", () => {
    const fixture = speechSyntheticFixture
    expect(createFixture()).toEqual(fixture)
    expect(isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(fixture.kind).toBe("synthetic-provider-fixture")
    expect(fixture.plugin).toBe(manifest.plugin.name)
    expect(fixture.plugin).toBe("speech")
    expect(Object.hasOwn(manifest, "accounts")).toBe(false)
    expect(fixture.accounts).toEqual([])
    expect(fixture.state).toEqual(SPEECH_FIXTURE_STATE)
    expect(fixture.state).toEqual({})
    expect(fixture.inputs).toEqual({
      status: {},
      doctor: {},
      plan_speak: { text: "Fixture speech." },
    })
    expect(fixture.inputs).toEqual(SPEECH_FIXTURE_INPUTS)
    expect(Object.keys(fixture.inputs).sort()).toEqual(["doctor", "plan_speak", "status"])
    expect(JSON.stringify(fixture.inputs)).not.toContain("account")
    expect(fixture.expectedEffects).toEqual({})
    expect(Object.isFrozen(fixture.state)).toBe(true)
    expect(Object.isFrozen(fixture.inputs)).toBe(true)
    expect(Object.isFrozen(fixture.expectedEffects)).toBe(true)
  })

  test("delegates trust to the injected public factory and keeps newer-kit controls opt-in", () => {
    let defaultSpec: Json | undefined
    const defaultAgain = createFixture((spec) => {
      defaultSpec = spec as unknown as Json
      return syntheticProviderFixture(spec)
    })
    expect(isTrustedSyntheticFixture(defaultAgain)).toBe(true)
    expect(defaultSpec).toBeDefined()
    expect(defaultSpec).not.toHaveProperty("options")
    expect(defaultSpec).not.toHaveProperty("mcpStatus")
    expect(Object.keys(defaultSpec ?? {}).sort()).toEqual(["accounts", "answerAsk", "expectedEffects", "fetch", "inputs", "plugin", "state"])
    expect(defaultSpec?.["plugin"]).toBe("speech")
    expect(defaultSpec?.["accounts"]).toEqual([])
    expect(defaultSpec?.["expectedEffects"]).toEqual({})
    expect(defaultSpec?.["state"]).toEqual({})
    expect(defaultSpec?.["inputs"]).toEqual(SPEECH_FIXTURE_INPUTS)

    const sentinel = { kind: "external-kit-fixture", trustedBy: "caller" } as unknown as SyntheticProviderFixture
    let sentinelSpec: Json | undefined
    const returned = createFixture((spec) => {
      sentinelSpec = spec as unknown as Json
      return sentinel
    })
    expect(returned).toBe(sentinel)
    expect(isTrustedSyntheticFixture(returned)).toBe(false)
    expect(sentinelSpec?.["plugin"]).toBe("speech")
    expect(sentinelSpec?.["expectedEffects"]).toEqual({})

    const plainReturned = createFixture((spec) => ({ ...syntheticProviderFixture(spec) }) as SyntheticProviderFixture)
    expect(isTrustedSyntheticFixture(plainReturned)).toBe(false)

    const options = { voice: "Fixture Voice", language: "en" }
    const mcpStatus = { "speech-fixture": { status: "connected" as const } }
    let injectedSpec: Json | undefined
    const injected = createFixture(
      ((spec: SyntheticProviderFixtureSpec) => {
        injectedSpec = spec as unknown as Json
        return syntheticProviderFixture(spec)
      }) as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture,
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
      ((spec: SyntheticProviderFixtureSpec) => {
        overloadedSpec = spec as unknown as Json
        return syntheticProviderFixture(spec)
      }) as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture,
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

  test("answers only speech.speak asks deterministically and rejects malformed asks", () => {
    const before = { action: "speech.speak", resources: ["*"], probe: "refusal" }
    expect(speechAnswerAsk(before as never)).toBe("deny")
    expect(before).toEqual({ action: "speech.speak", resources: ["*"], probe: "refusal" })
    for (const probe of ["normal", "approval", "repeat", "uncertain"] as const) {
      expect(speechAnswerAsk({ action: "speech.speak", resources: ["*"], probe })).toBe("approve")
    }
    const invalid: readonly unknown[] = [
      null,
      {},
      { action: "speech.plan_speak", resources: ["*"], probe: "approval" },
      { action: "other.speak", resources: ["*"], probe: "approval" },
      { action: "speech.speak", resources: "not-a-list", probe: "approval" },
      { action: "speech.speak", resources: [1], probe: "approval" },
      { action: "speech.speak", resources: [""], probe: "approval" },
      { action: "speech.speak", resources: ["*"], probe: "bogus" },
      { action: "speech.speak", resources: ["*"], probe: "refusal", extra: true },
    ]
    for (const ask of invalid) {
      expect(() => speechAnswerAsk(ask as never)).toThrow(/INPUT_INVALID/)
    }
    expect(() => speechAnswerAsk({ action: "speech.speak", resources: ["*"], probe: "refusal", extra: true } as never)).toThrow(/INPUT_INVALID/)
  })

  test("the fail-closed synthetic network adapter rejects every request with no state or effect", () => {
    const state = structuredClone(SPEECH_FIXTURE_STATE) as Json
    const before = structuredClone(state)
    const effects: SyntheticEffectInput[] = []
    const context = contextFor(state, effects)
    const attempts: SyntheticFetchRequest[] = []
    const requests = [
      requestOf(),
      requestOf({ method: "POST", url: "https://huggingface.co/fixture/model", body: "synthetic" }),
      requestOf({ method: "GET", url: "https://example.invalid/unexpected" }),
    ]
    for (const request of requests) {
      const frozen = structuredClone(request)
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
    const state = structuredClone(SPEECH_FIXTURE_STATE) as Json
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
