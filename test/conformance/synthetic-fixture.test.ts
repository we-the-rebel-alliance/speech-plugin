// Direct tests for the public Speech synthetic fixture module.
//
// They prove the frozen complete pre-factory reference and spec (including callbacks and controls), a genuinely
// separate public contract module graph with isolated introspection of its hidden callbacks, one-argument external
// factory support, exact returned identity and field comparison, opt-in newer-kit controls, deterministic permission
// ask answers with exact declared resources, malformed-call refusal, the fail-closed synthetic network adapter with no
// state or effect, and wrong-answer controls for substituted plugin, state, inputs, accounts, effects, options,
// callbacks and hidden fields. No generic worker, network, real engine, microphone, sound, model or provider is
// involved.
import { afterAll, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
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
const scratch = mkdtempSync(join(tmpdir(), "speech-fixture-contract-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  const entries = Object.entries(value as Json)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`
}

function deepFrozen(value: unknown): boolean {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return true
  if (!Object.isFrozen(value)) return false
  if (typeof value === "function") return true
  return Reflect.ownKeys(value).every((key) => {
    if (Array.isArray(value) && key === "length") return true
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    return descriptor !== undefined && "value" in descriptor && descriptor.enumerable && deepFrozen(descriptor.value)
  })
}

interface SeparateContract {
  readonly syntheticProviderFixture: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture
  readonly isTrustedSyntheticFixture: (value: unknown) => boolean
  readonly observeRealFixture?: (fixture: unknown) => {
    readonly serialized: Record<string, unknown>
    readonly adapters: {
      readonly fetch?: unknown
      readonly answerAsk?: unknown
      readonly mcpCall?: unknown
    }
  }
  readonly syntheticFixtureSpec?: (fixture: unknown) => SyntheticProviderFixtureSpec | undefined
}

/** Copy the exact public kit into an isolated directory; optionally add test-only observer exports to its own chunk. */
async function loadSeparateContract(name: string, instrument: boolean): Promise<SeparateContract> {
  const sourceDist = dirname(fileURLToPath(import.meta.resolve("@we-the-rebel-alliance/plugin-contract/conformance")))
  const directory = join(scratch, name)
  cpSync(sourceDist, directory, { recursive: true })
  const chunks = join(directory, "chunks")
  const files = readdirSync(chunks)
    .filter((file) => file.endsWith(".js"))
    .map((file) => join(chunks, file))
  const entries = files.filter((file) => readFileSync(file, "utf8").includes("function serializeSyntheticFixture("))
  expect(entries.length).toBe(1)
  if (entries.length !== 1) throw new Error("the pinned contract exposes one synthetic fixture chunk")
  if (instrument) {
    appendFileSync(entries[0]!, "\nexport { serializeSyntheticFixture as observeRealFixture, syntheticFixtureSpec as observeFixtureSpec };\n")
  }
  const mod = (await import(pathToFileURL(join(directory, "conformance.js")).href)) as SeparateContract
  expect(mod.syntheticProviderFixture).not.toBe(syntheticProviderFixture)
  if (!instrument) return mod
  const observer = (await import(pathToFileURL(entries[0]!).href)) as {
    readonly observeRealFixture: NonNullable<SeparateContract["observeRealFixture"]>
    readonly observeFixtureSpec: NonNullable<SeparateContract["syntheticFixtureSpec"]>
  }
  return { ...mod, observeRealFixture: observer.observeRealFixture, syntheticFixtureSpec: observer.observeFixtureSpec }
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

interface BoundaryInspection {
  readonly trusted: boolean
  readonly publicOK: boolean
  readonly dataOK: boolean
  readonly callbacksOK: boolean
  readonly combined: boolean
}

function boundaryExpected(spec: SyntheticProviderFixtureSpec): { readonly serialized: Json; readonly adapters: Record<string, unknown> } {
  const extended = spec as unknown as { readonly mcp?: { readonly tools?: readonly unknown[]; readonly call?: unknown } }
  const adapters: Record<string, unknown> = {}
  if (spec.fetch !== undefined) adapters["fetch"] = spec.fetch
  if (spec.answerAsk !== undefined) adapters["answerAsk"] = spec.answerAsk
  if (extended.mcp?.call !== undefined) adapters["mcpCall"] = extended.mcp.call
  return {
    serialized: {
      plugin: "speech",
      accounts: [],
      state: {},
      inputs: SPEECH_FIXTURE_REFERENCE.inputs,
      expectedEffects: {},
      mcpTools: structuredClone(extended.mcp?.tools ?? []),
      hasFetch: spec.fetch !== undefined,
      hasAnswerAsk: spec.answerAsk !== undefined,
      hasMcp: extended.mcp !== undefined,
      hasMcpCall: extended.mcp?.call !== undefined,
    },
    adapters,
  }
}

function inspectBoundary(
  fixture: SyntheticProviderFixture,
  expected: { readonly serialized: Json; readonly adapters: Record<string, unknown> },
  probe: SeparateContract,
  clean: SeparateContract,
): BoundaryInspection {
  const publicFields = Object.fromEntries(
    Reflect.ownKeys(fixture)
      .filter((key): key is string => typeof key === "string")
      .map((key) => [key, Object.getOwnPropertyDescriptor(fixture, key)?.value]),
  )
  const publicOK = deepFrozen(fixture) && canonical(publicFields) === canonical(speechSyntheticFixture)
  const trusted =
    probe.isTrustedSyntheticFixture(fixture) &&
    !isTrustedSyntheticFixture(fixture) &&
    !clean.isTrustedSyntheticFixture(fixture)
  if (!trusted) return { trusted, publicOK, dataOK: false, callbacksOK: false, combined: false }
  const observed = probe.observeRealFixture?.(fixture)
  if (observed === undefined) return { trusted, publicOK, dataOK: false, callbacksOK: false, combined: false }
  const observedAdapters = observed.adapters as Record<string, unknown>
  const expectedKeys = Object.keys(expected.adapters).sort()
  const observedKeys = Object.keys(observedAdapters).sort()
  const callbacksOK =
    canonical(expectedKeys) === canonical(observedKeys) &&
    expectedKeys.every((key) => observedAdapters[key] === expected.adapters[key])
  const dataOK = canonical(observed.serialized) === canonical(expected.serialized)
  return { trusted, publicOK, dataOK, callbacksOK, combined: publicOK && dataOK && callbacksOK }
}

function snapshotSpec(spec: SyntheticProviderFixtureSpec): Json {
  return structuredClone({
    plugin: spec.plugin,
    accounts: spec.accounts ?? [],
    state: spec.state ?? {},
    inputs: spec.inputs ?? {},
    expectedEffects: spec.expectedEffects ?? {},
    hasOptions: Object.hasOwn(spec, "options"),
    hasMcpStatus: Object.hasOwn(spec, "mcpStatus"),
    hasMcp: (spec as unknown as { readonly mcp?: unknown }).mcp !== undefined,
    answerAsk: spec.answerAsk === speechAnswerAsk,
    fetch: spec.fetch === speechFixtureFetch,
  })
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
    expect(deepFrozen(fixture)).toBe(true)
  })

  test("accepts a genuinely separate public factory with one argument and observes its hidden callbacks", async () => {
    const referenceBefore = clone(SPEECH_FIXTURE_REFERENCE)
    const clean = await loadSeparateContract("clean", false)
    const observed = await loadSeparateContract("observed", true)

    for (const [name, contract] of [["clean", clean], ["observed", observed]] as const) {
      const fixture = createFixture(contract.syntheticProviderFixture)
      expect(contract.isTrustedSyntheticFixture(fixture), `${name} trusts its own result`).toBe(true)
      expect(isTrustedSyntheticFixture(fixture), `${name} is a separate module instance`).toBe(false)
      expect(deepFrozen(fixture), `${name} fixture is frozen`).toBe(true)
      expect(fixture.kind).toBe("synthetic-provider-fixture")
      expect(fixture.plugin).toBe("speech")
      expect(fixture.accounts).toEqual([])
      expect(fixture.state).toEqual({})
      expect(fixture.inputs).toEqual(referenceBefore.inputs)
      expect(fixture.expectedEffects).toEqual({})
      expect(canonical(fixture)).toBe(canonical(clone(speechSyntheticFixture)))
    }

    const observedFixture = createFixture(observed.syntheticProviderFixture)
    expect(observed.syntheticFixtureSpec?.(observedFixture)).toBeDefined()
    const observedSerialized = observed.observeRealFixture?.(observedFixture)
    expect(observedSerialized).toBeDefined()
    if (observedSerialized === undefined) throw new Error("the isolated observer did not expose the hidden fixture data")
    expect(observedSerialized.adapters.answerAsk).toBe(speechAnswerAsk)
    expect(observedSerialized.adapters.fetch).toBe(speechFixtureFetch)
    expect(observedSerialized.adapters.mcpCall).toBeUndefined()
    expect(observedSerialized.serialized).toMatchObject({
      plugin: "speech",
      accounts: [],
      state: {},
      inputs: referenceBefore.inputs,
      expectedEffects: {},
      hasFetch: true,
      hasAnswerAsk: true,
      hasMcp: false,
      hasMcpCall: false,
    })
    expect(Object.hasOwn(observedSerialized.serialized, "uncertain")).toBe(false)
    expect(canonical(SPEECH_FIXTURE_REFERENCE)).toBe(canonical(referenceBefore))
  })

  test("freezes the complete spec including callbacks and controls before factory invocation", async () => {
    const clean = await loadSeparateContract("freeze-clean", false)
    const options = { voice: "Fixture Voice", language: "en" }
    const mcpStatus = { "speech-fixture": { status: "connected" as const } }
    let seen: SyntheticProviderFixtureSpec | undefined
    let produced: SyntheticProviderFixture | undefined
    const fixture = createFixture(
      (spec) => {
        seen = spec
        expect(deepFrozen(spec)).toBe(true)
        expect(Object.isFrozen(spec.answerAsk)).toBe(true)
        expect(Object.isFrozen(spec.fetch)).toBe(true)
        expect((spec as unknown as { readonly options?: unknown }).options).toEqual(options)
        expect(Object.isFrozen((spec as unknown as { readonly options?: unknown }).options)).toBe(true)
        expect((spec as unknown as { readonly mcpStatus?: unknown }).mcpStatus).toEqual(mcpStatus)
        expect(Object.isFrozen((spec as unknown as { readonly mcpStatus?: unknown }).mcpStatus)).toBe(true)
        produced = clean.syntheticProviderFixture(spec)
        return produced
      },
      { options, mcpStatus },
    )
    expect(seen).toBeDefined()
    expect(produced).toBeDefined()
    if (produced === undefined) throw new Error("the injected factory produced no fixture")
    expect(fixture).toBe(produced)
    expect(clean.isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(isTrustedSyntheticFixture(fixture)).toBe(false)
    expect(seen?.answerAsk).toBe(speechAnswerAsk)
    expect(seen?.fetch).toBe(speechFixtureFetch)
    expect((seen as unknown as { readonly options?: unknown }).options).toEqual(options)
    expect((seen as unknown as { readonly mcpStatus?: unknown }).mcpStatus).toEqual(mcpStatus)
    expect(seen?.plugin).toBe("speech")
    expect(seen?.accounts).toEqual([])
    expect(seen?.state).toEqual({})
    expect(seen?.inputs).toEqual(SPEECH_FIXTURE_REFERENCE.inputs)
    expect(seen?.expectedEffects).toEqual({})
    options.voice = "Changed Later"
    expect((seen as unknown as { readonly options?: { readonly voice?: string } }).options?.voice).toBe("Fixture Voice")

    let capturedWithoutControls: Json | undefined
    const plain = createFixture((spec) => {
      capturedWithoutControls = spec as unknown as Json
      return clean.syntheticProviderFixture(spec)
    })
    expect(clean.isTrustedSyntheticFixture(plain)).toBe(true)
    expect(capturedWithoutControls).toBeDefined()
    expect(capturedWithoutControls).not.toHaveProperty("options")
    expect(capturedWithoutControls).not.toHaveProperty("mcpStatus")
    expect(deepFrozen(capturedWithoutControls)).toBe(true)
  })

  test("accepts frozen empty options and mcpStatus defaults returned when controls are omitted", () => {
    const factory = ((spec: SyntheticProviderFixtureSpec) => {
      const base = syntheticProviderFixture(spec)
      const copy = { ...base, options: Object.freeze({}), mcpStatus: Object.freeze({}) }
      return Object.freeze(copy) as SyntheticProviderFixture
    }) as never
    const result = createFixture(factory)
    expect(Object.getOwnPropertyDescriptor(result, "options")?.value).toEqual({})
    expect(Object.getOwnPropertyDescriptor(result, "mcpStatus")?.value).toEqual({})
    expect(Object.isFrozen(Object.getOwnPropertyDescriptor(result, "options")?.value)).toBe(true)
    expect(Object.isFrozen(Object.getOwnPropertyDescriptor(result, "mcpStatus")?.value)).toBe(true)
    expect(isTrustedSyntheticFixture(result)).toBe(false)
    expect(deepFrozen(result)).toBe(true)

    const withOptions = createFixture(
      ((spec: SyntheticProviderFixtureSpec) => {
        const base = syntheticProviderFixture(spec)
        const copy = { ...base, options: Object.freeze({ voice: "Fixture Voice" }), mcpStatus: Object.freeze({}) }
        return Object.freeze(copy) as SyntheticProviderFixture
      }) as never,
      { options: { voice: "Fixture Voice" } },
    )
    expect(Object.getOwnPropertyDescriptor(withOptions, "options")?.value).toEqual({ voice: "Fixture Voice" })
    expect(Object.getOwnPropertyDescriptor(withOptions, "mcpStatus")?.value).toEqual({})
  })

  test("allows an unchanged genuine wrapper and independently catches hidden callback, tool and ownership substitution", async () => {
    const clean = await loadSeparateContract("boundary-clean", false)
    const probe = await loadSeparateContract("boundary-probe", true)

    let localSpec: SyntheticProviderFixtureSpec | undefined
    const localWrapped = createFixture((spec) => {
      localSpec = spec
      return syntheticProviderFixture(spec)
    })
    expect(isTrustedSyntheticFixture(localWrapped)).toBe(true)
    expect(canonical(localWrapped)).toBe(canonical(speechSyntheticFixture))
    expect(localSpec).toBeDefined()
    if (localSpec === undefined) throw new Error("the local wrapper received no spec")
    expect(deepFrozen(localSpec)).toBe(true)
    expect(snapshotSpec(localSpec)).toEqual({
      plugin: "speech",
      accounts: [],
      state: {},
      inputs: SPEECH_FIXTURE_REFERENCE.inputs,
      expectedEffects: {},
      hasOptions: false,
      hasMcpStatus: false,
      hasMcp: false,
      answerAsk: true,
      fetch: true,
    })

    let originalSpec: SyntheticProviderFixtureSpec | undefined
    let originalExpected: ReturnType<typeof boundaryExpected> | undefined
    let produced: SyntheticProviderFixture | undefined
    const unchanged = createFixture((spec) => {
      originalSpec = spec
      originalExpected = boundaryExpected(spec)
      produced = probe.syntheticProviderFixture(spec)
      return produced
    })
    if (originalSpec === undefined || originalExpected === undefined || produced === undefined) {
      throw new Error("the genuine wrapper did not produce a fixture")
    }
    const specBefore = snapshotSpec(originalSpec)
    expect(unchanged).toBe(produced)
    expect(inspectBoundary(unchanged, originalExpected, probe, clean)).toEqual({
      trusted: true,
      publicOK: true,
      dataOK: true,
      callbacksOK: true,
      combined: true,
    })
    expect(snapshotSpec(originalSpec)).toEqual(specBefore)
    expect(originalSpec.answerAsk).toBe(speechAnswerAsk)
    expect(originalSpec.fetch).toBe(speechFixtureFetch)
    expect(deepFrozen(originalSpec)).toBe(true)

    const hiddenCases: readonly {
      readonly name: string
      readonly mutate: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixtureSpec
      readonly component: "dataOK" | "callbacksOK"
    }[] = [
      {
        name: "answerAsk callback",
        mutate: (spec) => ({ ...spec, answerAsk: () => "approve" }),
        component: "callbacksOK",
      },
      {
        name: "fetch callback",
        mutate: (spec) => ({ ...spec, fetch: () => ({ status: 200, body: {} }) }),
        component: "callbacksOK",
      },
      {
        name: "MCP call callback",
        mutate: (spec) => ({ ...spec, mcp: { tools: [], call: () => null } }),
        component: "callbacksOK",
      },
      {
        name: "MCP tools",
        mutate: (spec) => ({ ...spec, mcp: { ...((spec as unknown as { readonly mcp?: object }).mcp ?? {}), tools: [{ name: "unknown_probe" }] } }),
        component: "dataOK",
      },
    ]
    for (const item of hiddenCases) {
      let seen: SyntheticProviderFixtureSpec | undefined
      let expected: ReturnType<typeof boundaryExpected> | undefined
      const returned = createFixture((spec) => {
        seen = spec
        expected = boundaryExpected(spec)
        return probe.syntheticProviderFixture(item.mutate(spec))
      })
      if (seen === undefined || expected === undefined) throw new Error(`${item.name}: the wrapper received no spec`)
      const before = snapshotSpec(seen)
      const inspection = inspectBoundary(returned, expected, probe, clean)
      expect(inspection.trusted, item.name).toBe(true)
      expect(inspection.publicOK, item.name).toBe(true)
      expect(inspection[item.component], item.name).toBe(false)
      expect(inspection.combined, item.name).toBe(false)
      if (item.name === "answerAsk callback" || item.name === "fetch callback") {
        expect(inspection.dataOK, `${item.name}: public serialized data still matches`).toBe(true)
      }
      expect(snapshotSpec(seen), `${item.name}: original spec intact`).toEqual(before)
      expect(seen.answerAsk).toBe(speechAnswerAsk)
      expect(seen.fetch).toBe(speechFixtureFetch)
      expect(deepFrozen(seen)).toBe(true)
    }

    let ownershipExpected: ReturnType<typeof boundaryExpected> | undefined
    const ownedByClean = createFixture((spec) => {
      ownershipExpected = boundaryExpected(spec)
      return clean.syntheticProviderFixture(spec)
    })
    if (ownershipExpected === undefined) throw new Error("the ownership case received no spec")
    expect(clean.isTrustedSyntheticFixture(ownedByClean)).toBe(true)
    expect(probe.isTrustedSyntheticFixture(ownedByClean)).toBe(false)
    expect(inspectBoundary(ownedByClean, ownershipExpected, probe, clean)).toEqual({
      trusted: false,
      publicOK: true,
      dataOK: false,
      callbacksOK: false,
      combined: false,
    })
  })

  test("rejects substituted, untrusted, mutable or mutated factory results and keeps controls opt-in", async () => {
    const clean = await loadSeparateContract("reject-clean", false)
    const accepted = (): boolean => true
    const good = speechSyntheticFixture
    const wrongPlugin = syntheticProviderFixture({
      plugin: "other",
      accounts: good.accounts,
      state: good.state,
      inputs: good.inputs,
      expectedEffects: good.expectedEffects,
    })

    const localFaults: readonly { readonly label: string; readonly mutate: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixtureSpec }[] = [
      { label: "identity", mutate: (spec) => ({ ...spec, plugin: "wrong-fixture-name" }) },
      { label: "state", mutate: (spec) => ({ ...spec, state: { ...spec.state, unexpected: true } }) },
      { label: "inputs", mutate: (spec) => ({ ...spec, inputs: { ...spec.inputs, extra_method: {} } }) },
      { label: "uncertain", mutate: (spec) => ({ ...spec, uncertain: { method: "unexpected_method" } } as SyntheticProviderFixtureSpec) },
      { label: "accounts", mutate: (spec) => ({ ...spec, accounts: [{ alias: "unrelated" }] }) },
      {
        label: "effects",
        mutate: (spec) => ({
          ...spec,
          expectedEffects: {
            speak: {
              operation: "speech.speak",
              account: "default",
              target: "wrong",
              state: { path: ["wrong"], after: 1 },
            },
          },
        }),
      },
    ]
    for (const trial of localFaults) {
      let called = 0
      let returned = false
      expect(() => {
        const fixture = createFixture((spec) => {
          called += 1
          return syntheticProviderFixture(trial.mutate(spec))
        })
        returned = fixture !== undefined
      }, trial.label).toThrow(/SYNTHETIC_FIXTURE_INVALID|SYNTHETIC_FIXTURE_UNTRUSTED/)
      expect({ label: trial.label, called, returned }).toEqual({ label: trial.label, called: 1, returned: false })
    }

    const plainFault = (make: (base: Json) => Json) =>
      ((spec: SyntheticProviderFixtureSpec) => {
        const base = { ...syntheticProviderFixture(spec) } as Json
        return Object.freeze(make(base)) as unknown as SyntheticProviderFixture
      }) as never
    const frozenOptions = (value: Json): Json => Object.freeze(value)
    const plainCases: readonly { readonly label: string; readonly make: () => unknown; readonly pattern: RegExp }[] = [
      { label: "null accounts", make: () => createFixture(plainFault((base) => ({ ...base, accounts: null }))), pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      { label: "null expectedEffects", make: () => createFixture(plainFault((base) => ({ ...base, expectedEffects: null }))), pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      {
        label: "hidden uncertain",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const copy = { ...syntheticProviderFixture(spec) }
              Object.defineProperty(copy, "uncertain", { value: Object.freeze({ method: "extra" }) })
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      { label: "extra field", make: () => createFixture(plainFault((base) => ({ ...base, extra: null }))), pattern: /SYNTHETIC_FIXTURE_INVALID/u },
      {
        label: "nested undefined",
        make: () => createFixture(plainFault((base) => ({ ...base, inputs: frozenOptions({ ...(base["inputs"] as Json), extra: undefined }) }))),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "sparse accounts",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const copy = { ...syntheticProviderFixture(spec), accounts: Object.freeze(Array(1)) }
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "decorated accounts",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const copy = { ...syntheticProviderFixture(spec), accounts: Object.freeze(Object.assign([], { unexpected: true })) }
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "nested nonenumerable field",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const inputs = Object.defineProperty({ ...syntheticProviderFixture(spec).inputs }, "hidden", { value: true, enumerable: false })
              const copy = { ...syntheticProviderFixture(spec), inputs: Object.freeze(inputs) }
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "accessor field",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const copy = { ...syntheticProviderFixture(spec) }
              Object.defineProperty(copy, "plugin", { get: () => "speech", enumerable: true })
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      // Controls must be frozen with their nested values before comparison.
      {
        label: "hidden symbol",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const copy = { ...syntheticProviderFixture(spec) }
              Object.defineProperty(copy, Symbol("extra"), { value: true })
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "unexpected options",
        make: () => createFixture(plainFault((base) => ({ ...base, options: frozenOptions({ voice: "Unexpected" }) }))),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "unexpected mcpStatus",
        make: () => createFixture(plainFault((base) => ({ ...base, mcpStatus: frozenOptions({ "speech-fixture": frozenOptions({ status: "connected" }) }) }))),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "changed options.access",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const copy = { ...syntheticProviderFixture(spec), options: frozenOptions({ voice: "Fixture Voice", access: "all" }) }
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
            { options: { voice: "Fixture Voice" } },
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
      {
        label: "changed mcpStatus",
        make: () =>
          createFixture(
            ((spec: SyntheticProviderFixtureSpec) => {
              const copy = { ...syntheticProviderFixture(spec), mcpStatus: frozenOptions({ "speech-fixture": frozenOptions({ status: "connected" }) }) }
              return Object.freeze(copy) as SyntheticProviderFixture
            }) as never,
            { mcpStatus: { "speech-fixture": { status: "disabled" } } },
          ),
        pattern: /SYNTHETIC_FIXTURE_INVALID/u,
      },
    ]
    for (const item of plainCases) {
      expect(() => item.make(), item.label).toThrow(item.pattern)
    }

    const forged = Object.freeze({
      kind: "synthetic-provider-fixture",
      plugin: "speech",
      accounts: Object.freeze([]) as unknown as readonly [],
      state: Object.freeze({}),
      inputs: Object.freeze({ status: Object.freeze({}), doctor: Object.freeze({}), plan_speak: Object.freeze({ text: "Fixture speech." }) }),
      expectedEffects: Object.freeze({}),
    })
    // A frozen structural copy can satisfy the structural postconditions but never gains trust from this module.
    const structural = createFixture((() => forged) as never)
    expect(isTrustedSyntheticFixture(structural)).toBe(false)
    expect(() => createFixture((() => ({ ...forged })) as never)).toThrow(/SYNTHETIC_FIXTURE_UNTRUSTED/)

    expect(() => createFixture(() => wrongPlugin, {}, accepted)).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    expect(() => createFixture("not-a-factory" as never)).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    expect(() => createFixture(syntheticProviderFixture, {}, "not-a-verifier" as never)).toThrow(/SYNTHETIC_FIXTURE_INVALID/)

    const mutating = (mutate: (spec: Record<string, unknown>) => void) =>
      createFixture((spec) => {
        mutate(spec as unknown as Record<string, unknown>)
        return clean.syntheticProviderFixture(spec)
      })
    expect(() => mutating((spec) => { (spec["inputs"] as Record<string, unknown>)["plan_speak"] = { text: "Other speech." } })).toThrow()
    expect(() => mutating((spec) => { spec["answerAsk"] = () => "approve" })).toThrow()
    expect(() => mutating((spec) => { spec["fetch"] = () => ({ status: 200 }) })).toThrow()
    expect(() => createFixture((spec) => {
      const options = (spec as unknown as { readonly options: Record<string, unknown> }).options
      options["access"] = "all"
      return clean.syntheticProviderFixture(spec)
    }, { options: { voice: "Fixture Voice" } })).toThrow()

    const options = { voice: "Fixture Voice", language: "en" }
    const mcpStatus = { "speech-fixture": { status: "connected" as const } }
    let injectedSpec: Json | undefined
    const injected = createFixture(
      (spec) => {
        injectedSpec = spec as unknown as Json
        return clean.syntheticProviderFixture(spec)
      },
      { options, mcpStatus },
    )
    expect(clean.isTrustedSyntheticFixture(injected)).toBe(true)
    expect(isTrustedSyntheticFixture(injected)).toBe(false)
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
        return clean.syntheticProviderFixture(spec)
      },
      { options: { voice: "Overload Voice" } },
    )
    expect(clean.isTrustedSyntheticFixture(overloadedFactory)).toBe(true)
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

  test("the synthetic engine logs every process attempt at entry including doctor, version and malformed sidecar", () => {
    const logPath = join(scratch, "fake-aurum-direct.log")
    const fakeAurum = fileURLToPath(new URL("../fixtures/fake-aurum.mjs", import.meta.url))
    const env = { PATH: process.env.PATH ?? "", FAKE_AURUM_LOG: logPath }
    const run = (args: readonly string[], input?: string): void => {
      const result = spawnSync(process.execPath, [fakeAurum, ...args], { encoding: "utf8", env, input, timeout: 10_000 })
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(0)
    }
    const doctorArgs = ["doctor", "--json", "--cache-dir", "/synthetic/cache"]
    const converseArgs = ["converse", "--stdio", "--local-only", "--model", "tiny-q5_1", "--language", "auto", "--voice", "Luna", "--preload", "--cache-dir", "/synthetic/cache"]
    const unknownArgs = ["--unknown", "value"]
    const unknownLine = '{"v":1,"type":"unknown-sidecar","x":1}'
    const badLine = '{"not-json"'
    const missingTypeLine = '{"v":1}'
    const shutdownLine = '{"v":1,"type":"shutdown"}'
    run(["--version"])
    run(doctorArgs)
    run(unknownArgs)
    run(converseArgs, `${badLine}\n${unknownLine}\n${missingTypeLine}\n${shutdownLine}\n`)

    const events = readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .map(({ at: _at, pid: _pid, ...rest }) => rest)
    expect(events).toEqual([
      { event: "entry", argv: ["--version"] },
      { event: "version", argv: ["--version"] },
      { event: "entry", argv: doctorArgs },
      { event: "doctor", argv: doctorArgs, cacheDir: "/synthetic/cache" },
      { event: "entry", argv: unknownArgs },
      { event: "cli-unknown", argv: unknownArgs },
      { event: "entry", argv: converseArgs },
      { event: "converse-args", args: converseArgs },
      { event: "ready-event" },
      { event: "sidecar-entry", line: badLine },
      { event: "sidecar-malformed", line: badLine },
      { event: "sidecar-entry", line: unknownLine },
      { event: "sidecar-unknown", line: unknownLine, command: { v: 1, type: "unknown-sidecar", x: 1 } },
      { event: "sidecar-entry", line: missingTypeLine },
      { event: "sidecar-unknown", line: missingTypeLine, command: { v: 1 } },
      { event: "sidecar-entry", line: shutdownLine },
      { event: "shutdown", command: { v: 1, type: "shutdown" } },
      { event: "converse-exit" },
    ])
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
