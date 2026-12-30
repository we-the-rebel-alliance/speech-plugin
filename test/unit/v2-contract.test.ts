import { describe, expect, test } from "vitest"
import { readFileSync } from "node:fs"
import { evaluate, rulesFor } from "@we-the-rebel-alliance/plugin-contract/access"
import { assertHost, missingHostApis } from "@we-the-rebel-alliance/plugin-contract/register"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"

const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
  version: string
  capabilities: Manifest
}
const manifest = pkg.capabilities
const presentation = JSON.parse(readFileSync(new URL("../../presentation.v1.json", import.meta.url), "utf8")) as Record<string, unknown>

describe("the v2 release declaration", () => {
  test("declares manifest version 2, the plain release version and the exact 2.6.7 host with an empty tested list", () => {
    expect(pkg.version).toBe("0.0.9")
    expect(manifest.version).toBe(2)
    expect(manifest.plugin.host).toEqual({ opencode: "2.6.7", tested: [] })
    expect(Object.keys(manifest.methods).sort()).toEqual(["doctor", "plan_speak", "speak", "status"])
    expect(manifest.sources).toEqual([])
    expect(manifest.events).toEqual({})
  })

  test("is account-free and has no provider sign-in or connection screen", () => {
    const options = manifest.options as { properties?: Record<string, unknown> }
    expect(Object.hasOwn(manifest, "accounts")).toBe(false)
    expect(Object.hasOwn(options.properties ?? {}, "accounts")).toBe(false)
    expect(Object.hasOwn(presentation, "connection")).toBe(false)
    expect(presentation.schemaVersion).toBe(1)
    expect(presentation.provider).toEqual({ id: "speech", label: "Speech" })
  })

  test("keeps sources empty and declares the one complete local playback action", () => {
    // Audit against plugin-contract v0.8.3: local diagnostics and model state are the closed doctor read, not an
    // app-bindable snapshot feed; dictation, /speech-speak and /speech-install are terminal UI or person commands
    // outside capabilities; and speech.speak is the only mutating method, already declared here with plan and commit.
    expect(manifest.sources).toEqual([])
    expect(manifest.actions).toHaveLength(1)
  })

  test("permissions are allowed by default under all, ask under ask-changes and denied under read-only", () => {
    for (const method of ["status", "doctor", "plan_speak"]) {
      expect({ method, all: evaluate(rulesFor(manifest, "all"), `speech.${method}`, "*") }).toEqual({ method, all: "allow" })
      expect({ method, ask: evaluate(rulesFor(manifest, "ask-changes"), `speech.${method}`, "*") }).toEqual({ method, ask: "allow" })
      expect({ method, readOnly: evaluate(rulesFor(manifest, "read-only"), `speech.${method}`, "*") }).toEqual({ method, readOnly: "allow" })
    }
    expect(evaluate(rulesFor(manifest, "all"), "speech.speak", "*")).toBe("allow")
    expect(evaluate(rulesFor(manifest, "ask-changes"), "speech.speak", "*")).toBe("ask")
    expect(evaluate(rulesFor(manifest, "read-only"), "speech.speak", "*")).toBe("deny")
    for (const effect of ["ask", "deny"] as const) {
      const userRules = [...rulesFor(manifest, "all"), { action: "speech.speak", resource: "*", effect }]
      expect(evaluate(userRules, "speech.speak", "*")).toBe(effect)
    }
  })

  test("declares only the local playback action, with complete metadata and titled input", () => {
    expect(manifest.actions).toHaveLength(1)
    const action = manifest.actions[0]!
    expect(action.id).toBe("speech.speak")
    expect(action.title.trim()).not.toBe("")
    expect(action.description.trim()).not.toBe("")
    expect(action.reversible).toBe(false)
    expect(action.effects).toEqual(["local"])
    expect(action.undo).toBeUndefined()
    expect("effect" in action).toBe(false)
    expect(action.preview).toBe("plan_speak")
    expect(action.commit).toBe("speak")
    const input = action.input as { properties?: Record<string, { title?: string }> }
    expect(input.properties?.["text"]?.title).toBe("Text")
    expect(manifest.methods["plan_speak"]?.plans).toBe(true)
    expect(manifest.methods["plan_speak"]?.class).toBe("read")
    expect(manifest.methods["speak"]?.class).toBe("write")
    expect(manifest.methods["speak"]?.commits).toBe("plan_speak")
  })

  test("egress pins the two exact GitHub release CDN hosts, not a wildcard", () => {
    const egress = manifest.egress as { hosts?: readonly string[] } | undefined
    const hosts = egress?.hosts ?? []
    expect(hosts).toContain("github.com")
    expect(hosts).toContain("huggingface.co")
    expect(hosts).toContain("*.hf.co")
    expect(hosts).not.toContain("*.githubusercontent.com")
    expect(hosts.filter((host) => host.includes("githubusercontent"))).toEqual([
      "objects.githubusercontent.com",
      "release-assets.githubusercontent.com",
    ])
  })

  test("has no export, file transcription or other cloud route", () => {
    for (const [name, method] of Object.entries(manifest.methods)) {
      expect({ name, isExport: method.class === "export" }).toEqual({ name, isExport: false })
      expect(name).not.toMatch(/(?:export|transcribe|download|upload|file)/)
    }
    const action = manifest.actions[0]!
    const input = action.input as { properties?: Record<string, unknown> }
    expect(Object.keys(input.properties ?? {})).toEqual(["text"])
    expect(JSON.stringify(action.input)).not.toMatch(/"title":"(?:File|Path|Output|Export)"/)
  })

  test("the host gate starts on every release, reports untested status and refuses only a missing required API", () => {
    const context = (version: string) => ({ app: { version } })
    const exact = assertHost(context("2.6.7") as never, manifest)
    expect(exact.tested).toBe(false)
    expect(exact.note).toContain("has not been recorded as tested yet")
    for (const version of ["2.6.4", "2.5.1", "2.7.0"]) {
      const status = assertHost(context(version) as never, manifest)
      expect(status.version).toBe(version)
      expect(status.tested).toBe(false)
      expect(status.note).toContain("untested")
    }
    const missing = { app: { version: "2.7.0" }, options: { allowUntestedHost: true }, agent: {} }
    expect(missingHostApis(missing)).toContain("ctx.permission.assert")
    expect(() => assertHost(missing as never, manifest)).toThrow(/^UNAVAILABLE: speech needs .*ctx\.rpc\.register/)
  })
})
