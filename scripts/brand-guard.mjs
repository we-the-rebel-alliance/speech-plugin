#!/usr/bin/env node
/**
 * The brand guard: no standalone repository's runtime code names another product (principles#169, the repository
 * standard). The names are assembled from fragments so this file carries none of them itself.
 *
 *   node scripts/brand-guard.mjs             check the tree
 *   node scripts/brand-guard.mjs --json      print the findings as JSON
 *   node scripts/brand-guard.mjs --self-test prove the guard catches a planted name, a name in a path, a prefixed
 *                                            identifier and a stale allowlist entry
 *
 * Tests, fixtures, docs, evals, scripts, CI config and history are not runtime code; the shipped `dist/` bundles are.
 * A name is read wherever it appears, in the file's path as well as its text, and inside a longer identifier such as
 * `my_<name>_helper` or `foo<Name>`, because a product's name rides a prefix as easily as a suffix. A name the
 * allowlist does not hold fails, and so does an entry the tree no longer writes, so the allowlist can only fall.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const ALLOWLIST = path.join(ROOT, "scripts", "brand-allowlist.json")
const EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".html", ".sql", ".yml", ".yaml", ".sh"])
const EXCEPT_DIRS = new Set(["test", "tests", "fixtures", "docs", "evals", "scripts", "bench", ".github", "node_modules", "build", "site", "coverage", "vendor", "references", "stub", ".git"])
const EXCEPT_FILES = new Set(["CHANGELOG.md", "package-lock.json"])
/** The words the platform's products own, assembled here so this file writes none of them. */
export const BRANDS = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]
// A product name inside a longer identifier is still the product's name (`my_<name>_helper`, `foo<Name>`, paths).
// The third name is also a suffix of the English verb `prune`, so it matches on a non-letter boundary or camelCase
// boundary rather than inside lowercase English words.
const PRIMARY_TOKEN = new RegExp(`(?:${BRANDS[0]}|${BRANDS[1]})[-\\w.+]*`, "giu")
const SHORT_BOUNDARY_TOKEN = new RegExp(`(?<![A-Za-z])${BRANDS[2]}[-\\w.+]*`, "giu")
const SHORT_CAMEL_TOKEN = new RegExp(`(?<=[a-z])${BRANDS[2][0].toUpperCase()}${BRANDS[2].slice(1)}[-\\w.+]*`, "gu")
const VERSION = /^\d+\.\d+\.\d+$/u

/** Every tracked runtime file, in sorted order, including a new file not yet committed. */
export function runtimeFiles(root = ROOT) {
  return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((file) => !file.split("/").some((part) => EXCEPT_DIRS.has(part)))
    .filter((file) => !EXCEPT_FILES.has(file))
    .filter((file) => EXTENSIONS.has(path.extname(file)))
    .sort()
}

/** The product names a text writes, lower-cased, once each. A name inside a longer identifier is read too. */
export function namesIn(text) {
  const matches = [
    ...text.matchAll(PRIMARY_TOKEN),
    ...text.matchAll(SHORT_BOUNDARY_TOKEN),
    ...text.matchAll(SHORT_CAMEL_TOKEN),
  ]
  return new Set(matches.map((match) => match[0].toLowerCase().replace(/\.+$/u, "")))
}

/** The allowlist, flattened to `file -> Set(names)`. */
export function readAllowlist(file = ALLOWLIST) {
  const document = JSON.parse(readFileSync(file, "utf8"))
  const allowed = new Map()
  for (const [task, files] of Object.entries(document.allowed ?? {})) {
    if (typeof document.removeIn?.[task] !== "string" || document.removeIn[task] === "") throw new Error(`brand allowlist: ${task} has no removeIn`)
    for (const [name, names] of Object.entries(files)) {
      if (!Array.isArray(names) || names.some((entry) => typeof entry !== "string" || !BRANDS.some((brand) => entry.toLowerCase().startsWith(brand)))) {
        throw new Error(`brand allowlist: ${name} holds an entry that is not a product name`)
      }
      const known = allowed.get(name) ?? new Set()
      for (const entry of names) known.add(entry.toLowerCase())
      allowed.set(name, known)
    }
  }
  return allowed
}

/** Every name a file writes, in its path or its text, that the allowlist does not name, and every stale entry. */
export function brandFindings(files, allowed, root = ROOT, read = (file) => readFileSync(path.join(root, file), "utf8")) {
  const findings = []
  for (const file of files) {
    const actual = new Set([...namesIn(file), ...namesIn(read(file))])
    const permitted = allowed.get(file) ?? new Set()
    for (const name of actual) {
      if (!permitted.has(name)) findings.push({ file, name, reason: "not in the allowlist" })
    }
    for (const name of permitted) {
      if (!actual.has(name)) findings.push({ file, name, reason: "the allowlist holds an entry the file no longer writes" })
    }
  }
  return findings
}

/** The allowlist's removal names that no longer hold: a version the tree has already reached. */
export function removalProblems(document, current = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).version) {
  const problems = []
  for (const [task, removeIn] of Object.entries(document.removeIn ?? {})) {
    if (typeof removeIn !== "string" || removeIn === "") {
      problems.push(`${task}: no removeIn`)
      continue
    }
    if (removeIn === "for ever" || !VERSION.test(removeIn)) continue
    const [at, now] = [removeIn.split(".").map(Number), current.split(".").map(Number)]
    if (at[0] < now[0] || (at[0] === now[0] && (at[1] < now[1] || (at[1] === now[1] && at[2] <= now[2])))) {
      problems.push(`${task}: removeIn ${removeIn} is already released (this tree is ${current})`)
    }
  }
  return problems
}

/** A temporary tree with runtime files and an allowlist beside it, for the self-test. */
function selfTest() {
  const root = mkdtempSync(path.join(tmpdir(), "brand-guard-"))
  try {
    const planted = path.join(root, "planted.ts")
    const clean = path.join(root, "clean.ts")
    writeFileSync(planted, `export const name = "${BRANDS[0]} tools"\n`)
    writeFileSync(clean, 'export const name = "a neutral plugin"\n')
    const caught = brandFindings(["planted.ts", "clean.ts"], new Map(), root)
    if (!caught.some((finding) => finding.file === "planted.ts" && finding.reason === "not in the allowlist")) {
      throw new Error("the guard did not catch a planted name")
    }
    if (caught.some((finding) => finding.file === "clean.ts")) throw new Error("the guard reported a clean file")

    // A name in a file's path alone is a name the repository carries.
    const named = path.join(root, `${BRANDS[2]}-helper.ts`)
    writeFileSync(named, 'export const value = 1\n')
    const inPath = brandFindings([`${BRANDS[2]}-helper.ts`], new Map(), root)
    if (!inPath.some((finding) => finding.file === `${BRANDS[2]}-helper.ts` && finding.reason === "not in the allowlist")) {
      throw new Error("the guard did not catch a name in a file's path")
    }

    // A name inside a longer identifier is still that product's name: snake_case and camelCase forms.
    const prefixed = path.join(root, "prefixed.ts")
    const camelThird = `${BRANDS[2][0].toUpperCase()}${BRANDS[2].slice(1)}`
    writeFileSync(prefixed, `export const my_${BRANDS[0]}_helper = 1\nexport const foo${BRANDS[1]}Value = 2\nexport const foo${camelThird}Value = 3\n`)
    const inside = brandFindings(["prefixed.ts"], new Map(), root)
    for (const name of BRANDS) {
      if (!inside.some((finding) => finding.file === "prefixed.ts" && finding.name.startsWith(name))) {
        throw new Error(`the guard did not catch a prefixed identifier holding ${name}`)
      }
    }

    // A name in a shipped dist/ bundle must be caught too: built output is what ships.
    mkdirSync(path.join(root, "dist"), { recursive: true })
    writeFileSync(path.join(root, "dist", "index.js"), `export const brand = "${BRANDS[1]}"\n`)
    const inDist = brandFindings(["dist/index.js"], new Map(), root)
    if (!inDist.some((finding) => finding.file === "dist/index.js" && finding.reason === "not in the allowlist")) {
      throw new Error("the guard did not catch a planted name in dist/index.js")
    }
    if (EXCEPT_DIRS.has("dist")) throw new Error("dist must not be excluded from runtimeFiles")

    const allowlist = path.join(root, "brand-allowlist.json")
    writeFileSync(allowlist, JSON.stringify({ removeIn: { test: "1.0.0" }, allowed: { test: { "clean.ts": [BRANDS[1]] } } }))
    const stale = brandFindings(["clean.ts"], readAllowlist(allowlist), root)
    if (!stale.some((finding) => finding.reason.includes("no longer writes"))) throw new Error("the guard did not catch a stale allowlist entry")
    console.log(
      `brand-guard: self-test ok (${BRANDS.length} names, a planted one caught, a name in a path caught, a prefixed identifier caught, a dist bundle caught, a stale entry caught, a clean file passed)`,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--self-test")) {
    try {
      selfTest()
    } catch (error) {
      console.error(`brand-guard: ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
    }
  } else {
    const document = JSON.parse(readFileSync(ALLOWLIST, "utf8"))
    const files = runtimeFiles()
    const findings = brandFindings(files, readAllowlist())
    const problems = removalProblems(document)
    if (process.argv.includes("--json")) {
      console.log(JSON.stringify({ findings, problems }, null, 2))
    } else if (findings.length === 0 && problems.length === 0) {
      console.log(`brand-guard: ok (${files.length} runtime files)`)
    } else {
      for (const problem of problems) console.error(`brand-guard: ${problem}`)
      if (findings.length > 0) console.error(`brand-guard: ${findings.length} finding(s)`)
      for (const finding of findings) console.error(`${finding.file}: ${finding.name}: ${finding.reason}`)
    }
    process.exitCode = findings.length === 0 && problems.length === 0 ? 0 : 1
  }
}
