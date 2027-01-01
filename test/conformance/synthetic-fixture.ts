/**
 * The programmatic Speech synthetic fixture for plugin-contract conformance.
 *
 * Speech declares no accounts, no sources, no MCP tools and no provider calls on its capability methods. Its one
 * mutation, `speech.speak`, is local playback through the pinned engine, so this fixture deliberately declares no
 * `expectedEffects` and keeps its provider state empty: fabricating a generic provider effect for local playback would
 * be false. The fixture supplies exact positive inputs for the reads and the plan, a deterministic answer to the
 * `speech.speak` permission ask for its exact declared resources, and a fail-closed synthetic network adapter that
 * refuses every request with no state change or effect.
 *
 * `createFixture(factory = syntheticProviderFixture, controls, verifyTrust)` freezes an independent complete
 * pre-factory expectation and the complete spec including callbacks and controls, returns the exact object the
 * injected public factory returns, and validates exact recursive frozen data descriptors, dense arrays, no
 * accessors or extra fields, unchanged fields/callbacks/controls and allowed empty frozen default options/mcpStatus.
 * A genuinely separate public factory is accepted with one argument and its origin kit owns trust. Newer-kit
 * `options` and controlled `mcpStatus` controls are passed through only when the caller supplies them. The fixture
 * never adds authority options, permissions or grants. Pinned contract v0.8.3 has no local-playback effect transport
 * and ignores the optional newer-kit controls, so `T1.effect-approved`, `T1.effect-replay`, `T1.rpc-confirmation`,
 * `T1.replay-safe` and `T1.synthetic-fixture` for local playback still require shared host support or the direct local
 * proofs beside this fixture.
 */
import {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticAccountSpec,
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticExpectedEffect,
  type SyntheticFetchRequest,
  type SyntheticFetchResponse,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { manifest } from "../../src/manifest.js"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function deepFreeze<T>(value: T): T {
  if ((typeof value === "object" && value !== null) || typeof value === "function") {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

function frozenStructureProblem(value: unknown, path = "fixture", active = new Set<object>()): string | undefined {
  if (value === undefined) return `${path} is undefined`
  if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return undefined
  if (typeof value !== "object" || value === null) return `${path} is not a JSON value`
  if (active.has(value)) return `${path} has a cycle`
  if (!Object.isFrozen(value)) return `${path} is not frozen`
  const array = Array.isArray(value)
  const prototype = Object.getPrototypeOf(value)
  if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) {
    return `${path} has an unexpected prototype`
  }
  const keys = Reflect.ownKeys(value)
  if (array && keys.length !== (value as readonly unknown[]).length + 1) {
    return `${path} must be a dense array with only its indices and length`
  }
  active.add(value)
  for (const key of keys) {
    if (typeof key !== "string") {
      active.delete(value)
      return `${path} has a symbol key`
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !("value" in descriptor) || descriptor.configurable !== false || descriptor.writable !== false) {
      active.delete(value)
      return `${path}.${key} must be a frozen data property`
    }
    if (array && key === "length") {
      if (descriptor.enumerable !== false || typeof descriptor.value !== "number" || !Number.isSafeInteger(descriptor.value) || descriptor.value < 0) {
        active.delete(value)
        return `${path}.length must be an array length data property`
      }
      continue
    }
    if (array) {
      if (!/^(0|[1-9]\d*)$/.test(key)) {
        active.delete(value)
        return `${path} has an unexpected array property ${key}`
      }
      if (Number(key) >= (value as readonly unknown[]).length) {
        active.delete(value)
        return `${path} has an out-of-range array index ${key}`
      }
      if (descriptor.enumerable !== true) {
        active.delete(value)
        return `${path}[${key}] must be an enumerable data property`
      }
    } else if (descriptor.enumerable !== true) {
      active.delete(value)
      return `${path}.${key} must be an enumerable data property`
    }
    const nested = frozenStructureProblem(descriptor.value, array ? `${path}[${key}]` : `${path}.${key}`, active)
    if (nested !== undefined) {
      active.delete(value)
      return nested
    }
  }
  active.delete(value)
  return undefined
}

function ownValue(record: Record<string, unknown>, key: string): unknown {
  return Object.getOwnPropertyDescriptor(record, key)?.value
}

function exactValueProblem(actual: unknown, expected: unknown, path = "value"): string | undefined {
  if (actual === null || expected === null || typeof actual !== "object" || typeof expected !== "object") {
    return Object.is(actual, expected) ? undefined : `${path} differs`
  }
  if (Array.isArray(actual) !== Array.isArray(expected)) return `${path} type differs`
  if (Array.isArray(actual)) {
    const other = expected as readonly unknown[]
    if (actual.length !== other.length) return `${path} length differs`
    for (let index = 0; index < actual.length; index += 1) {
      const left = Object.getOwnPropertyDescriptor(actual, String(index))?.value
      const right = Object.getOwnPropertyDescriptor(other, String(index))?.value
      const problem = exactValueProblem(left, right, `${path}[${index}]`)
      if (problem !== undefined) return problem
    }
    return undefined
  }
  const leftKeys = Reflect.ownKeys(actual).filter((key): key is string => typeof key === "string").sort()
  const rightKeys = Reflect.ownKeys(expected).filter((key): key is string => typeof key === "string").sort()
  if (leftKeys.length !== rightKeys.length || leftKeys.some((key, index) => key !== rightKeys[index])) return `${path} keys differ`
  for (const key of leftKeys) {
    const problem = exactValueProblem(
      Object.getOwnPropertyDescriptor(actual, key)?.value,
      Object.getOwnPropertyDescriptor(expected, key)?.value,
      `${path}.${key}`,
    )
    if (problem !== undefined) return problem
  }
  return undefined
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype", "toJSON"])
const RESERVED_OPTIONS = new Set(["access", "accounts", "allowUntestedHost", "execution"])
const ASK_PROBES = new Set(["normal", "refusal", "approval", "repeat", "uncertain"])

/** One OpenCode 2.6.7 MCP status shape, compatible with newer-kit `mcpStatus` controls. Speech has no MCP server. */
export type SpeechFixtureMcpStatus =
  | { readonly status: "connected" }
  | { readonly status: "pending" }
  | { readonly status: "disabled" }
  | { readonly status: "failed"; readonly error: string }
  | { readonly status: "needs_auth"; readonly error: string }

/** Newer-kit controls kept compatible with the pinned factory; they are passed through only when supplied. */
export interface SpeechFixtureControls {
  /** Plugin-specific non-secret options; authority and execution fields stay refused. */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Controlled MCP server status per configured server name; present for newer-kit compatibility only. */
  readonly mcpStatus?: Readonly<Record<string, SpeechFixtureMcpStatus>> | undefined
}

export type SpeechFixtureFactory = (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture
export type SpeechFixtureTrustVerifier = (value: unknown) => boolean

interface ExtendedSpeechFixtureSpec extends SyntheticProviderFixtureSpec {
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly mcpStatus?: Readonly<Record<string, SpeechFixtureMcpStatus>> | undefined
}

/** The exact default-account resource set the host asks for `speech.speak`. */
export const SPEECH_ASK_RESOURCES: readonly string[] = deepFreeze(["default:speech.speak"])

/** The complete independent fixture expectation, frozen before any factory runs. */
export const SPEECH_FIXTURE_REFERENCE = deepFreeze({
  plugin: "speech",
  accounts: [] as readonly SyntheticAccountSpec[],
  state: {} as Readonly<Record<string, unknown>>,
  inputs: {
    status: {},
    doctor: {},
    plan_speak: { text: "Fixture speech." },
  } as Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  expectedEffects: {} as Readonly<Record<string, SyntheticExpectedEffect>>,
})

/** True when the pinned manifest identity agrees with the fixture's independent frozen reference. */
export const SPEECH_FIXTURE_PLUGIN_MATCHES_MANIFEST: boolean = manifest.plugin.name === SPEECH_FIXTURE_REFERENCE.plugin

/** Exact positive inputs for the reads and the preview; the commit uses the planId the host mints from `plan_speak`. */
export const SPEECH_FIXTURE_INPUTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = SPEECH_FIXTURE_REFERENCE.inputs

/** Speech owns no provider state; local playback state is observed only through the synthetic engine in local tests. */
export const SPEECH_FIXTURE_STATE: Readonly<Record<string, unknown>> = SPEECH_FIXTURE_REFERENCE.state

function checkOptions(value: unknown, where: string): void {
  if (!plain(value)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where} must be an object`)
  for (const [key, item] of Object.entries(value)) {
    if (RESERVED_OPTIONS.has(key)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.${key} is reserved and cannot be supplied by the fixture`)
    if (FORBIDDEN_KEYS.has(key)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.${key} is a forbidden key`)
    if (plain(item)) checkOptions(item, `${where}.${key}`)
    if (Array.isArray(item)) for (const entry of item) if (plain(entry)) checkOptions(entry, `${where}.${key}`)
  }
}

function checkControls(controls: unknown): SpeechFixtureControls {
  if (!plain(controls)) throw new Error("SYNTHETIC_FIXTURE_INVALID: the fixture controls must be an object")
  for (const key of Object.keys(controls)) {
    if (key !== "options" && key !== "mcpStatus") throw new Error(`SYNTHETIC_FIXTURE_INVALID: controls has unknown field ${key}`)
  }
  if (controls["options"] !== undefined) checkOptions(controls["options"], "options")
  const mcpStatus = controls["mcpStatus"]
  if (mcpStatus !== undefined) {
    if (!plain(mcpStatus)) throw new Error("SYNTHETIC_FIXTURE_INVALID: mcpStatus must be a map")
    for (const [name, status] of Object.entries(mcpStatus)) {
      if (FORBIDDEN_KEYS.has(name)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: mcpStatus.${name} is a forbidden key`)
      if (!plain(status)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: mcpStatus.${name} must be an object`)
      for (const key of Object.keys(status)) {
        if (FORBIDDEN_KEYS.has(key)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: mcpStatus.${name}.${key} is a forbidden key`)
        if (key !== "status" && key !== "error") throw new Error(`SYNTHETIC_FIXTURE_INVALID: mcpStatus.${name} carries an unexpected field`)
      }
      const kind = status["status"]
      if (kind !== "connected" && kind !== "pending" && kind !== "disabled" && kind !== "failed" && kind !== "needs_auth") {
        throw new Error(`SYNTHETIC_FIXTURE_INVALID: mcpStatus.${name}.status is invalid`)
      }
      if (kind === "failed" || kind === "needs_auth") {
        if (typeof status["error"] !== "string" || status["error"].trim() === "") {
          throw new Error(`SYNTHETIC_FIXTURE_INVALID: mcpStatus.${name}.error is required`)
        }
      } else if (Object.keys(status).length !== 1) {
        throw new Error(`SYNTHETIC_FIXTURE_INVALID: mcpStatus.${name} must carry only status`)
      }
    }
  }
  return controls as SpeechFixtureControls
}

/**
 * The deterministic fake person's answer to a Speech permission ask: a refusal probe denies and every other valid
 * probe approves, computed fresh on every call. The ask must name `speech.speak` with exactly its declared
 * default-account resources; empty, foreign, duplicated or malformed resources are refused rather than approved.
 */
export function speechAnswerAsk(ask: SyntheticAsk): SyntheticAskDecision {
  if (!plain(ask)) throw new Error("INPUT_INVALID: a permission ask must be an object. Next step: pass a speech.speak ask.")
  for (const key of Object.keys(ask)) {
    if (key !== "action" && key !== "resources" && key !== "probe") {
      throw new Error(`INPUT_INVALID: a speech.speak ask does not accept field ${key}. Next step: pass only action, resources and probe.`)
    }
  }
  if (ask["action"] !== "speech.speak") {
    throw new Error(`INPUT_INVALID: the speech fixture answers only speech.speak asks, not ${String(ask["action"])}. Next step: ask speech.speak.`)
  }
  const resources = ask["resources"]
  if (!Array.isArray(resources) || resources.length !== SPEECH_ASK_RESOURCES.length || resources[0] !== SPEECH_ASK_RESOURCES[0]) {
    throw new Error(
      `INPUT_INVALID: a speech.speak ask must list exactly ${JSON.stringify(SPEECH_ASK_RESOURCES)}. Next step: ask with the declared default-account resources.`,
    )
  }
  const probe = ask["probe"]
  if (typeof probe !== "string" || !ASK_PROBES.has(probe)) {
    throw new Error(`INPUT_INVALID: the speech fixture has no ask probe ${JSON.stringify(probe)}. Next step: use a declared ask probe.`)
  }
  return probe === "refusal" ? "deny" : "approve"
}

/**
 * Fail-closed synthetic network adapter: Speech capability methods never call a provider or the network, so any fetch
 * is an unexpected attempt. It throws before touching state or recording an effect, and never emits audio.
 */
export function speechFixtureFetch(request: SyntheticFetchRequest, context: SyntheticProviderContext): SyntheticFetchResponse {
  if (!plain(request) || typeof request["method"] !== "string" || request["method"].trim() === "" || typeof request["url"] !== "string" || request["url"].trim() === "") {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the speech fetch adapter needs a request with method and url. Next step: pass a fetch request.")
  }
  if (!plain(context) || typeof context["recordEffect"] !== "function" || !plain(context["state"])) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the speech fetch adapter needs a fixture context. Next step: pass the conformance context.")
  }
  throw new Error(
    `UNAVAILABLE: the speech capability fixture allows no network request (${request["method"]} ${request["url"]}). Next step: use the synthetic local speech engine outside capabilities, or run /speech-install explicitly in the host.`,
  )
}

function fixtureFieldProblem(actual: Record<string, unknown>, reference: typeof SPEECH_FIXTURE_REFERENCE): string | undefined {
  const allowedKeys = new Set(["kind", "plugin", "accounts", "state", "inputs", "expectedEffects", "options", "mcpStatus"])
  for (const key of Reflect.ownKeys(actual)) {
    if (typeof key !== "string" || !allowedKeys.has(key)) return `unexpected fixture field(s) ${String(key)}`
    const descriptor = Object.getOwnPropertyDescriptor(actual, key)
    if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) return `fixture field ${key} must be an enumerable data property`
  }
  const kind = ownValue(actual, "kind")
  if (kind !== "synthetic-provider-fixture") return "kind"
  const plugin = ownValue(actual, "plugin")
  if (plugin !== reference.plugin) return `plugin ${JSON.stringify(plugin)} != ${JSON.stringify(reference.plugin)}`
  const accounts = ownValue(actual, "accounts")
  if (!Array.isArray(accounts) || exactValueProblem(accounts, reference.accounts) !== undefined) return "accounts"
  const state = ownValue(actual, "state")
  if (!plain(state) || exactValueProblem(state, reference.state) !== undefined) return "state"
  const inputs = ownValue(actual, "inputs")
  if (!plain(inputs) || exactValueProblem(inputs, reference.inputs) !== undefined) return "inputs"
  const expectedEffects = ownValue(actual, "expectedEffects")
  if (!plain(expectedEffects) || exactValueProblem(expectedEffects, reference.expectedEffects) !== undefined) return "expectedEffects"
  return undefined
}

function assertReferenceMatch(
  fixture: SyntheticProviderFixture,
  reference: typeof SPEECH_FIXTURE_REFERENCE,
  frozenOptions: Readonly<Record<string, unknown>> | undefined,
  frozenMcpStatus: Readonly<Record<string, SpeechFixtureMcpStatus>> | undefined,
): void {
  if (!plain(fixture)) throw new Error("SYNTHETIC_FIXTURE_INVALID: the injected factory returned no fixture object. Next step: return the real syntheticProviderFixture(spec) value.")
  const structure = frozenStructureProblem(fixture)
  if (structure !== undefined) {
    const code = structure.includes("is not frozen") ? "SYNTHETIC_FIXTURE_UNTRUSTED" : "SYNTHETIC_FIXTURE_INVALID"
    throw new Error(`${code}: the injected factory returned an invalid frozen fixture structure (${structure}). Next step: return the frozen value from the matching public factory without substitution.`)
  }
  const fieldProblem = fixtureFieldProblem(fixture as unknown as Record<string, unknown>, reference)
  if (fieldProblem !== undefined) {
    throw new Error(`SYNTHETIC_FIXTURE_INVALID: the injected factory returned a fixture that differs from the frozen pre-factory expectation (${fieldProblem}). Next step: return the value built from the supplied spec without substitution.`)
  }
  const returned = fixture as unknown as Record<string, unknown>
  if (frozenOptions !== undefined) {
    if (Object.hasOwn(returned, "options") && exactValueProblem(ownValue(returned, "options"), frozenOptions) !== undefined) {
      throw new Error("SYNTHETIC_FIXTURE_INVALID: the injected factory changed the opt-in options. Next step: pass the supplied options through unchanged.")
    }
  } else if (Object.hasOwn(returned, "options") && exactValueProblem(ownValue(returned, "options"), {}) !== undefined) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the injected factory added unexpected options. Next step: supply options explicitly or omit them.")
  }
  if (frozenMcpStatus !== undefined) {
    if (Object.hasOwn(returned, "mcpStatus") && exactValueProblem(ownValue(returned, "mcpStatus"), frozenMcpStatus) !== undefined) {
      throw new Error("SYNTHETIC_FIXTURE_INVALID: the injected factory changed the opt-in mcpStatus. Next step: pass the supplied mcpStatus through unchanged.")
    }
  } else if (Object.hasOwn(returned, "mcpStatus") && exactValueProblem(ownValue(returned, "mcpStatus"), {}) !== undefined) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the injected factory added unexpected mcpStatus. Next step: supply mcpStatus explicitly or omit it.")
  }
}

/**
 * Build the exact fixture with any matching public syntheticProviderFixture factory. Pass the same public factory to
 * this function and to `runConformance` so both share one trusted identity. A genuinely separate public factory is
 * accepted with one argument and its own origin kit owns its trust; this module does not apply its pin-local WeakMap
 * to a foreign result. An optional matching trust verifier may still be supplied explicitly. The complete spec,
 * including callbacks and opt-in controls, is frozen before injection.
 */
export function createFixture(options?: SpeechFixtureControls): SyntheticProviderFixture
export function createFixture(factory?: SpeechFixtureFactory, controls?: SpeechFixtureControls, verifyTrust?: SpeechFixtureTrustVerifier): SyntheticProviderFixture
export function createFixture(
  factoryOrControls: SpeechFixtureFactory | SpeechFixtureControls = syntheticProviderFixture,
  maybeControls: SpeechFixtureControls = {},
  maybeVerifier?: SpeechFixtureTrustVerifier,
): SyntheticProviderFixture {
  const factory = typeof factoryOrControls === "function" ? factoryOrControls : syntheticProviderFixture
  const rawControls = typeof factoryOrControls === "function" ? maybeControls : factoryOrControls
  if (typeof factory !== "function") throw new Error("SYNTHETIC_FIXTURE_INVALID: the fixture factory must be a function. Next step: pass the public syntheticProviderFixture export.")
  if (maybeVerifier !== undefined && typeof maybeVerifier !== "function") {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the trust verifier must be a function. Next step: pass the matching public trust verifier.")
  }
  const controls = checkControls(rawControls)
  const frozenOptions = controls.options === undefined ? undefined : deepFreeze(clone(controls.options))
  const frozenMcpStatus = controls.mcpStatus === undefined ? undefined : deepFreeze(clone(controls.mcpStatus))
  // Freeze the complete expectation before any injected factory code runs.
  const reference = deepFreeze(clone(SPEECH_FIXTURE_REFERENCE))
  const spec: ExtendedSpeechFixtureSpec = deepFreeze({
    plugin: reference.plugin,
    accounts: clone(reference.accounts) as SyntheticProviderFixtureSpec["accounts"],
    state: clone(reference.state),
    inputs: clone(reference.inputs),
    expectedEffects: clone(reference.expectedEffects) as SyntheticProviderFixtureSpec["expectedEffects"],
    answerAsk: speechAnswerAsk,
    fetch: speechFixtureFetch,
    ...(frozenOptions === undefined ? {} : { options: clone(frozenOptions) }),
    ...(frozenMcpStatus === undefined ? {} : { mcpStatus: clone(frozenMcpStatus) }),
  })
  const result = factory(spec as SyntheticProviderFixtureSpec)
  if (maybeVerifier !== undefined) {
    if (!maybeVerifier(result)) {
      throw new Error(
        "SYNTHETIC_FIXTURE_UNTRUSTED: the supplied factory result is not trusted by the matching public factory. Next step: pass the same public factory, or its own trust verifier for a separately loaded kit.",
      )
    }
  } else if (factory === syntheticProviderFixture) {
    if (!isTrustedSyntheticFixture(result)) {
      throw new Error("SYNTHETIC_FIXTURE_UNTRUSTED: the pinned public factory returned an untrusted fixture. Next step: use the public syntheticProviderFixture export unchanged.")
    }
  }
  assertReferenceMatch(result, reference, frozenOptions, frozenMcpStatus)
  if (spec.plugin !== reference.plugin || canonical(spec.accounts) !== canonical(reference.accounts) || canonical(spec.state) !== canonical(reference.state) || canonical(spec.inputs) !== canonical(reference.inputs) || canonical(spec.expectedEffects) !== canonical(reference.expectedEffects)) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the supplied spec was mutated during factory creation. Next step: do not mutate the supplied spec.")
  }
  if (spec.answerAsk !== speechAnswerAsk || spec.fetch !== speechFixtureFetch) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the supplied spec callbacks were changed during factory creation. Next step: do not substitute the supplied callbacks.")
  }
  if (frozenOptions !== undefined && (spec.options === undefined || canonical(spec.options) !== canonical(frozenOptions))) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the supplied spec options were mutated during factory creation. Next step: do not mutate the supplied spec.")
  }
  if (frozenMcpStatus !== undefined && (spec.mcpStatus === undefined || canonical(spec.mcpStatus) !== canonical(frozenMcpStatus))) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the supplied spec mcpStatus was mutated during factory creation. Next step: do not mutate the supplied spec.")
  }
  if (canonical(SPEECH_FIXTURE_REFERENCE) !== canonical(reference)) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: the immutable fixture reference changed during creation. Next step: keep the fixture reference frozen.")
  }
  return result
}

/** The trusted programmatic fixture, consumable by the public conformance surface. */
export const speechSyntheticFixture: SyntheticProviderFixture = createFixture()
