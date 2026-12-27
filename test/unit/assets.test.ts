import { describe, expect, test } from "vitest"
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { createHash } from "node:crypto"
import { ModelStore, defaultCacheRoot, parseManifest } from "../../src/provider/assets.js"
import { parseAurumSttModel } from "../../src/provider/models.js"

const manifest = {
  version: "0.0.24",
  models: [
    {
      role: "stt",
      name: "tiny-q5_1",
      file: "tiny.bin",
      url: "https://example.invalid/tiny.bin",
      sha256: "a".repeat(64),
      bytes: 4,
      licence: "MIT",
      revision: "r1",
    },
  ],
}

const dir = () => mkdtempSync(join(tmpdir(), "speech-assets-"))

describe("the model manifest", () => {
  test("accepts the pinned shape and refuses a malformed entry", () => {
    expect(parseManifest(manifest).models[0]!.name).toBe("tiny-q5_1")
    expect(() => parseManifest({ version: "x", models: [{ ...manifest.models[0], url: "http://example.invalid/x" }] })).toThrow(/manifest/)
    expect(() => parseManifest({ version: "x", models: [{ ...manifest.models[0], sha256: "short" }] })).toThrow(/manifest/)
  })

  test("inspects a cache by the pinned size, and never hashes or downloads", async () => {
    const root = dir()
    try {
      const path = join(root, "engine", "models", "tiny.bin")
      mkdirSync(join(root, "engine", "models"), { recursive: true })
      writeFileSync(path, "abcd")
      const store = new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json") })
      writeFileSync(join(root, "models.json"), JSON.stringify(manifest))
      const found = await store.inspect()
      expect(found[0]!.state).toBe("cached")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("downloads once, verifies the hash and places the file content-addressed", async () => {
    const root = dir()
    try {
      const body = new Uint8Array([1, 2, 3, 4])
      const sha = createHash("sha256").update(body).digest("hex")
      const store = new ModelStore({
        cacheRoot: root,
        manifestPath: join(root, "models.json"),
        fetchImpl: (async () => new Response(body, { status: 200 })) as unknown as typeof fetch,
      })
      writeFileSync(join(root, "models.json"), JSON.stringify({ version: "0", models: [{ ...manifest.models[0], sha256: sha }] }))
      const [asset] = await store.missing()
      const saved = await store.download(asset!, new AbortController().signal)
      expect(saved.state).toBe("cached")
      expect(await store.verify(asset!)).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a hash mismatch is INTEGRITY_MISMATCH and leaves no file", async () => {
    const root = dir()
    try {
      const store = new ModelStore({
        cacheRoot: root,
        manifestPath: join(root, "models.json"),
        fetchImpl: (async () => new Response(new Uint8Array([9, 9, 9, 9]), { status: 200 })) as unknown as typeof fetch,
      })
      writeFileSync(join(root, "models.json"), JSON.stringify(manifest))
      const [asset] = await store.missing()
      const error = await store.download(asset!, new AbortController().signal).then(() => undefined, (cause: unknown) => cause as { code?: string })
      expect(error?.code).toBe("INTEGRITY_MISMATCH")
      expect(await store.missing()).toHaveLength(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a pre-seeded folder never downloads", async () => {
    const root = dir()
    try {
      const seeded = join(root, "seeded")
      writeFileSync(join(root, "models.json"), JSON.stringify(manifest))
      const store = new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json"), assetsDir: seeded })
      const [asset] = await store.missing()
      const error = await store.download(asset!, new AbortController().signal).then(() => undefined, (cause: unknown) => cause as { code?: string })
      expect(error?.code).toBe("MODEL_MISSING")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("the default cache root follows the platform", () => {
    const home = ["", "home", "u"].join("/")
    expect(defaultCacheRoot(home, "darwin", {})).toBe(`${home}/Library/Caches/speech-plugin`)
    expect(defaultCacheRoot(home, "linux", { XDG_CACHE_HOME: "/x" })).toBe("/x/speech-plugin")
  })
})

describe("models are verified before use and downloaded safely", () => {
  test("verifyRoles refuses a file of the right size and the wrong hash", async () => {
    const root = dir()
    try {
      writeFileSync(join(root, "models.json"), JSON.stringify(manifest))
      const path = join(root, "engine", "models", "tiny.bin")
      mkdirSync(join(root, "engine", "models"), { recursive: true })
      writeFileSync(path, "abcd")
      const store = new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json") })
      const error = await store.verifyRoles(["stt"]).then(() => undefined, (cause: unknown) => cause as { code?: string })
      expect(error?.code).toBe("INTEGRITY_MISMATCH")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a redirect away from the pinned host is refused", async () => {
    const root = dir()
    try {
      writeFileSync(join(root, "models.json"), JSON.stringify(manifest))
      const store = new ModelStore({
        cacheRoot: root,
        manifestPath: join(root, "models.json"),
        fetchImpl: (async () => new Response(null, { status: 302, headers: { location: "https://evil.example/x" } })) as unknown as typeof fetch,
      })
      const [asset] = await store.missing()
      const error = await store.download(asset!, new AbortController().signal).then(() => undefined, (cause: unknown) => cause as { code?: string })
      expect(error?.code).toBe("MODEL_DOWNLOAD_FAILED")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a redirect on the pinned host is followed", async () => {
    const root = dir()
    try {
      const body = new Uint8Array([1, 2, 3, 4])
      const sha = createHash("sha256").update(body).digest("hex")
      writeFileSync(join(root, "models.json"), JSON.stringify({ version: "0", models: [{ ...manifest.models[0], sha256: sha }] }))
      let calls = 0
      const store = new ModelStore({
        cacheRoot: root,
        manifestPath: join(root, "models.json"),
        fetchImpl: (async () => {
          calls += 1
          if (calls === 1) return new Response(null, { status: 302, headers: { location: "https://example.invalid/tiny.bin" } })
          return new Response(body, { status: 200 })
        }) as unknown as typeof fetch,
      })
      const [asset] = await store.missing()
      const saved = await store.download(asset!, new AbortController().signal)
      expect(saved.state).toBe("cached")
      expect(calls).toBe(2)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("the install lock serialises two installers", async () => {
    const root = dir()
    try {
      writeFileSync(join(root, "models.json"), JSON.stringify({ version: "0", models: [] }))
      const store = new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json") })
      const order: string[] = []
      const first = store.withInstallLock(new AbortController().signal, async () => {
        order.push("first-in")
        await new Promise((resolve) => setTimeout(resolve, 120))
        order.push("first-out")
      })
      await new Promise((resolve) => setTimeout(resolve, 10))
      const second = store.withInstallLock(new AbortController().signal, async () => {
        order.push("second-in")
      })
      await Promise.all([first, second])
      expect(order).toEqual(["first-in", "first-out", "second-in"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("verifyRoles refuses a missing model with MODEL_MISSING and /speech-install next step", async () => {
    const root = dir()
    try {
      writeFileSync(join(root, "models.json"), JSON.stringify(manifest))
      const store = new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json") })
      const error = await store.verifyRoles(["stt"]).then(() => undefined, (cause: unknown) => cause as { code?: string; next?: string })
      expect(error?.code).toBe("MODEL_MISSING")
      expect(error?.next).toMatch(/\/speech-install/i)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("assetsDir files are copied into the engine cache when verified, with no download", async () => {
    const root = dir()
    try {
      const body = new Uint8Array([1, 2, 3, 4])
      const sha = createHash("sha256").update(body).digest("hex")
      const seeded = join(root, "seeded")
      mkdirSync(seeded, { recursive: true })
      const seededFile = join(seeded, "tiny.bin")
      writeFileSync(seededFile, body)
      const ttsBody = new Uint8Array([5, 6])
      const ttsSha = createHash("sha256").update(ttsBody).digest("hex")
      writeFileSync(join(seeded, "model.onnx"), ttsBody)
      writeFileSync(
        join(root, "models.json"),
        JSON.stringify({
          version: "0.0.24",
          models: [
            { ...manifest.models[0], sha256: sha },
            {
              role: "tts-model",
              name: "kitten",
              group: "kitten-nano-int8",
              file: "model.onnx",
              url: "https://example.invalid/model.onnx",
              sha256: ttsSha,
              bytes: 2,
              licence: "Apache-2.0",
              revision: "r1",
            },
          ],
        }),
      )
      const store = new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json"), assetsDir: seeded })
      await store.verifyRoles(["stt", "tts-model"])
      const sttTarget = join(root, "engine", "models", "tiny.bin")
      const ttsTarget = join(root, "engine", "tts", "kitten-nano-int8", "model.onnx")
      expect(lstatSync(sttTarget).isFile()).toBe(true)
      expect(readFileSync(sttTarget)).toEqual(Buffer.from(body))
      expect(readFileSync(ttsTarget)).toEqual(Buffer.from(ttsBody))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a non-default sttModel resolves from the engine registry, reports its size as missing, and refuses unknown models", async () => {
    const root = dir()
    try {
      const baseBody = new Uint8Array([9, 8, 7, 6, 5])
      const baseSha = createHash("sha256").update(baseBody).digest("hex")
      const registry = JSON.stringify({
        models: [
          {
            id: "base",
            bytes: 5,
            sha256: baseSha,
            url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/rev/ggml-base.bin",
            licence: "MIT",
            revision: "rev",
            files: [{ filename: "ggml-base.bin", size_bytes: 5, sha256: baseSha }],
          },
        ],
      })
      expect(parseAurumSttModel(registry, "missing")).toEqual({ ok: false, reason: "unknown" })
      writeFileSync(join(root, "models.json"), JSON.stringify(manifest))
      const store = new ModelStore({
        cacheRoot: root,
        manifestPath: join(root, "models.json"),
        sttModel: "base",
        defaultSttModel: "tiny-q5_1",
        resolveModel: async (id) => parseAurumSttModel(registry, id),
        fetchImpl: (async () => new Response(baseBody, { status: 200 })) as unknown as typeof fetch,
      })
      const missing = await store.missing()
      expect(missing.map((m) => [m.file, m.bytes])).toEqual([["ggml-base.bin", 5]])
      const before = await store.verifyRoles(["stt"]).then(() => undefined, (cause: unknown) => cause as { code?: string; next?: string })
      expect(before?.code).toBe("MODEL_MISSING")
      expect(before?.next).toMatch(/\/speech-install/i)
      await store.download(missing[0]!, new AbortController().signal)
      await expect(store.verifyRoles(["stt"])).resolves.toBeUndefined()
      expect(readFileSync(join(root, "engine", "models", "ggml-base.bin"))).toEqual(Buffer.from(baseBody))

      const unknown = new ModelStore({
        cacheRoot: root,
        manifestPath: join(root, "models.json"),
        sttModel: "no-such-model",
        defaultSttModel: "tiny-q5_1",
        resolveModel: async (id) => parseAurumSttModel(registry, id),
      })
      await expect(unknown.missing()).rejects.toMatchObject({ code: "MODEL_MISSING" })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
