import { createHash } from "node:crypto"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { parsePin, shouldAttach, stageAurum } from "../../scripts/stage-aurum.mjs"

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const BYTES = new Uint8Array([101, 120, 97, 109, 112, 108, 101])
const EXAMPLE_COMMIT = "0".repeat(40)

function makePin(overrides: { readonly assetTag?: string; readonly sha256?: string; readonly bytes?: number } = {}) {
  const assetTag = overrides.assetTag ?? "v0.0.0-beta.2"
  return parsePin({
    version: "0.0.24",
    tag: "v0.0.24",
    commit: EXAMPLE_COMMIT,
    source: "https://github.com/example-org/example-aurum/releases/tag/v0.0.24",
    licence: "MIT",
    assets: {
      "linux-x64-gnu": {
        name: "example-aurum-linux-x86_64",
        url: `https://github.com/we-the-rebel-alliance/speech-plugin/releases/download/${assetTag}/example-aurum-linux-x86_64`,
        sha256: overrides.sha256 ?? sha256(BYTES),
        bytes: overrides.bytes ?? BYTES.byteLength,
      },
    },
  })
}

describe("scripts/stage-aurum.mjs", () => {
  test("the committed manifest parses cleanly and attaches only on v0.0.0-beta.2", () => {
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL("../../manifest/aurum.json", import.meta.url)), "utf8"))
    const pin = parsePin(raw)
    expect(pin.releaseTag).toBe("v0.0.0-beta.2")
    expect(shouldAttach(pin, "v0.0.0-beta.2")).toBe(true)
    expect(shouldAttach(pin, "v0.0.0-beta.3")).toBe(false)
    expect(pin.assets.map((asset: { name: string }) => asset.name).sort()).toEqual([
      "aurum-linux-arm64",
      "aurum-linux-x86_64",
      "aurum-macos-arm64",
    ])
  })

  test("stages only verified binaries and aurum-notices.txt from the upstream source release", async () => {
    const dir = mkdtempSync(join(tmpdir(), "speech-stage-"))
    const outDir = join(dir, "out")
    const noticesPath = join(dir, "notices.txt")
    writeFileSync(noticesPath, "example-notices\n")
    const requested: string[] = []
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      requested.push(String(input))
      return new Response(BYTES, { status: 200 })
    }) as unknown as typeof fetch
    try {
      const staged = await stageAurum({ pin: makePin(), tag: "v0.0.0-beta.2", outDir, noticesPath, fetchImpl, retryDelayMs: 0 })
      expect(requested).toEqual(["https://github.com/example-org/example-aurum/releases/download/v0.0.24/example-aurum-linux-x86_64"])
      expect(staged).toEqual(["aurum-notices.txt", "example-aurum-linux-x86_64"])
      expect(readdirSync(outDir).sort()).toEqual(["aurum-notices.txt", "example-aurum-linux-x86_64"])
      expect(readFileSync(join(outDir, "example-aurum-linux-x86_64"))).toEqual(Buffer.from(BYTES))
      expect(readFileSync(join(outDir, "aurum-notices.txt"), "utf8")).toBe("example-notices\n")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("refuses a digest mismatch and leaves the output directory empty", async () => {
    const dir = mkdtempSync(join(tmpdir(), "speech-stage-"))
    const outDir = join(dir, "out")
    const noticesPath = join(dir, "notices.txt")
    writeFileSync(noticesPath, "example-notices\n")
    const fetchImpl = (async () => new Response(BYTES, { status: 200 })) as unknown as typeof fetch
    try {
      await expect(
        stageAurum({ pin: makePin({ sha256: "a".repeat(64) }), tag: "v0.0.0-beta.2", outDir, noticesPath, fetchImpl, attempts: 1, retryDelayMs: 0 }),
      ).rejects.toThrow(/sha256/)
      expect(readdirSync(outDir)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("refuses a size mismatch and a disallowed redirect host", async () => {
    const dir = mkdtempSync(join(tmpdir(), "speech-stage-"))
    const outDir = join(dir, "out")
    const noticesPath = join(dir, "notices.txt")
    writeFileSync(noticesPath, "example-notices\n")
    try {
      await expect(
        stageAurum({
          pin: makePin({ bytes: BYTES.byteLength + 1 }),
          tag: "v0.0.0-beta.2",
          outDir,
          noticesPath,
          fetchImpl: (async () => new Response(BYTES, { status: 200 })) as unknown as typeof fetch,
          attempts: 1,
          retryDelayMs: 0,
        }),
      ).rejects.toThrow(/bytes/)
      expect(readdirSync(outDir)).toEqual([])

      await expect(
        stageAurum({
          pin: makePin(),
          tag: "v0.0.0-beta.2",
          outDir,
          noticesPath,
          fetchImpl: (async () => new Response(null, { status: 302, headers: { location: "https://example.invalid/binary" } })) as unknown as typeof fetch,
          attempts: 1,
          retryDelayMs: 0,
        }),
      ).rejects.toThrow(/disallowed host/)
      expect(readdirSync(outDir)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("refuses a non-empty output directory and refuses a different tag", async () => {
    const dir = mkdtempSync(join(tmpdir(), "speech-stage-"))
    const outDir = join(dir, "out")
    const noticesPath = join(dir, "notices.txt")
    writeFileSync(noticesPath, "example-notices\n")
    try {
      await expect(
        stageAurum({ pin: makePin(), tag: "v0.0.0-beta.3", outDir, noticesPath, fetchImpl: fetch, attempts: 1, retryDelayMs: 0 }),
      ).rejects.toThrow(/does not match/)
      const { mkdirSync } = await import("node:fs")
      mkdirSync(outDir, { recursive: true })
      writeFileSync(join(outDir, "stray"), "x")
      await expect(
        stageAurum({ pin: makePin(), tag: "v0.0.0-beta.2", outDir, noticesPath, fetchImpl: fetch, attempts: 1, retryDelayMs: 0 }),
      ).rejects.toThrow(/not empty/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
