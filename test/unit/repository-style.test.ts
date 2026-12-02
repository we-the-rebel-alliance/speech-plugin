// The repository style, as `how-we-work/repository-style.md` states it: the README's sections, the docs site and its
// jobs, and no legacy word in prose. `scripts/repository-check` in principles checks the same rules from outside; this
// test keeps them true between runs, so a pull request that breaks one fails the repository's own gate.
import { describe, expect, test } from "vitest"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(`${root}${path}`, "utf8")
const exists = (path: string) => existsSync(`${root}${path}`)

// The commit of we-the-rebel-alliance/.github that was reviewed: every reusable workflow is called at it.
const REUSABLE = "494b0603415be54b4028b4c33e4f64b1a3d98266"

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

  test("CI calls the reusable plugin workflow, and the required ci check fails closed over every job", () => {
    type Job = {
      readonly uses?: string
      readonly with?: Record<string, string | boolean>
      readonly needs?: string | readonly string[]
      readonly if?: string
      readonly "runs-on"?: string
      readonly env?: Record<string, string>
      readonly steps?: readonly { readonly run?: string; readonly env?: Record<string, string> }[]
    }
    const workflow = parseYaml(read(".github/workflows/ci.yml")) as {
      readonly on?: Record<string, unknown>
      readonly concurrency?: { readonly group?: string; readonly "cancel-in-progress"?: string }
      readonly jobs?: Record<string, Job>
    }
    expect(Object.keys(workflow.on ?? {}).sort()).toEqual(["merge_group", "pull_request", "push"])
    expect(workflow.concurrency?.group).toBe("ci-${{ github.workflow }}-${{ github.ref }}")
    expect(workflow.concurrency?.["cancel-in-progress"]).toBe("${{ github.ref != 'refs/heads/master' }}")
    const plugin = workflow.jobs?.["plugin"]
    expect(plugin?.uses).toBe(`we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-ci.yml@${REUSABLE}`)
    expect(plugin?.with).toEqual({ runner: "boxd-public", install: true })
    // The suites that need Bun, which the reusable workflow does not set up, run in this repository's own job.
    const bun = workflow.jobs?.["bun"]
    expect(bun?.["runs-on"]).toBe("boxd-public")
    const suites = (bun?.steps ?? []).map((step) => step.run ?? "")
    for (const suite of ["npm run test:host", "npm run conformance", "npm run test:pack"]) expect(suites).toContain(suite)
    // A called workflow reports as `<caller> / <callee>`, and the ruleset needs a check named exactly `ci`: the calling
    // job is `plugin`, and the top-level `ci` job is the only one named for the required check.
    const callers = Object.entries(workflow.jobs ?? {})
      .filter(([, job]) => job.uses !== undefined)
      .map(([name]) => name)
    expect(callers).toEqual(["plugin"])
    const ci = workflow.jobs?.["ci"]
    expect(ci?.uses).toBeUndefined()
    expect(ci?.if).toBe("always()")
    const needs = typeof ci?.needs === "string" ? [ci.needs] : [...(ci?.needs ?? [])]
    expect(needs.sort()).toEqual(["bun", "plugin"])
    const env = Object.assign({}, ci?.env, ...(ci?.steps ?? []).map((step) => step.env ?? {}))
    expect(env["PLUGIN_RESULT"]).toBe("${{ needs.plugin.result }}")
    expect(env["BUN_RESULT"]).toBe("${{ needs.bun.result }}")
    const script = ci?.steps?.map((step) => step.run ?? "").join("\n") ?? ""
    expect(script).toContain('if [ "$PLUGIN_RESULT" != "success" ] || [ "$BUN_RESULT" != "success" ]')
    expect(script).toContain("exit 1")
  })

  test("the docs workflow publishes through the reusable workflow on a push to master only", () => {
    const workflow = parseYaml(read(".github/workflows/docs.yml")) as {
      readonly on?: { readonly push?: { readonly branches?: readonly string[] } }
      readonly permissions?: Record<string, string>
      readonly jobs?: Record<string, { readonly uses?: string; readonly with?: Record<string, string>; readonly permissions?: Record<string, string> }>
    }
    expect(workflow.on?.push?.branches).toEqual(["master"])
    // The job grants Pages and the OIDC token; the reusable workflow holds them.
    expect(workflow.permissions?.["pages"]).toBeUndefined()
    const pages = workflow.jobs?.["pages"]
    expect(pages?.uses).toBe(`we-the-rebel-alliance/.github/.github/workflows/reusable-docs-publish.yml@${REUSABLE}`)
    expect(pages?.with).toEqual({ runner: "boxd-public" })
    expect(pages?.permissions).toEqual({ pages: "write", "id-token": "write" })
    // configure-pages, the artefact upload and the deploy come with the reusable workflow, not from a copy here.
    for (const action of ["actions/configure-pages", "actions/upload-pages-artifact", "actions/deploy-pages"])
      expect(read(".github/workflows/docs.yml")).not.toContain(action)
  })

  test("the release workflow calls the reusable plugin release with contents: write", () => {
    const workflow = parseYaml(read(".github/workflows/release.yml")) as {
      readonly on?: { readonly push?: { readonly tags?: readonly string[] } }
      readonly jobs?: Record<string, { readonly uses?: string; readonly with?: Record<string, string>; readonly permissions?: Record<string, string> }>
    }
    expect(workflow.on?.push?.tags).toEqual(["v*"])
    const release = workflow.jobs?.["release"]
    expect(release?.uses).toBe(`we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-release.yml@${REUSABLE}`)
    expect(release?.with).toEqual({ runner: "boxd-public" })
    expect(release?.permissions).toEqual({ contents: "write" })
    // The bare-name SHA256SUMS, the tag on master and `v${version}` checks, and the non-draft Release come from the
    // reusable workflow: nothing here rebuilds dist/ or writes a checksum or a Release itself.
    const text = read(".github/workflows/release.yml")
    for (const own of ["sha256sum", "npm pack", "gh release", "npm run bundle"]) expect(text).not.toContain(own)
  })

  test("every reusable workflow is pinned to the reviewed .github commit", () => {
    const names = readdirSync(`${root}.github/workflows`).filter((name) => name.endsWith(".yml"))
    const uses = names.flatMap((name) =>
      [...read(`.github/workflows/${name}`).matchAll(/^\s*uses:\s*(\S+)$/gm)].map((match) => match[1] ?? ""),
    )
    expect(uses.length).toBe(3)
    for (const use of uses) expect(use).toMatch(new RegExp(`^we-the-rebel-alliance/\\.github/\\.github/workflows/reusable-[a-z-]+\\.yml@${REUSABLE}$`))
  })

  test("the organisation's defaults live once, in .github, and not here", () => {
    for (const path of [".github/ISSUE_TEMPLATE", ".github/PULL_REQUEST_TEMPLATE.md", "SECURITY.md", "pull_request_template.md"])
      expect({ path, exists: exists(path) }).toEqual({ path, exists: false })
    const owners = read(".github/CODEOWNERS")
    expect(owners).toContain("*                         @we-the-rebel-alliance/plugin-maintainers")
    expect(owners).toContain("/package.json             @we-the-rebel-alliance/contract-maintainers")
    expect(owners).toContain("/AGENTS.md                @we-the-rebel-alliance/contract-maintainers")
    expect(owners).toContain("/docs/                    @we-the-rebel-alliance/contract-maintainers")
  })

  test("the package is private, its description is in house style, and the contract resolves over https", () => {
    const pkg = JSON.parse(read("package.json")) as { private?: boolean; description: string }
    expect(pkg.private).toBe(true)
    expect(pkg.description.length).toBeLessThanOrEqual(120)
    expect(pkg.description.endsWith(".")).toBe(false)
    const lock = JSON.parse(read("package-lock.json")) as {
      readonly packages?: Record<string, { readonly resolved?: string }>
    }
    const contract = lock.packages?.["node_modules/@we-the-rebel-alliance/plugin-contract"]
    expect(contract?.resolved).toMatch(/^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#/)
    expect(read("package-lock.json")).not.toContain("git+ssh")
  })

  test("no legacy word appears in the README, the docs or the metadata files", () => {
    const metadata = ["README.md", "mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "package.json"].filter(exists)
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
