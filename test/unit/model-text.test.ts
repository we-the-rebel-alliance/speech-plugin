import { describe, expect, test } from "vitest"
import { readFileSync } from "node:fs"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { DEFAULTS, type Options } from "../../src/options.js"
import { createHandlers } from "../../src/handlers/index.js"

const manifest = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { capabilities: Manifest }).capabilities

describe("the fixed context", () => {
  test("the namespace line is the manifest summary, one line of at most 300 characters", () => {
    expect(manifest.plugin.summary).not.toContain("\n")
    expect(Array.from(manifest.plugin.summary).length).toBeLessThanOrEqual(300)
    expect(manifest.plugin.summary.toLowerCase()).toContain("local")
    expect(manifest.plugin.summary.toLowerCase()).toContain("dictation")
    expect(manifest.plugin.summary.toLowerCase()).toContain("not for transcribing")
    for (const other of ["ElevenLabs", "Plaud", "Utilities"]) expect(manifest.plugin.summary).toContain(other)
  })

  test("every skill description is at most 300 characters, names its skill and routes competing plugins", () => {
    const text = readFileSync(new URL("../../skills/speech/SKILL.md", import.meta.url), "utf8")
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ""
    const name = /^name:\s*(.+)$/m.exec(front)?.[1]?.trim()
    const description = /^description:\s*(.+)$/m.exec(front)?.[1]?.trim() ?? ""
    expect(name).toBe("speech")
    expect(Array.from(description).length).toBeLessThanOrEqual(300)
    expect(description.length).toBeGreaterThan(40)
    for (const other of ["ElevenLabs", "Plaud", "Utilities"]) expect(description).toContain(other)
  })

  test("nothing is pinned and no method leaves Code Mode", () => {
    for (const [method, item] of Object.entries(manifest.methods)) {
      expect({ method, pinned: item.pinned }).toEqual({ method, pinned: undefined })
    }
  })

  test("the handler descriptions state what a method does and never its own permission setting", () => {
    const table = createHandlers({
      provider: {} as never,
      manifest,
      version: "0.0.0",
      options: DEFAULTS as unknown as Options,
      keybind: "ctrl+space",
      hostVersion: "2.6.7",
    })
    expect(table.speak.description).toContain("planId")
    expect(table.speak.description).not.toContain("without asking")
    expect(table.speak.description).not.toContain("ask-changes")
    expect(table.plan_speak.description).toContain("planId")
    expect(table.plan_speak.description).not.toContain("without asking")
    expect(table.plan_speak.description).not.toContain("ask-changes")
    expect(table.status.description).toContain("doctor")
    for (const [name, handler] of Object.entries(table)) {
      expect({ name, multiline: handler.description.includes("\n") }).toEqual({ name, multiline: false })
      expect({ name, length: Array.from(handler.description).length <= 300 }).toEqual({ name, length: true })
      for (const other of ["ElevenLabs", "Plaud", "Utilities"]) expect({ name, other, mentioned: handler.description.includes(other) }).toEqual({ name, other, mentioned: true })
    }
  })
})
