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
const tag = `v${version}`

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

  test("the docs and skill state the truthful local scope: no sign-in, no file transcription or export", () => {
    for (const file of ["README.md", "docs/reference/contract.md", "docs/capabilities.md", "skills/speech/SKILL.md"]) {
      const text = read(file)
      expect(text.toLowerCase()).toContain("no file input")
    }
    expect(read("docs/accounts.md")).toContain("signs in to nothing")
    expect(read("skills/speech/SKILL.md")).toContain("no account")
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
    expect(read("README.md")).toContain(`github:we-the-rebel-alliance/speech-plugin#${tag}`)
  })

  test("the installation page names the release tag it installs", () => {
    const page = read("docs/getting-started/installation.md")
    expect(page).toContain(`opencode plugin add github:we-the-rebel-alliance/speech-plugin#${tag}`)
    expect(page).toContain(`\`${tag}\` is the current release for OpenCode 2.6.7.`)
  })

  test("every install line in the README and the docs pins the package version", () => {
    const pins = [read("README.md"), ...markdownPages("docs").map(read)].flatMap((text) =>
      [...text.matchAll(/speech-plugin#(?:beta-v\d+\.\d+\.\d+|v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/g)].map((match) => match[0]),
    )
    expect(pins.length).toBeGreaterThan(0)
    expect([...new Set(pins)]).toEqual([`speech-plugin#${tag}`])
  })

  test("the docs name the exact host and the v2 manifest without old range claims", () => {
    const text = [read("README.md"), read("docs/architecture.md"), read("docs/getting-started/installation.md"), read("docs/development/testing.md")].join("\n")
    expect(text).toContain("2.6.7")
    expect(text).not.toContain(">=2.5.1 <2.7.0")
    expect(text).not.toContain("2.6.4")
    expect(text).not.toContain("2.5.1")
    expect(manifest.version).toBe(2)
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

  test("the docs state allow-by-default permissions and keep no stale RPC ask-only claim", () => {
    for (const file of ["README.md", "docs/capabilities.md", "docs/configuration.md", "docs/security.md", "docs/guides/speaking.md", "docs/automations.md", "skills/speech/SKILL.md"]) {
      expect(read(file)).toMatch(/allowed by default|allow-by-default/i)
    }
    for (const file of ["README.md", "docs/capabilities.md", "docs/security.md", "docs/guides/speaking.md", "docs/automations.md", "skills/speech/SKILL.md"]) {
      expect(read(file)).not.toMatch(/an allow rule alone is refused|needs one of the contract's two confirmations|needs an ask or a host-signed action grant/i)
    }
  })

  test("the docs keep the immutable v0.0.0-beta.2 release only for the pinned Aurum binaries", () => {
    for (const file of ["docs/guides/engine.md", "docs/reference/contract.md", "docs/development/release.md"]) {
      expect(read(file)).toContain("v0.0.0-beta.2")
    }
    for (const file of ["README.md", "docs/getting-started/installation.md", "docs/configuration.md", "docs/development/release.md", "docs/reference/contract.md"]) {
      expect(read(file)).not.toMatch(/speech-plugin#v0\.0\.0-beta/)
    }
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
