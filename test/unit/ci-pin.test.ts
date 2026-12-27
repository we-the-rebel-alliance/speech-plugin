// The manifest, package pins and CI install-smoke workflow agree on one OpenCode version (2.6.7).
import { describe, expect, test } from "vitest"
import { readFileSync } from "node:fs"
import { parse as parseYaml } from "yaml"

const root = new URL("../../", import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), "utf8")
const OPENCODE_VERSION = "2.6.7"

describe("the CI OpenCode smoke pin", () => {
  test("the manifest, package pins and workflow agree on 2.6.7", () => {
    const pkg = JSON.parse(read("package.json")) as {
      capabilities: { plugin: { host: { opencode: string; tested: string[] } } }
      devDependencies: Record<string, string>
    }
    const workflow = parseYaml(read(".github/workflows/ci.yml")) as {
      readonly jobs?: Record<string, { readonly uses?: string; readonly with?: Record<string, string | boolean> }>
    }
    expect(pkg.capabilities.plugin.host).toEqual({ opencode: OPENCODE_VERSION, tested: [] })
    expect(pkg.devDependencies["@opencode/plugin"]).toBe(OPENCODE_VERSION)
    expect(pkg.devDependencies["@opencode/sdk"]).toBe(OPENCODE_VERSION)
    const plugin = workflow.jobs?.["plugin"]
    expect(plugin?.uses).toBe("we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-ci.yml@master")
    expect(plugin?.with).toEqual({ runner: "boxd-public", install: true, "opencode-version": OPENCODE_VERSION })
    expect(read(".github/workflows/ci.yml")).not.toContain("2.6.4")
    expect(read(".github/workflows/ci.yml")).not.toContain("2.6.6")
    const release = parseYaml(read(".github/workflows/release.yml")) as {
      readonly on?: { readonly push?: { readonly tags?: readonly string[] } }
      readonly jobs?: Record<string, { readonly uses?: string }>
    }
    expect(release.on?.push?.tags).toEqual(["v*"])
    expect(release.jobs?.["release"]?.uses).toBe(
      "we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-release.yml@676c58ee37ae4d3661ffca68150f37bfe84adabc",
    )
  })

  test("the docs and lockfile use 2.6.7 with no stale 2.6.6 pin", () => {
    const docs = read("docs/development/ci.md")
    expect(docs).toContain(`OpenCode ${OPENCODE_VERSION}`)
    expect(docs).not.toContain("2.6.6")
    const lock = JSON.parse(read("package-lock.json")) as {
      readonly packages?: Record<string, { readonly version?: string; readonly integrity?: string; readonly resolved?: string }>
    }
    expect(read("package-lock.json")).not.toContain("2.6.6")
    for (const name of ["@opencode/plugin", "@opencode/sdk"]) {
      const entry = lock.packages?.[`node_modules/${name}`]
      expect({ name, version: entry?.version }).toEqual({ name, version: OPENCODE_VERSION })
      expect(entry?.resolved).toBe(`https://registry.npmjs.org/${name}/-/${name.split("/").at(-1)}-${OPENCODE_VERSION}.tgz`)
      expect(entry?.integrity).toMatch(/^sha512-[A-Za-z0-9+/]+=*$/)
    }
  })
})
