// The repository style, as `how-we-work/repository-style.md` states it: the README's sections, the docs site and its
// jobs, and no legacy word in prose. `scripts/repository-check` in principles checks the same rules from outside; this
// test keeps them true between runs, so a pull request that breaks one fails the repository's own gate.
import { describe, expect, test } from "vitest"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(`${root}${path}`, "utf8")
const exists = (path: string) => existsSync(`${root}${path}`)

// The commit of we-the-rebel-alliance/.github that was reviewed: every reusable workflow is called at it.
const REUSABLE = "9845d9676dc7424f09171cec82ebefa97e77b88a"

const SECTIONS = ["What it does", "Contract", "Highlights", "30-second start", "Documentation", "Development", "Release", "Licence"]
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"]

// Built from parts so that the forbidden scan never reads an app's name as a literal, and no legacy word sits in this
// file as a word of its own.
const APP = ["Jel", "ly"].join("")
const ARTIFACTS = ["to", "qan artifacts"].join("")
/** The deploy repository's old slug, which the legacy pattern refuses; it is assembled here so this file carries none. */
const DEPLOY_SLUG = ["hey", APP.toLowerCase(), "-deploy"].join("")
const LEGACY: readonly { readonly what: string; readonly pattern: RegExp }[] = [
  {
    what: "an old repository path",
    pattern: new RegExp(`(?<!@)\\bjoe-broadhead/(?:opencode-[a-z0-9-]+|messaging|${DEPLOY_SLUG}|[a-z0-9-]+-plugin)\\b`),
  },
  { what: "an old package name", pattern: /(?<![\w/@])opencode-mem(?:ory)?\b/ },
  { what: "a package name outside code", pattern: /@joe-broadhead\/[a-z0-9-]+/ },
  { what: "the app's old name", pattern: new RegExp(`\\bhey[\\s-]*${APP}\\b`, "i") },
  { what: "the app's old name, capitalised", pattern: new RegExp(`\\b${APP}\\b`) },
  { what: "the messaging product's old name", pattern: /\bParley\b/ },
  { what: "the memory product's old name", pattern: /\bMneme\b/ },
  { what: "an old artifacts name", pattern: new RegExp(`\\b${ARTIFACTS}\\b`, "i") },
  { what: "history", pattern: /\b(?:split from|formerly|moved from|renamed from)\b/i },
]

/**
 * A TypeScript file without its comments, so a name in a comment is not read as a reader of it. Both whole-line and
 * trailing `//` comments go, and a `//` inside a string literal is left alone.
 */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1|\/\/[^\n]*/g, (match, quote: string | undefined) => (quote === undefined ? "" : match))
}

/** One local binding a file takes: its name, and the module path it came from. */
interface Binding {
  readonly name: string
  readonly from: string
}

/**
 * The bindings a file takes from an import or a re-export: `a` and `b` from `import { a, b as c }`, `d` from
 * `import d from`, and every name in `import * as e`. `const { a: c } = await import(...)` binds `c`, and the module
 * is the path beside it. A binding keeps its module so a name imported from a package cannot be read as a reader of
 * the plugin's own export of the same name.
 */
function importedBindings(text: string): Binding[] {
  const bindings: Binding[] = []
  const clean = stripComments(text)
  const named = (body: string | undefined, from: string | undefined) => {
    for (const part of (body ?? "").split(",")) {
      // `type D` marks a type-only binding: the local name is `D`, the same as any other.
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]?.trim() ?? ""
      if (name !== "" && from !== undefined) bindings.push({ name, from })
    }
  }
  for (const match of clean.matchAll(/(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) named(match[1], match[2])
  // `const { a, b: c } = await import("…")` binds `a` and `c`.
  for (const match of clean.matchAll(/const\s*\{([^}]*)\}\s*=\s*await\s+import\(\s*["']([^"']+)["']/g)) {
    for (const part of (match[1] ?? "").split(",")) {
      const name = part.trim().split(":").pop()?.trim() ?? ""
      if (name !== "" && match[2] !== undefined) bindings.push({ name, from: match[2] })
    }
  }
  for (const match of clean.matchAll(/import\s+\*\s+as\s+([A-Za-z0-9_]+)\s+from\s*["']([^"']+)["']/g)) {
    if (match[1] !== undefined && match[2] !== undefined) bindings.push({ name: match[1], from: match[2] })
  }
  for (const match of clean.matchAll(/^import\s+([A-Za-z0-9_]+)(?:\s*,[^"]*)?\s+from\s*["']([^"']+)["']/gm)) {
    if (match[1] !== undefined && match[2] !== undefined) bindings.push({ name: match[1], from: match[2] })
  }
  return bindings
}

/** The local names a file binds, with their modules. */
function importedNames(text: string): string[] {
  return importedBindings(text).map((binding) => binding.name)
}

/** True when an import path names a file in this repository rather than a package or a Node built-in. */
function localModule(from: string): boolean {
  return from.startsWith("./") || from.startsWith("../")
}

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

/** Every file below a directory, relative to the repository root. */
function treeFiles(directory: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(`${root}${directory}`, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`
    if (entry.isDirectory()) found.push(...treeFiles(path))
    else found.push(path)
  }
  return found
}

/** The SHA-256 of a file, as its attribution pins it. */
function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(`${root}${path}`)).digest("hex")
}

/** Every property of a JSON Schema, at every depth, that names no title. */
function untitled(schema: unknown, path = "$"): string[] {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) return []
  const record = schema as Record<string, unknown>
  const found: string[] = []
  const properties = record["properties"]
  if (typeof properties === "object" && properties !== null && !Array.isArray(properties)) {
    for (const [name, child] of Object.entries(properties as Record<string, unknown>)) {
      const property = typeof child === "object" && child !== null ? (child as Record<string, unknown>) : {}
      if (typeof property["title"] !== "string" || property["title"].trim() === "") found.push(`${path}.properties.${name}`)
      found.push(...untitled(child, `${path}.properties.${name}`))
    }
  }
  for (const key of ["items", "additionalProperties", "$defs", "definitions"]) found.push(...untitled(record[key], `${path}.${key}`))
  for (const key of ["oneOf", "anyOf", "allOf"]) {
    const list = record[key]
    if (Array.isArray(list)) for (const [index, child] of list.entries()) found.push(...untitled(child, `${path}.${key}[${index}]`))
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
    expect(title).toBe("Speech plugin for OpenCode")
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
    expect(config).toMatch(/site_name: speech-plugin/)
    expect(config).toMatch(/repo_url: https:\/\/github\.com\/we-the-rebel-alliance\/speech-plugin/)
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

  test("CI calls the reusable plugin workflow, builds the site and runs the brand guard, and the required ci check fails closed", () => {
    type Job = {
      readonly uses?: string
      readonly with?: Record<string, string | boolean>
      readonly needs?: string | readonly string[]
      readonly if?: string
      readonly "runs-on"?: string
      readonly env?: Record<string, string>
      readonly steps?: readonly { readonly run?: string; readonly uses?: string; readonly env?: Record<string, string> }[]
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
    // The site is built here too, for the face proof the standard asks of every repository.
    const docs = workflow.jobs?.["docs"]
    expect(docs?.["runs-on"]).toBe("boxd-public")
    const docsSteps = (docs?.steps ?? []).map((step) => step.run ?? "").join("\n")
    expect(docsSteps).toContain("mkdocs build --strict")
    expect(docsSteps).toContain('--md-code-font: "OpenMono"')
    expect(docsSteps).toContain("site/fonts/openmono/")
    // The brand guard runs in a job the required check needs, with its self-test.
    const brand = workflow.jobs?.["brand"]
    expect(brand?.["runs-on"]).toBe("boxd-public")
    const brandSteps = (brand?.steps ?? []).map((step) => step.run ?? "").join("\n")
    expect(brandSteps).toContain("node scripts/brand-guard.mjs --self-test")
    expect(brandSteps).toContain("node scripts/brand-guard.mjs")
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
    expect(needs.sort()).toEqual(["brand", "bun", "docs", "plugin"])
    const env = Object.assign({}, ci?.env, ...(ci?.steps ?? []).map((step) => step.env ?? {}))
    expect(env["RESULTS"]).toBe("${{ join(needs.*.result, ' ') }}")
    const script = ci?.steps?.map((step) => step.run ?? "").join("\n") ?? ""
    expect(script).toContain('for result in $RESULTS')
    expect(script).toContain('if [ "$result" != "success" ]')
    expect(script).toContain("exit 1")
  })

  test("the docs workflow builds the site and deploys to Pages only from a push to master", () => {
    const workflow = parseYaml(read(".github/workflows/docs.yml")) as {
      readonly on?: { readonly push?: { readonly branches?: readonly string[] } }
      readonly permissions?: Record<string, string>
      readonly env?: Record<string, string>
      readonly jobs?: Record<string, {
        readonly needs?: string
        readonly if?: string
        readonly "runs-on"?: string
        readonly permissions?: Record<string, string>
        readonly env?: Record<string, string>
        readonly steps?: readonly { readonly run?: string; readonly uses?: string }[]
      }>
    }
    expect(workflow.on?.push?.branches).toEqual(["master"])
    expect(workflow.permissions?.["pages"]).toBeUndefined()
    const build = workflow.jobs?.["build"]
    expect(build?.["runs-on"]).toBe("boxd-public")
    // Every `boxd-public` runner intercepts outbound TLS with a CA in the OS bundle; Node actions need
    // `NODE_EXTRA_CA_CERTS` to trust it, so both `configure-pages` and `deploy-pages` receive the bundle path.
    expect(build?.env?.NODE_EXTRA_CA_CERTS ?? workflow.env?.NODE_EXTRA_CA_CERTS).toBe("/etc/ssl/certs/ca-certificates.crt")
    // `configure-pages` reads the Pages configuration with the token, so the build job names both scopes itself; a
    // job-level block sets every scope it does not name to `none`.
    expect(build?.permissions).toEqual({ contents: "read", pages: "write" })
    const steps = build?.steps ?? []
    const runs = steps.map((step) => step.run ?? "").join("\n")
    expect(runs).toContain("mkdocs build --strict")
    expect(runs).toContain("site/fonts/openmono/")
    const uses = steps.map((step) => step.uses ?? "")
    expect(uses).toContain("actions/configure-pages@45bfe0192ca1faeb007ade9deae92b16b8254a0d")
    expect(uses).toContain("actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9")
    const deploy = workflow.jobs?.["deploy"]
    // The deploy job carries the condition, so a manual run on another branch builds and stops.
    expect(deploy?.needs).toBe("build")
    expect(deploy?.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/master'")
    expect(deploy?.permissions).toEqual({ pages: "write", "id-token": "write" })
    expect(deploy?.env?.NODE_EXTRA_CA_CERTS ?? workflow.env?.NODE_EXTRA_CA_CERTS).toBe("/etc/ssl/certs/ca-certificates.crt")
    expect((deploy?.steps ?? []).map((step) => step.uses ?? "")).toContain("actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346")
  })

  test("the release workflow calls the reusable plugin release with contents: write", () => {
    const workflow = parseYaml(read(".github/workflows/release.yml")) as {
      readonly on?: { readonly push?: { readonly tags?: readonly string[] } }
      readonly jobs?: Record<string, {
        readonly uses?: string
        readonly with?: Record<string, string>
        readonly permissions?: Record<string, string>
        readonly steps?: readonly unknown[]
      }>
    }
    expect(workflow.on?.push?.tags).toEqual(["v*"])
    const release = workflow.jobs?.["release"]
    expect(release?.uses).toBe(`we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-release.yml@${REUSABLE}`)
    expect(release?.with).toEqual({ runner: "boxd-public" })
    expect(release?.permissions).toEqual({ contents: "write" })
    // A job that calls a reusable workflow takes no steps of its own, so nothing here can rebuild dist/, write a
    // checksum or create a Release. The bare-name SHA256SUMS, the tag on master and `v${version}` checks and the
    // non-draft Release all come from the reusable workflow.
    expect(release?.steps).toBeUndefined()
    // Comment lines are dropped first, so a note that names the reusable workflow's own step is not read as a step of
    // this one; a real `run:` step that names any of these still fails.
    const scan = (text: string) =>
      text
        .split(/\r?\n/)
        .filter((line) => !line.trimStart().startsWith("#"))
        .join("\n")
    const own = ["sha256sum", "npm pack", "gh release", "npm run bundle"]
    for (const step of own) {
      // The scan proves it catches a hand-written step, so a later one cannot slip through the note above.
      expect(scan(`  release:\n    steps:\n      - run: ${step} -- * > SHA256SUMS\n`)).toContain(step)
    }
    for (const step of own) expect(scan(read(".github/workflows/release.yml"))).not.toContain(step)
  })

  test("every reusable workflow and every action is pinned by commit", () => {
    const names = readdirSync(`${root}.github/workflows`).filter((name) => name.endsWith(".yml"))
    const uses = names.flatMap((name) =>
      [...read(`.github/workflows/${name}`).matchAll(/^\s*uses:\s*(\S+)(?:\s+#.*)?$/gm)].map((match) => match[1] ?? ""),
    )
    const reusable = uses.filter((use) => use.startsWith("we-the-rebel-alliance/.github/"))
    // The plugin CI and the plugin release are the org's; the docs site builds here so the face proof runs here too.
    expect(reusable.sort()).toEqual([
      `we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-ci.yml@${REUSABLE}`,
      `we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-release.yml@${REUSABLE}`,
    ])
    const actions = uses.filter((use) => !use.startsWith("we-the-rebel-alliance/.github/"))
    expect(actions.length).toBeGreaterThan(0)
    for (const action of actions) expect(action).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+@[0-9a-f]{40}$/)
  })

  test("the actionlint config names every runner label", () => {
    const config = read(".github/actionlint.yaml")
    for (const label of ["boxd", "boxd-public", "boxd-windows", "boxd-deploy"]) expect(config).toContain(label)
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

  test("no em dash or en dash appears in the README, the docs or the metadata files", () => {
    const metadata = ["README.md", "mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "package.json"].filter(exists)
    const docs = markdownFiles("docs").filter((path) => !/^docs\/(?:decisions|adr|adrs)\//.test(path))
    const hits = [...metadata, ...docs].filter((path) => /[\u2014\u2013]/.test(prose(read(path))))
    expect(hits).toEqual([])
  })

  test("the README names no issue, decision or pull request number", () => {
    const lines = prose(read("README.md")).split(/\r?\n/)
    expect(lines.flatMap((line, index) => (/#\d+/.test(line) || /\bD\d{3,4}\b/.test(line) ? [`README.md:${index + 1}`] : []))).toEqual([])
  })

  test("the site sets code in OpenMono and text in Inter, from its own pinned files", () => {
    const faces = {
      openmono: ["OpenMono-Regular.woff2", "OpenMono-Italic.woff2", "OpenMono-SemiBold.woff2", "OpenMono-Bold.woff2"],
      inter: ["InterVariable.woff2", "InterVariable-Italic.woff2"],
    }
    for (const [family, names] of Object.entries(faces)) {
      for (const face of names) expect({ face, exists: exists(`docs/fonts/${family}/${face}`) }).toEqual({ face, exists: true })
      expect({ family, licence: exists(`docs/fonts/${family}/OFL.txt`) }).toEqual({ family, licence: true })
      const attribution = read(`docs/fonts/${family}/ATTRIBUTION.md`)
      expect({ family, surname: attribution.includes(family === "openmono" ? "anomalyco/openmono" : "rsms/inter") }).toEqual({ family, surname: true })
      for (const face of names) {
        // The pin is the file's own digest, so a replaced face fails here before it changes the site's voice.
        expect({ face, pinned: attribution.includes(`\`${face}\``) && attribution.includes(sha256(`docs/fonts/${family}/${face}`)) }).toEqual({ face, pinned: true })
      }
    }
    const stylesheet = read("docs/stylesheets/extra.css")
    for (const face of faces.openmono) expect(stylesheet).toContain(`url("../fonts/openmono/${face}")`)
    for (const face of faces.inter) expect(stylesheet).toContain(`url("../fonts/inter/${face}")`)
    expect(stylesheet).toContain('--md-code-font: "OpenMono"')
    expect(stylesheet).toContain('--md-text-font: "Inter"')
    expect(read("mkdocs.yml")).toMatch(/^\s{2}font: false$/m)
    // No page, stylesheet or theme asks a font host: a self-hosted site serves every byte it reads.
    const HOSTS = /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|fonts\.bunny\.net|fontsource/
    const pages = ["README.md", "mkdocs.yml", "package.json", ...markdownFiles("docs"), "docs/stylesheets/extra.css"]
    expect(pages.filter((path) => HOSTS.test(read(path)))).toEqual([])
  })

  test("every write-capable method is a declared action with a titled input", () => {
    const manifest = (JSON.parse(read("package.json")) as {
      capabilities: {
        methods: Readonly<Record<string, { class: string; plans?: boolean; commits?: string }>>
        actions: readonly { id: string; effect: string; preview: string; commit: string; input: unknown; output: unknown }[]
      }
    }).capabilities
    const writeMethods = Object.entries(manifest.methods).filter(([, method]) => method.class !== "read").map(([name]) => name)
    expect(writeMethods.length).toBeGreaterThan(0)
    expect(writeMethods.filter((method) => manifest.actions.filter((action) => action.commit === method).length !== 1)).toEqual([])
    for (const action of manifest.actions) {
      expect({ action: action.id, preview: manifest.methods[action.preview]?.class }).toEqual({ action: action.id, preview: "read" })
      expect({ action: action.id, plans: manifest.methods[action.preview]?.plans }).toEqual({ action: action.id, plans: true })
      expect({ action: action.id, commit: manifest.methods[action.commit]?.class !== "read" }).toEqual({ action: action.id, commit: true })
      expect({ action: action.id, untitled: untitled(action.input) }).toEqual({ action: action.id, untitled: [] })
    }
  })

  test("no brand word appears in the repository's prose, source, dist, tests or scripts, and no allowance names one", () => {
    // Built from parts so the scan never reads a banned name as a literal, and no name sits in this file as a word.
    const first = ["jel", "ly"].join("")
    const second = ["to", "qan"].join("")
    const third = ["ru", "ne"].join("")
    const names = [first, second, third]
    // The first two match anywhere; the third matches on a non-letter or camelCase boundary so the English verb `prune`
    // in bundled contract code is not a false positive while `my_<name>_helper` and `foo<Name>Value` are still caught.
    const camelThird = `${third.slice(0, 1).toUpperCase()}${third.slice(1)}`
    const primary = new RegExp(`${first}|${second}`, "i")
    const thirdBoundary = new RegExp(`(?<![A-Za-z])${third}`, "i")
    const thirdCamel = new RegExp(`(?<=[a-z])${camelThird}`)
    const hasBrand = (text: string) => primary.test(text) || thirdBoundary.test(text) || thirdCamel.test(text)
    // The scan proves itself: a planted name is caught at the start of a word, after an underscore, and inside a
    // snake_case identifier, camelCase identifier or screaming-case constant, while clean text (including `prune`) passes.
    expect(hasBrand(`a ${first} name`)).toBe(true)
    expect(hasBrand(`export const my_${first}_helper = 1`)).toBe(true)
    expect(hasBrand(`const ${second.toUpperCase()}_BRAND = 1`)).toBe(true)
    expect(hasBrand(`export const my_${third}_helper = 1`)).toBe(true)
    expect(hasBrand(`export const foo${camelThird}Value = 1`)).toBe(true)
    expect(hasBrand("const prune = () => undefined")).toBe(false)
    expect(hasBrand("a clean line")).toBe(false)
    const files = [
      "README.md",
      "AGENTS.md",
      "CONTRIBUTING.md",
      "CHANGELOG.md",
      "NOTICE",
      "package.json",
      "mkdocs.yml",
      ...markdownFiles("docs"),
      ...treeFiles("skills"),
      ...treeFiles("src"),
      ...treeFiles("dist"),
      ...treeFiles("test"),
      ...treeFiles("scripts"),
    ]
    expect(files.filter((path) => hasBrand(read(path)))).toEqual([])
    const allowance = ".plugin-kit/forbidden-allow"
    if (exists(allowance)) {
      const text = read(allowance).toLowerCase()
      expect(names.filter((name) => text.includes(name))).toEqual([])
    }
  })

  test("the package publishes nothing to npm", () => {
    const pkg = JSON.parse(read("package.json")) as { private?: boolean; publishConfig?: unknown }
    expect(pkg.private).toBe(true)
    expect(pkg.publishConfig).toBeUndefined()
    expect(exists(".npmrc")).toBe(false)
    const workflows = treeFiles(".github/workflows").map(read).join("\n")
    expect(workflows).not.toContain("npm publish")
  })

  test("every export in src is imported by another file", () => {
    // Greenfield: a name that nothing else imports is dead weight in a bundle the host loads, or a seam kept for nobody.
    // A declaration exported only for its own file is not an export at all: it loses `export` and stays local.
    //
    // The reader is a real import binding, not a word in the file: `Access: Microphone` in a format string, a local
    // `sha256File` in another module, or a `ToastKind` declared twice must not count as a reader. `src/`, `test/` and
    // `scripts/` are scanned, so a test seam is a reader while a name only prose mentions is not.
    const sources = treeFiles("src").filter((path) => /\.tsx?$/.test(path))
    const binders = [...sources, ...treeFiles("test"), ...treeFiles("scripts")].filter((path) => /\.(?:tsx?|mjs)$/.test(path))
    const imports = new Map(
      binders.map((path) => [path, importedBindings(read(path)).filter((binding) => localModule(binding.from))]),
    )
    const readers = (name: string, own: string) =>
      binders.filter((path) => path !== own && imports.get(path)?.some((binding) => binding.name === name) === true)
    const orphans: string[] = []
    for (const path of sources) {
      const text = stripComments(read(path))
      for (const match of text.matchAll(
        /^export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:const|function|class|interface|type|let)\s+([A-Za-z0-9_]+)/gm,
      )) {
        const name = match[1] ?? ""
        if (name !== "" && readers(name, path).length === 0) orphans.push(`${path}: ${name}`)
      }
      for (const match of text.matchAll(/^export\s+\{([^}]*)\}/gm)) {
        for (const part of (match[1] ?? "").split(",")) {
          const name = part.trim().split(/\s+as\s+/).pop()?.trim() ?? ""
          if (name !== "" && readers(name, path).length === 0) orphans.push(`${path}: ${name}`)
        }
      }
    }
    expect(orphans).toEqual([])
  })

  test("the export guard reads an import, not a word in the file", () => {
    // The guard's own proof: each line that a text match would have counted is not an import, and each real import is.
    const binds = (text: string) => [...importedNames(text)].sort()
    expect(binds('import { a, b as c, type D } from "./x.js"')).toEqual(["D", "a", "b"])
    expect(binds('import type { E } from "./x.js"')).toEqual(["E"])
    expect(binds('import f from "./x.js"')).toEqual(["f"])
    expect(binds('import * as g from "./x.js"')).toEqual(["g"])
    expect(binds('const { h } = await import("node:fs")')).toEqual(["h"])
    expect(binds('export { i } from "./x.js"')).toEqual(["i"])
    expect(binds("const s = `Access: ` + value // oneLine")).toEqual([])
    expect(binds("type ToastKind = 'a' // ToastKind")).toEqual([])
    expect(binds("function sha256File() {}")).toEqual([])
    // A binding keeps its module, so an import from a package is not a reader of the plugin's own export.
    expect(importedBindings('import { sha256File } from "some-package"')).toEqual([{ name: "sha256File", from: "some-package" }])
    expect(importedBindings('import { sha256File } from "./assets.js"')).toEqual([{ name: "sha256File", from: "./assets.js" }])
    expect(importedBindings('import { sha256File } from "./assets.js"').filter((binding) => localModule(binding.from))).toHaveLength(1)
    expect(importedBindings('import { readFile } from "node:fs"').filter((binding) => localModule(binding.from))).toEqual([])
    // A comment is not a reader, and a `//` inside a string is not a comment.
    expect(stripComments('const a = 1 // b\nconst c = "x // y"')).toBe('const a = 1 \nconst c = "x // y"')
  })
})
