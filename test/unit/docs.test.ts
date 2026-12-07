import { describe, expect, test } from "vitest"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderGeneratedDocs } from "@we-the-rebel-alliance/plugin-contract/conformance"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(`${root}${path}`, "utf8")
const pkg = JSON.parse(read("package.json")) as { version: string; capabilities: Manifest }
const manifest = pkg.capabilities
const version = pkg.version

const FILES = [
  "README.md",
  "AGENTS.md",
  "CONTRIBUTING.md",
  "CHANGELOG.md",
  "LICENSE",
  "NOTICE",
  "docs/index.md",
  "docs/capabilities.md",
  "docs/configuration.md",
  "docs/accounts.md",
  "docs/architecture.md",
  "docs/security.md",
  "docs/automations.md",
  "docs/getting-started/installation.md",
  "docs/getting-started/quickstart.md",
  "docs/guides/dictation.md",
  "docs/guides/speaking.md",
  "docs/guides/engine.md",
  "docs/reference/contract.md",
  "docs/reference/errors.md",
  "docs/development/testing.md",
  "docs/development/ci.md",
  "docs/development/release.md",
]

const normalise = (text: string) => text.replace(/\r\n/g, "\n").split("\n").map((line) => line.trimEnd()).join("\n").trim()

/** The body between a generated section's markers. */
function block(file: string, section: string): string {
  const text = read(file)
  const start = `<!-- generated:${section} -->`
  const end = `<!-- /generated:${section} -->`
  const from = text.indexOf(start)
  expect(from, `${file} has ${start}`).toBeGreaterThanOrEqual(0)
  const to = text.indexOf(end)
  expect(to, `${file} has ${end}`).toBeGreaterThan(from)
  return text.slice(from + start.length, to)
}

/** Every Markdown page below a directory, so a new page cannot keep an older pin. */
function markdownPages(directory: string): string[] {
  return readdirSync(`${root}${directory}`, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? markdownPages(`${directory}/${entry.name}`) : entry.name.endsWith(".md") ? [`${directory}/${entry.name}`] : [],
  )
}

describe("the documentation set", () => {
  test("has every file the standard requires", () => {
    for (const file of FILES) expect({ file, exists: existsSync(`${root}${file}`) }).toEqual({ file, exists: true })
  })

  test("the generated sections match the manifest", () => {
    const rendered = renderGeneratedDocs(manifest)
    expect(normalise(block("README.md", "capabilities"))).toBe(normalise(rendered.capabilities))
    expect(normalise(block("README.md", "errors"))).toBe(normalise(rendered.errors))
    expect(normalise(block("docs/capabilities.md", "capabilities"))).toBe(normalise(rendered.capabilities))
    expect(normalise(block("docs/configuration.md", "configuration"))).toBe(normalise(rendered.configuration))
  })

  test("the package version is the newest CHANGELOG release", () => {
    const changelog = read("CHANGELOG.md")
    expect(changelog).toMatch(/^# Changelog/m)
    const headings = [...changelog.matchAll(/^## \[?([^\]\s]+)\]?(?:\s|$)/gm)].map((match) => match[1])
    expect(headings[0]).toBe(version)
    expect(headings).toContain("0.0.0")
  })

  test("no doc claims an engine or model ships in the package", () => {
    for (const file of ["README.md", "docs/architecture.md"]) {
      const text = read(file)
      expect(text.toLowerCase()).not.toContain("ships the engine")
      expect(text).toContain("/speech-install")
    }
  })

  test("the docs name the speech-plugin cache root and not the old one", () => {
    expect(read("docs/configuration.md")).toContain("`speech-plugin`")
    expect(read("docs/architecture.md")).toContain("<cache>")
    // Built from parts so the old name is a negative assertion, not a literal the release scan would flag.
    const oldCache = ["opencode", "voice"].join("-")
    const priorCache = ["voice", "plugin"].join("-")
    for (const file of ["README.md", "docs/architecture.md", "docs/configuration.md"]) {
      expect(read(file)).not.toContain(oldCache)
      expect(read(file)).not.toContain(priorCache)
    }
  })

  test("the README names the release install line", () => {
    expect(read("README.md")).toContain(`github:we-the-rebel-alliance/speech-plugin#v${version}`)
  })

  test("the installation page names the latest release it installs", () => {
    const page = read("docs/getting-started/installation.md")
    expect(page).toContain(`opencode plugin add github:we-the-rebel-alliance/speech-plugin#v${version}`)
    expect(page).toContain(`\`v${version}\` is the latest release`)
  })

  test("every install line in the README and the docs pins the package version", () => {
    const pins = [read("README.md"), ...markdownPages("docs").map(read)].flatMap((text) => [...text.matchAll(/speech-plugin#v\d+\.\d+\.\d+/g)].map((match) => match[0]))
    expect(pins.length).toBeGreaterThan(0)
    expect([...new Set(pins)]).toEqual([`speech-plugin#v${version}`])
  })

  test("the lock file names the package version", () => {
    const lock = JSON.parse(read("package-lock.json")) as { version: string; packages: Record<string, { version?: string }> }
    expect({ root: lock.version, workspace: lock.packages[""]?.version }).toEqual({ root: version, workspace: version })
  })

  test("the release page describes the version line without a number", () => {
    const page = read("docs/development/release.md")
    expect(page).not.toMatch(/package version stays/i)
    expect(page).toContain("The package version moves only in the pull request that prepares a release, and the tag names it.")
  })

  test("the docs describe the one status shape and the doctor method", () => {
    expect(read("docs/capabilities.md")).toContain("doctor")
    expect(read("docs/architecture.md")).toContain("doctor")
    expect(read("README.md")).toContain("`doctor`")
  })

  test("no doc names a tool the manifest does not declare", () => {
    const declared = Object.keys(manifest.methods)
    for (const file of FILES.filter((name) => name.endsWith(".md"))) {
      const text = read(file)
      for (const match of text.matchAll(/tools\.speech\.([a-z_]+)/g)) expect(declared).toContain(match[1]!)
      for (const match of text.matchAll(/(?<![\w.])speech_([a-z_]+)/g)) expect(declared).toContain(match[1]!)
    }
  })
})
