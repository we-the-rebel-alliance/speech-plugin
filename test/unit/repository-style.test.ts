// The repository style, as `how-we-work/repository-style.md` states it: the README's sections, the docs site and its
// jobs, and no legacy word in prose. `scripts/repository-check` in principles checks the same rules from outside; this
// test keeps them true between runs, so a pull request that breaks one fails the repository's own gate.
import { describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(`${root}${path}`, "utf8")
const exists = (path: string) => existsSync(`${root}${path}`)

const SECTIONS = ["What it does", "Contract", "Highlights", "30-second start", "Documentation", "Development", "Release", "Licence"]
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"]

// Built from parts so that the forbidden scan never reads an app's name as a literal, and no legacy word sits in this
// file as a word of its own.
const APP = ["Jel", "ly"].join("")
const ARTIFACTS = ["to", "qan artifacts"].join("")
const LEGACY: readonly { readonly what: string; readonly pattern: RegExp }[] = [
  { what: "an old repository path", pattern: /(?<!@)\bjoe-broadhead\/(?:opencode-[a-z0-9-]+|messaging|heyjelly-deploy|[a-z0-9-]+-plugin)\b/ },
  { what: "an old package name", pattern: /(?<![\w/@])opencode-mem(?:ory)?\b/ },
  { what: "a package name outside code", pattern: /@joe-broadhead\/[a-z0-9-]+/ },
  { what: "the app's old name", pattern: new RegExp(`\\bhey[\\s-]*${APP}\\b`, "i") },
  { what: "the app's old name, capitalised", pattern: new RegExp(`\\b${APP}\\b`) },
  { what: "the messaging product's old name", pattern: /\bParley\b/ },
  { what: "the memory product's old name", pattern: /\bMneme\b/ },
  { what: "an old artifacts name", pattern: new RegExp(`\\b${ARTIFACTS}\\b`, "i") },
  { what: "history", pattern: /\b(?:split from|formerly|moved from|renamed from)\b/i },
]

/** The prose of a file: code blocks, HTML comments and inline code say nothing about a legacy word. */
function prose(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/~~~[\s\S]*?~~~/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`[^`\n]*`/g, "")
}

/** Every Markdown file below a directory, relative to the repository root. */
function markdownFiles(directory: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(`${root}${directory}`, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`
    if (entry.isDirectory()) found.push(...markdownFiles(path))
    else if (entry.name.endsWith(".md")) found.push(path)
  }
  return found
}

/** The file a relative link names, or nothing when the link leaves the repository. */
function localTarget(target: string): string | undefined {
  if (target.startsWith("http://") || target.startsWith("https://") || target.startsWith("mailto:") || target.startsWith("#")) return undefined
  const path = target.split("#")[0]?.split("?")[0] ?? ""
  return path === "" ? undefined : path
}

describe("the repository style", () => {
  test("the README has the product's title, the standard's sections in order, and links that resolve", () => {
    const readme = prose(read("README.md"))
    const title = /^#\s+(.+)$/m.exec(readme)?.[1]?.trim() ?? ""
    expect(title).toBe("Voice plugin for OpenCode")
    const heads = [...readme.matchAll(/^##\s+(.+)$/gm)].map((match) => (match[1] ?? "").trim().toLowerCase())
    const at = SECTIONS.map((section) => heads.findIndex((head) => head.startsWith(section.toLowerCase())))
    expect(at.filter((index) => index < 0)).toEqual([])
    expect([...at].sort((left, right) => left - right)).toEqual(at)
    const links = [...readme.matchAll(/\]\(([^)\s]+)\)/g)]
      .map((match) => match[1] ?? "")
      .map(localTarget)
      .filter((target): target is string => target !== undefined)
    expect(links.length).toBeGreaterThan(0)
    expect(links.filter((target) => !exists(target))).toEqual([])
  })

  test("the README's contract has its five lines, and the docs page says the same in full", () => {
    const section = /^##\s+Contract\s*$([\s\S]*?)(?=^##\s|$(?![\s\S]))/m.exec(read("README.md"))?.[1] ?? ""
    expect(section).not.toBe("")
    const missing = CONTRACT.filter((label) => !new RegExp(`^\\s*[-*]\\s+\\*\\*${label}:\\*\\*[ \\t]+\\S`, "m").test(section))
    expect(missing).toEqual([])
    const order = CONTRACT.map((label) => section.indexOf(`**${label}:**`))
    expect(order).toEqual([...order].sort((left, right) => left - right))
    const page = read("docs/reference/contract.md")
    const sections = page.split(/^##\s+/m)
    const absent = CONTRACT.filter((label) => {
      const part = sections.find((section) => section.startsWith(`${label}\n`))
      return part === undefined || part.slice(label.length + 1).trim() === ""
    })
    expect(absent).toEqual([])
    const headings = CONTRACT.map((label) => page.indexOf(`## ${label}`))
    expect(headings).toEqual([...headings].sort((left, right) => left - right))
  })

  test("the docs site has the four sections, the standard's pages and a Material config with its own nav", () => {
    for (const directory of ["docs/getting-started", "docs/guides", "docs/reference", "docs/development"]) {
      expect(markdownFiles(directory).length).toBeGreaterThan(0)
    }
    for (const page of [
      "docs/index.md",
      "docs/getting-started/installation.md",
      "docs/getting-started/quickstart.md",
      "docs/guides/dictation.md",
      "docs/guides/speaking.md",
      "docs/reference/contract.md",
      "docs/reference/errors.md",
      "docs/development/testing.md",
      "docs/development/ci.md",
      "docs/development/release.md",
    ]) {
      expect({ page, exists: exists(page) }).toEqual({ page, exists: true })
    }
    const config = read("mkdocs.yml")
    expect(config).toMatch(/name: material/)
    expect(config).toMatch(/site_name: voice-plugin/)
    expect(config).toMatch(/repo_url: https:\/\/github\.com\/we-the-rebel-alliance\/voice-plugin/)
    for (const section of ["Getting started:", "Guides:", "Reference:", "Development:"]) expect(config).toContain(section)
    expect(config).toContain("Contract: reference/contract.md")
    for (const asset of ["docs/stylesheets/extra.css", "docs/javascripts/mermaid-init.js"])
      expect({ asset, exists: exists(asset) }).toEqual({ asset, exists: true })
  })

  test("every docs requirement is pinned with ==", () => {
    const requirements = read("docs/requirements.txt")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"))
    expect(requirements.length).toBeGreaterThan(0)
    expect(requirements.filter((line) => !line.includes("=="))).toEqual([])
  })

  test("CI builds the site strictly on boxd-public, and the required ci check fails closed over docs and check", () => {
    type Job = {
      readonly needs?: string | readonly string[]
      readonly if?: string
      readonly "runs-on"?: string
      readonly env?: Record<string, string>
      readonly steps?: readonly { readonly run?: string; readonly env?: Record<string, string> }[]
    }
    const workflow = parseYaml(read(".github/workflows/ci.yml")) as { readonly jobs?: Record<string, Job> }
    const docs = workflow.jobs?.["docs"]
    expect(docs?.["runs-on"]).toBe("boxd-public")
    expect(docs?.steps?.some((step) => step.run?.includes("mkdocs build --strict"))).toBe(true)
    expect(workflow.jobs?.["check"]?.["runs-on"]).toBe("boxd-public")
    const ci = workflow.jobs?.["ci"]
    expect(ci?.if).toBe("always()")
    const needs = typeof ci?.needs === "string" ? [ci.needs] : [...(ci?.needs ?? [])]
    expect(needs.sort()).toEqual(["check", "docs"])
    const env = Object.assign({}, ci?.env, ...(ci?.steps ?? []).map((step) => step.env ?? {}))
    expect(env["DOCS_RESULT"]).toBe("${{ needs.docs.result }}")
    expect(env["CHECK_RESULT"]).toBe("${{ needs.check.result }}")
    const script = ci?.steps?.map((step) => step.run ?? "").join("\n") ?? ""
    expect(script).toContain('[ "$DOCS_RESULT" != "success" ]')
    expect(script).toContain('[ "$CHECK_RESULT" != "success" ]')
    expect(script).toContain("exit 1")
  })

  test("the docs workflow publishes on a push to master only", () => {
    const workflow = parseYaml(read(".github/workflows/docs.yml")) as {
      readonly on?: { readonly push?: { readonly branches?: readonly string[] } }
      readonly permissions?: Record<string, string>
      readonly jobs?: Record<string, { readonly if?: string }>
    }
    expect(workflow.on?.push?.branches).toEqual(["master"])
    expect(workflow.permissions?.["pages"]).toBe("write")
    const deploy = workflow.jobs?.["deploy"]?.if ?? ""
    expect(deploy).toMatch(/github\.event_name == 'push'/)
    expect(deploy).toMatch(/github\.ref == 'refs\/heads\/master'/)
  })

  test("the Release's SHA256SUMS names bare files, so sha256sum -c passes on a download", () => {
    const workflow = parseYaml(read(".github/workflows/release.yml")) as {
      readonly jobs?: Record<string, { readonly steps?: readonly { readonly name?: string; readonly run?: string }[] }>
    }
    const steps = workflow.jobs?.["release"]?.steps ?? []
    const pack = steps.findIndex((step) => step.name === "Pack the release files")
    const check = steps.findIndex((step) => step.name === "Check the files against SHA256SUMS")
    const create = steps.findIndex((step) => step.name === "Create the GitHub Release")
    expect(pack).toBeGreaterThanOrEqual(0)
    expect(check).toBeGreaterThan(pack)
    expect(create).toBeGreaterThan(check)
    const packScript = steps[pack]?.run ?? ""
    const write = "sha256sum ./*.tgz ./conformance.json > SHA256SUMS"
    expect(packScript).toContain(write)
    expect(packScript.indexOf(write)).toBeGreaterThan(packScript.indexOf('cd "$RUNNER_TEMP/release"'))
    const checkScript = steps[check]?.run ?? ""
    expect(checkScript).toContain('cd "$RUNNER_TEMP/release"')
    expect(checkScript).toContain("sha256sum -c SHA256SUMS")

    const runner = mkdtempSync(join(tmpdir(), "release-runner-"))
    const download = mkdtempSync(join(tmpdir(), "release-download-"))
    try {
      const folder = join(runner, "release")
      mkdirSync(folder)
      writeFileSync(join(folder, "voice-plugin-0.0.0.tgz"), "the tarball")
      writeFileSync(join(folder, "conformance.json"), "{}\n")
      // The write runs where its step's `cd` left it, so each line names a file beside the sums.
      execFileSync("bash", ["-c", `set -euo pipefail\n${write}`], { cwd: folder, stdio: "pipe" })
      const sums = readFileSync(join(folder, "SHA256SUMS"), "utf8").trim().split("\n")
      expect(sums.length).toBe(2)
      for (const line of sums) {
        const name = line.split(/\s+/).slice(1).join(" ")
        expect(name).toMatch(/^\.\/[^/]+$/)
      }
      // The check step runs in that folder, and the same command passes in the folder a person downloads.
      execFileSync("bash", ["-c", checkScript], { cwd: runner, env: { ...process.env, RUNNER_TEMP: runner }, stdio: "pipe" })
      for (const file of ["voice-plugin-0.0.0.tgz", "conformance.json", "SHA256SUMS"]) copyFileSync(join(folder, file), join(download, file))
      execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: download, stdio: "pipe" })
    } finally {
      rmSync(runner, { recursive: true, force: true })
      rmSync(download, { recursive: true, force: true })
    }
  })

  test("no legacy word appears in the README, the docs or the metadata files", () => {
    const metadata = ["README.md", "mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "package.json"].filter(exists)
    const docs = markdownFiles("docs").filter((path) => !/^docs\/(?:decisions|adr|adrs)\//.test(path))
    const hits: string[] = []
    for (const path of [...metadata, ...docs]) {
      const lines = prose(read(path)).split(/\r?\n/)
      for (const { what, pattern } of LEGACY) {
        const at = lines.findIndex((line) => pattern.test(line))
        if (at >= 0) hits.push(`${path}:${at + 1}: ${what}`)
      }
    }
    expect(hits).toEqual([])
  })

  test("the README names no issue, decision or pull request number", () => {
    const lines = prose(read("README.md")).split(/\r?\n/)
    expect(lines.flatMap((line, index) => (/#\d+/.test(line) || /\bD\d{3,4}\b/.test(line) ? [`README.md:${index + 1}`] : []))).toEqual([])
  })
})
