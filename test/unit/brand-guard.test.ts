/**
 * The brand guard as the CI `brand` job runs it: its self-test proves a planted name, a name in a file's path, a name
 * inside a prefixed identifier and a stale allowlist entry all fail, and the tree itself writes no product name the
 * allowlist does not hold (principles#169).
 */
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, describe, expect, test } from "vitest"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const dir = mkdtempSync(join(tmpdir(), "speech-brand-guard-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function guard(...args: string[]): string {
  return execFileSync(process.execPath, [join(ROOT, "scripts", "brand-guard.mjs"), ...args], { cwd: ROOT, encoding: "utf8" })
}

// Built from parts so this file carries no product name as a literal of its own.
const NAMES = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]

/** The guard's findings on one temporary tree, read from its JSON report. */
function findings(files: Record<string, string>): { file: string; name: string; reason: string }[] {
  const tree = mkdtempSync(join(dir, "tree-"))
  for (const [name, body] of Object.entries(files)) writeFileSync(join(tree, name), body)
  writeFileSync(join(tree, "brand-allowlist.json"), JSON.stringify({ removeIn: {}, allowed: {} }))
  const module = join(ROOT, "scripts", "brand-guard.mjs")
  const script = `import { brandFindings, readAllowlist } from ${JSON.stringify(module)}
const root = ${JSON.stringify(tree)}
const files = ${JSON.stringify(Object.keys(files))}
console.log(JSON.stringify(brandFindings(files, readAllowlist(${JSON.stringify(join(tree, "brand-allowlist.json"))}), root)))`
  const output = execFileSync(process.execPath, ["--input-type=module", "--eval", script], { cwd: ROOT, encoding: "utf8" })
  return JSON.parse(output) as { file: string; name: string; reason: string }[]
}

describe("the brand guard", () => {
  test("catches a planted name, a name in a path, a prefixed identifier and a stale allowlist entry, and passes a clean file", () => {
    expect(guard("--self-test")).toContain("self-test ok")
  })

  test("passes on the tree", () => {
    expect(guard()).toContain("brand-guard: ok")
  })

  test("a name in a file's path is a finding, even when the file writes no name", () => {
    const found = findings({ [`${NAMES[2]}-helper.ts`]: "export const value = 1\n" })
    expect(found.some((finding) => finding.file === `${NAMES[2]}-helper.ts` && finding.reason === "not in the allowlist")).toBe(true)
  })

  test("a name inside a prefixed identifier is a finding, in snake_case and in camelCase", () => {
    const found = findings({ "prefixed.ts": `export const my_${NAMES[0]}_helper = 1\nexport const foo${NAMES[1]}Value = 2\n` })
    for (const name of [NAMES[0], NAMES[1]]) {
      expect(found.some((finding) => finding.file === "prefixed.ts" && finding.name.startsWith(name))).toBe(true)
    }
  })

  test("a clean file with no name is no finding", () => {
    expect(findings({ "clean.ts": 'export const name = "a neutral plugin"\n' })).toEqual([])
  })

  test("shipped dist/ bundles are scanned by the guard and catch planted names", () => {
    const module = join(ROOT, "scripts", "brand-guard.mjs")
    const listed = JSON.parse(
      execFileSync(process.execPath, ["--input-type=module", "--eval", `import { runtimeFiles } from ${JSON.stringify(module)}; console.log(JSON.stringify(runtimeFiles()))`], {
        cwd: ROOT,
        encoding: "utf8",
      }),
    ) as string[]
    expect(listed).toContain("dist/index.js")
    expect(listed).toContain("dist/tui.js")
    const tree = mkdtempSync(join(dir, "dist-tree-"))
    const distDir = join(tree, "dist")
    execFileSync("mkdir", ["-p", distDir])
    writeFileSync(join(distDir, "index.js"), `export const ${NAMES[1].toUpperCase()}_BRAND = "${NAMES[1]}"\n`)
    const script = `import { brandFindings } from ${JSON.stringify(module)}
console.log(JSON.stringify(brandFindings(["dist/index.js"], new Map(), ${JSON.stringify(tree)})))`
    const found = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "--eval", script], { cwd: ROOT, encoding: "utf8" })) as {
      file: string
      name: string
      reason: string
    }[]
    expect(found.some((finding) => finding.file === "dist/index.js" && finding.name.startsWith(NAMES[1]))).toBe(true)
  })
})
