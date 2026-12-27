import { createPrivateKey, KeyObject } from "node:crypto"
import type { GrantClaims, GrantKeyMaterial, GrantKeys, GrantScope, GrantStore } from "@we-the-rebel-alliance/plugin-contract/grant"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import {
  register,
  type GrantWiring,
  type HandlerTable,
  type HostRegistration,
  type RegisterContext,
  type RegisterWiring,
  type Registration,
  type TelemetryWiring,
} from "@we-the-rebel-alliance/plugin-contract/register"
import { PACKAGE_NAME } from "./constants.js"

/**
 * Test-only typed dependency for the synthetic register/act tests. Production `src/index.ts` passes no dependency.
 * This module defines no host context symbol or alternate host-facing interface, so production grant commits fail
 * closed with GRANT_INVALID.
 */
export interface HostGrantAuthority {
  readonly audience: string
  readonly keys: GrantKeys
  readonly store: GrantStore
  readonly scope?: GrantScope
  readonly now?: () => number
}

/** The fifth, test-only dependencies for exercising the kit register seam; production passes none. */
export interface HostRegistrationDependencies {
  readonly grant?: HostGrantAuthority | undefined
}

type HostGrantProblem = "absent" | "malformed" | "audience" | "keys" | "private-key" | "store" | "scope" | "clock"

type HostGrantResolution =
  | { readonly ok: true; readonly wiring: GrantWiring }
  | { readonly ok: false; readonly reason: HostGrantProblem }

const PRIVATE_PEM = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (!isObject(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** True when the test dependency's key material is private or otherwise unusable as a public verification key. */
function keyProblem(material: unknown): "keys" | "private-key" | undefined {
  if (material instanceof KeyObject) return material.type === "public" ? undefined : "private-key"
  if (typeof material === "string") {
    if (material.trim() === "") return "keys"
    return PRIVATE_PEM.test(material) ? "private-key" : undefined
  }
  if (material instanceof Uint8Array) {
    try {
      createPrivateKey({ key: Buffer.from(material), format: "der", type: "pkcs8" })
      return "private-key"
    } catch {
      return undefined
    }
  }
  if (isObject(material) && typeof material["type"] === "string") return material["type"] === "public" ? undefined : "private-key"
  return "keys"
}

function copyKeys(value: unknown): GrantKeys | HostGrantProblem {
  if (!isPlain(value) || !isPlain(value["keys"])) return "keys"
  const entries = Object.entries(value["keys"])
  if (entries.length === 0) return "keys"
  const publicKeys = Object.create(null) as Record<string, GrantKeyMaterial>
  for (const [kid, material] of entries) {
    if (kid === "" || kid.length > 128) return "keys"
    const problem = keyProblem(material)
    if (problem !== undefined) return problem
    publicKeys[kid] = material as GrantKeyMaterial
  }
  const revoked = value["revoked"]
  if (revoked !== undefined) {
    if (!Array.isArray(revoked) || revoked.some((kid) => typeof kid !== "string" || kid === "")) return "keys"
  }
  return Object.freeze({
    keys: Object.freeze(publicKeys),
    ...(revoked === undefined ? {} : { revoked: Object.freeze([...revoked]) }),
  })
}

function copyScope(value: unknown): GrantScope | HostGrantProblem | undefined {
  if (value === undefined) return undefined
  if (!isPlain(value)) return "scope"
  const copied: Record<string, string | readonly string[]> = {}
  for (const [key, item] of Object.entries(value)) {
    if (key === "" || key === "__proto__" || key.length > 200) return "scope"
    if (typeof item === "string") {
      if (item === "" || item.length > 200) return "scope"
      copied[key] = item
      continue
    }
    if (!Array.isArray(item) || item.length === 0 || item.some((entry) => typeof entry !== "string" || entry === "" || entry.length > 200)) return "scope"
    copied[key] = Object.freeze([...item])
  }
  return Object.freeze(copied)
}

/**
 * Validate the test-only grant dependency before handing it to the kit seam. Anything absent, malformed, private or
 * for another audience returns no wiring so the kit register refuses grant commits with GRANT_INVALID.
 */
export function resolveHostGrantWiring(value: unknown, expectedAudience: string = PACKAGE_NAME): HostGrantResolution {
  if (value === undefined) return { ok: false, reason: "absent" }
  if (!isPlain(value)) return { ok: false, reason: "malformed" }
  if (value["audience"] !== expectedAudience) return { ok: false, reason: "audience" }
  const keys = copyKeys(value["keys"])
  if (typeof keys === "string") return { ok: false, reason: keys }
  const store = value["store"]
  if (!isObject(store) || typeof store["consume"] !== "function") return { ok: false, reason: "store" }
  const scope = copyScope(value["scope"])
  if (typeof scope === "string") return { ok: false, reason: scope }
  if (value["now"] !== undefined && typeof value["now"] !== "function") return { ok: false, reason: "clock" }
  const hostStore = store as unknown as GrantStore
  const hostNow = value["now"] as (() => void | number) | undefined
  const wiring: GrantWiring = Object.freeze({
    keys,
    audience: expectedAudience,
    store: Object.freeze({ consume: (claims: GrantClaims) => hostStore.consume(claims) }),
    ...(scope === undefined ? {} : { scope }),
    ...(hostNow === undefined ? {} : { now: () => Number(hostNow()) }),
  })
  return { ok: true, wiring }
}

/**
 * Register through the kit seam. A trusted host loader passes its registrar callback when it supplies authenticated
 * invocation metadata; otherwise the public register runs unprivileged. The optional fifth dependency is test-only
 * and production fails closed without a host-supplied grant authority.
 */
export async function registerForHost(
  context: RegisterContext,
  manifest: Manifest,
  handlers: HandlerTable,
  telemetry: TelemetryWiring,
  dependencies: HostRegistrationDependencies = {},
  hostRegister?: HostRegistration["register"],
): Promise<Registration> {
  const grant = resolveHostGrantWiring(dependencies.grant)
  const wiring: RegisterWiring = grant.ok ? { grant: grant.wiring, telemetry } : { telemetry }
  return (hostRegister ?? register)(context, manifest, handlers, wiring)
}
