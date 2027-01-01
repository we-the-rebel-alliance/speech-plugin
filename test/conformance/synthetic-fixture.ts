/**
 * The programmatic Speech synthetic fixture for plugin-contract conformance.
 *
 * Speech declares no accounts, no sources, no MCP tools and no provider calls on its capability methods. Its one
 * mutation, `speech.speak`, is local playback through the pinned engine, so this fixture deliberately declares no
 * `expectedEffects` and keeps its provider state empty: fabricating a generic provider effect for local playback would
 * be false. The fixture supplies exact positive inputs for the reads and the plan, a deterministic answer to the
 * `speech.speak` permission ask, and a fail-closed synthetic network adapter that refuses every request with no state
 * change or effect.
 *
 * `createFixture(factory = syntheticProviderFixture)` returns whatever the injected public factory returns, so a caller
 * and a separate `runConformance` share that kit's own trust identity. Newer-kit `options` and controlled `mcpStatus`
 * controls are passed through only when the caller supplies them. The fixture never adds authority options, permissions
 * or grants. Pinned contract v0.8.3 has no local-playback effect transport and ignores the optional newer-kit controls,
 * so `T1.effect-approved`, `T1.effect-replay`, `T1.rpc-confirmation`, `T1.replay-safe` and `T1.synthetic-fixture` for
 * local playback still require shared host support or the direct local proofs beside this fixture.
 */
import {
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticFetchRequest,
  type SyntheticFetchResponse,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
  syntheticProviderFixture,
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { manifest } from "../../src/manifest.js"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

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

interface ExtendedSpeechFixtureSpec extends SyntheticProviderFixtureSpec {
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly mcpStatus?: Readonly<Record<string, SpeechFixtureMcpStatus>> | undefined
}

/** Exact positive inputs for the reads and the preview; the commit uses the planId the host mints from `plan_speak`. */
export const SPEECH_FIXTURE_INPUTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  status: {},
  doctor: {},
  plan_speak: { text: "Fixture speech." },
}

/** Speech owns no provider state; local playback state is observed only through the synthetic engine in local tests. */
export const SPEECH_FIXTURE_STATE: Readonly<Record<string, unknown>> = {}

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
 * probe approves. Foreign actions and malformed asks are refused rather than silently approved.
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
  if (!Array.isArray(resources) || resources.some((resource) => typeof resource !== "string" || resource.trim() === "")) {
    throw new Error("INPUT_INVALID: a speech.speak ask must list non-empty string resources. Next step: fix the permission ask.")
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

/**
 * Build the exact fixture with any public syntheticProviderFixture factory. Passing a newer contract's factory lets a
 * separate runConformance exercise this same fixture without changing the repository's pinned dependency. Newer-kit
 * `options` and `mcpStatus` controls are opt-in: no authority options are added by default.
 */
export function createFixture(options?: SpeechFixtureControls): SyntheticProviderFixture
export function createFixture(factory?: SpeechFixtureFactory, controls?: SpeechFixtureControls): SyntheticProviderFixture
export function createFixture(
  factoryOrControls: SpeechFixtureFactory | SpeechFixtureControls = syntheticProviderFixture,
  maybeControls: SpeechFixtureControls = {},
): SyntheticProviderFixture {
  const factory = typeof factoryOrControls === "function" ? factoryOrControls : syntheticProviderFixture
  const controls = checkControls(typeof factoryOrControls === "function" ? maybeControls : factoryOrControls)
  const spec: ExtendedSpeechFixtureSpec = {
    plugin: manifest.plugin.name,
    accounts: [],
    state: structuredClone(SPEECH_FIXTURE_STATE),
    inputs: structuredClone(SPEECH_FIXTURE_INPUTS) as Record<string, Record<string, unknown>>,
    expectedEffects: {},
    answerAsk: speechAnswerAsk,
    fetch: speechFixtureFetch,
    ...(controls.options === undefined ? {} : { options: structuredClone(controls.options) }),
    ...(controls.mcpStatus === undefined ? {} : { mcpStatus: structuredClone(controls.mcpStatus) }),
  }
  return factory(spec as SyntheticProviderFixtureSpec)
}

/** The trusted programmatic fixture, consumable by the public conformance surface. */
export const speechSyntheticFixture: SyntheticProviderFixture = createFixture()
