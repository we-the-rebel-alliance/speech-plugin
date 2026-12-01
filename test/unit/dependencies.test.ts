// The lockfile resolves cross-spawn past GHSA-ghv9-86vm-4v8m: 7.1.0 or later, from every parent. `@opencode/util`
// pins 7.0.6 exactly and no release of it carries 7.1, so package.json overrides it; this keeps the override and the
// lockfile honest until the parent moves.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

const root = new URL("../../", import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), "utf8")

/** The parts of the lockfile this test reads. */
interface Lockfile {
  readonly packages?: Readonly<Record<string, { readonly version?: string }>>
}

/** The first release outside GHSA-ghv9-86vm-4v8m, which covers every release from 7.0.0 up to it. */
const FIRST_FIXED = [7, 1, 0] as const

/** Whether a version is at least the one the parts give, comparing major, then minor, then patch. */
function atLeast(version: string, parts: readonly number[]): boolean {
  const found = version.split(".").map(Number)
  for (let index = 0; index < parts.length; index += 1) {
    const value = found[index] ?? 0
    const wanted = parts[index] ?? 0
    if (value !== wanted) return value > wanted
  }
  return true
}

describe("the lockfile resolves cross-spawn past GHSA-ghv9-86vm-4v8m", () => {
  test("package.json overrides cross-spawn to 7.1.2 or later", () => {
    const manifest = JSON.parse(read("package.json")) as { overrides?: Record<string, string> }
    const range = manifest.overrides?.["cross-spawn"] ?? ""
    const floor = /\d+(?:\.\d+){0,2}/.exec(range)?.[0] ?? ""
    expect(floor).not.toBe("")
    expect(atLeast(floor, [7, 1, 2])).toBe(true)
  })

  test("every cross-spawn the lockfile resolves is 7.1.0 or later", () => {
    const lock = JSON.parse(read("package-lock.json")) as Lockfile
    const entries = Object.entries(lock.packages ?? {}).filter(
      ([path]) => path === "node_modules/cross-spawn" || path.endsWith("/node_modules/cross-spawn"),
    )
    expect(entries.length).toBeGreaterThan(0)
    const stale = entries
      .filter(([, entry]) => !atLeast(entry.version ?? "", FIRST_FIXED))
      .map(([path, entry]) => `${path}@${entry.version}`)
    expect(stale).toEqual([])
  })
})
