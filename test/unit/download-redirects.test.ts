// Synthetic download redirect tests: no network, no host and no real engine or model bytes. The native installer and the
// model store must use manual redirects, at most three hops, HTTPS only, no credentials and exact pinned hosts.
import { describe, expect, test } from "vitest"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ModelStore } from "../../src/provider/assets.js"
import { parseNativeManifest } from "../../src/provider/native.js"
import { installEngine } from "../../src/provider/release.js"
import { EXECUTABLE, packageWith, sha } from "../support/native-fixture.js"

const ON_PINNED = { platform: "darwin", arch: "arm64" } as const
const CREDENTIALS = ["user", "pass"].join(":")
const dir = () => mkdtempSync(join(tmpdir(), "speech-redirect-"))

function rewritePinnedUrl(root: string, url: string): void {
  const path = join(root, "manifest", "aurum.json")
  const pin = JSON.parse(readFileSync(path, "utf8")) as { assets: Record<string, { url: string }> }
  pin.assets["darwin-arm64"]!.url = url
  writeFileSync(path, JSON.stringify(pin))
}

async function nativeAttempt(root: string, fetchImpl: typeof fetch) {
  const cacheRoot = join(root, "cache")
  return await installEngine({
    packageRoot: root,
    cacheRoot,
    ...ON_PINNED,
    signal: new AbortController().signal,
    fetchImpl,
  }).then(
    (value) => ({ value, error: undefined, cacheRoot }),
    (error: unknown) => ({ value: undefined, error, cacheRoot }),
  )
}

describe("native download redirects", () => {
  test("uses manual redirects and follows up to three redirects on the exact pinned host", async () => {
    const root = packageWith(dir())
    const locations: string[] = []
    let calls = 0
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      calls += 1
      expect(init?.redirect).toBe("manual")
      expect(init?.credentials).toBe("omit")
      locations.push(String(input))
      if (calls <= 3) return new Response(null, { status: 302, headers: { location: `/hop-${calls}` } })
      return new Response(EXECUTABLE, { status: 200 })
    }) as unknown as typeof fetch
    try {
      const { value, error } = await nativeAttempt(root, fetchImpl)
      expect(error).toBeUndefined()
      expect(value?.downloaded).toBe(true)
      expect(calls).toBe(4)
      expect(locations).toEqual([
        "https://github.com/joe-broadhead/aurum/releases/download/v0.0.24/aurum-macos-arm64",
        "https://github.com/hop-1",
        "https://github.com/hop-2",
        "https://github.com/hop-3",
      ])
      expect(sha(new Uint8Array(value === undefined ? [] : readFileSync(value.path)))).toBe(sha(EXECUTABLE))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("follows only the exact canonical GitHub release CDN hosts for a pinned GitHub asset URL, without ambient auth, and verifies the digest", async () => {
    for (const cdn of ["objects.githubusercontent.com", "release-assets.githubusercontent.com"]) {
      const root = packageWith(dir())
      const calls: { readonly url: string; readonly redirect?: string; readonly credentials?: string; readonly authorization: boolean; readonly cookie: boolean }[] = []
      const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const headers = new Headers(init?.headers)
        calls.push({
          url: String(input),
          ...(init?.redirect === undefined ? {} : { redirect: init.redirect }),
          ...(init?.credentials === undefined ? {} : { credentials: init.credentials }),
          authorization: headers.has("authorization"),
          cookie: headers.has("cookie"),
        })
        if (calls.length === 1) {
          return new Response(null, { status: 302, headers: { location: `https://${cdn}/github-production-release-asset/asset/aurum-macos-arm64` } })
        }
        return new Response(EXECUTABLE, { status: 200 })
      }) as unknown as typeof fetch
      try {
        const { value, error } = await nativeAttempt(root, fetchImpl)
        expect(error).toBeUndefined()
        expect(value?.downloaded).toBe(true)
        expect(calls).toEqual([
          {
            url: "https://github.com/joe-broadhead/aurum/releases/download/v0.0.24/aurum-macos-arm64",
            redirect: "manual",
            credentials: "omit",
            authorization: false,
            cookie: false,
          },
          {
            url: `https://${cdn}/github-production-release-asset/asset/aurum-macos-arm64`,
            redirect: "manual",
            credentials: "omit",
            authorization: false,
            cookie: false,
          },
        ])
        expect(value === undefined ? undefined : sha(new Uint8Array(readFileSync(value.path)))).toBe(sha(EXECUTABLE))
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test("refuses canonical GitHub CDN hosts unless the pinned URL is a GitHub release asset URL", async () => {
    for (const [name, url] of [
      ["non-GitHub host", "https://example.invalid/aurum-macos-arm64"],
      ["GitHub non-release path", "https://github.com/joe-broadhead/aurum/archive/v0.0.24/aurum-macos-arm64"],
    ] as const) {
      const root = packageWith(dir())
      rewritePinnedUrl(root, url)
      let calls = 0
      const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        calls += 1
        expect(init?.redirect).toBe("manual")
        expect(init?.credentials).toBe("omit")
        return new Response(null, { status: 302, headers: { location: "https://objects.githubusercontent.com/asset/aurum-macos-arm64" } })
      }) as unknown as typeof fetch
      try {
        const { value, error, cacheRoot } = await nativeAttempt(root, fetchImpl)
        expect({ name, refused: value === undefined, code: (error as { code?: string }).code, calls }).toEqual({
          name,
          refused: true,
          code: "MODEL_DOWNLOAD_FAILED",
          calls: 1,
        })
        expect(existsSync(join(cacheRoot, "native", "v0.0.24", "aurum", "darwin-arm64", "aurum"))).toBe(false)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test("still enforces the immutable SHA-256 pin after a GitHub release CDN redirect", async () => {
    const root = packageWith(dir())
    let calls = 0
    const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      calls += 1
      expect(init?.redirect).toBe("manual")
      expect(init?.credentials).toBe("omit")
      if (calls === 1) {
        return new Response(null, { status: 302, headers: { location: "https://release-assets.githubusercontent.com/github-production-release-asset/aurum" } })
      }
      return new Response(new Uint8Array([9, 9, 9, 9]), { status: 200 })
    }) as unknown as typeof fetch
    try {
      const { value, error, cacheRoot } = await nativeAttempt(root, fetchImpl)
      expect(value).toBeUndefined()
      expect((error as { code?: string }).code).toBe("INTEGRITY_MISMATCH")
      expect(calls).toBe(2)
      expect(existsSync(join(cacheRoot, "native", "v0.0.24", "aurum", "darwin-arm64", "aurum"))).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses a fourth redirect without fetching the next address", async () => {
    const root = packageWith(dir())
    let calls = 0
    const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      calls += 1
      expect(init?.redirect).toBe("manual")
      return new Response(null, { status: 302, headers: { location: "/again" } })
    }) as unknown as typeof fetch
    try {
      const { value, error, cacheRoot } = await nativeAttempt(root, fetchImpl)
      expect(value).toBeUndefined()
      expect((error as { code?: string }).code).toBe("MODEL_DOWNLOAD_FAILED")
      expect(String(error)).toContain("redirected too many times")
      expect(calls).toBe(4)
      expect(existsSync(join(cacheRoot, "native", "v0.0.24", "aurum", "darwin-arm64", "aurum"))).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("refuses foreign hosts, downgrade, credentials, non-default ports, lookalike hosts and missing locations", async () => {
    const cases: readonly { readonly name: string; readonly location?: string }[] = [
      { name: "foreign host", location: "https://evil.example/aurum" },
      { name: "protocol relative foreign host", location: "//evil.example/aurum" },
      { name: "HTTP downgrade", location: "http://github.com/aurum" },
      { name: "user and password", location: `https://${CREDENTIALS}@github.com/aurum` },
      { name: "username only", location: "https://user@github.com/aurum" },
      { name: "non-default port", location: "https://github.com:8443/aurum" },
      { name: "lookalike suffix", location: "https://github.com.evil.example/aurum" },
      { name: "trailing dot host", location: "https://github.com./aurum" },
      { name: "GitHub CDN suffix lookalike", location: "https://objects.githubusercontent.com.evil.example/aurum-macos-arm64" },
      { name: "GitHub CDN prefix lookalike", location: "https://evil-objects.githubusercontent.com/aurum-macos-arm64" },
      { name: "release-assets lookalike", location: "https://release-assets.githubusercontent.com.evil.example/aurum-macos-arm64" },
      { name: "other githubusercontent host", location: "https://raw.githubusercontent.com/aurum-macos-arm64" },
      { name: "bare githubusercontent host", location: "https://githubusercontent.com/aurum-macos-arm64" },
      { name: "GitHub CDN non-default port", location: "https://objects.githubusercontent.com:8443/aurum-macos-arm64" },
      { name: "GitHub CDN credentials", location: "https://user@objects.githubusercontent.com/aurum-macos-arm64" },
      { name: "GitHub CDN wrong origin with credentials", location: "https://objects.githubusercontent.com@evil.example/aurum-macos-arm64" },
      { name: "missing location" },
    ]
    for (const item of cases) {
      const root = packageWith(dir())
      let calls = 0
      const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        calls += 1
        expect(init?.redirect).toBe("manual")
        return new Response(null, {
          status: 302,
          headers: item.location === undefined ? {} : { location: item.location },
        })
      }) as unknown as typeof fetch
      try {
        const { value, error, cacheRoot } = await nativeAttempt(root, fetchImpl)
        expect({ name: item.name, refused: value === undefined }).toEqual({ name: item.name, refused: true })
        expect({ name: item.name, code: (error as { code?: string }).code }).toEqual({ name: item.name, code: "MODEL_DOWNLOAD_FAILED" })
        expect({ name: item.name, calls }).toEqual({ name: item.name, calls: 1 })
        expect({ name: item.name, engine: existsSync(join(cacheRoot, "native", "v0.0.24", "aurum", "darwin-arm64", "aurum")) }).toEqual({
          name: item.name,
          engine: false,
        })
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test("rejects a pinned manifest URL with credentials or a non-default port, while accepting the reviewed pin", () => {
    const base = {
      version: "0.0.24",
      tag: "v0.0.24",
      commit: "1a3c28c00becd5bcf05a02cb920c8400f5cf8696",
      source: "https://github.com/joe-broadhead/aurum/releases/tag/v0.0.24",
      licence: "MIT",
      assets: {
        "darwin-arm64": {
          name: "aurum-macos-arm64",
          url: "https://github.com/joe-broadhead/aurum/releases/download/v0.0.24/aurum-macos-arm64",
          sha256: "a".repeat(64),
          bytes: 4,
        },
      },
    }
    expect(parseNativeManifest(base).assets["darwin-arm64"]?.url).toContain("https://github.com/")
    for (const bad of [
      `https://${CREDENTIALS}@github.com/joe-broadhead/aurum/releases/download/v0.0.24/aurum-macos-arm64`,
      "https://github.com:8443/joe-broadhead/aurum/releases/download/v0.0.24/aurum-macos-arm64",
    ]) {
      const changed = structuredClone(base)
      changed.assets["darwin-arm64"]!.url = bad
      expect(() => parseNativeManifest(changed)).toThrow("NATIVE_MANIFEST_INVALID")
    }
  })
})

describe("model download redirects share the exact URL rules", () => {
  const MODEL_BODY = new Uint8Array([1, 2, 3, 4])
  const modelDigest = createHash("sha256").update(MODEL_BODY).digest("hex")
  async function modelAttempt(root: string, url: string, fetchImpl: typeof fetch) {
    writeFileSync(
      join(root, "models.json"),
      JSON.stringify({
        version: "0",
        models: [
          {
            role: "stt",
            name: "tiny",
            file: "tiny.bin",
            url,
            sha256: modelDigest,
            bytes: MODEL_BODY.length,
            licence: "MIT",
            revision: "r",
          },
        ],
      }),
    )
    const store = new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json"), fetchImpl })
    const [asset] = await store.missing()
    if (asset === undefined) throw new Error("the test model is missing")
    return await store.download(asset, new AbortController().signal).then(
      (value) => ({ value, error: undefined, asset, store }),
      (error: unknown) => ({ value: undefined, error, asset, store }),
    )
  }
  const modelFile = (root: string) => join(root, "engine", "models", "tiny.bin")

  test("follows only the exact canonical GitHub release CDN hosts for a pinned GitHub model asset URL, without ambient auth, and verifies the digest", async () => {
    for (const cdn of ["objects.githubusercontent.com", "release-assets.githubusercontent.com"]) {
      const root = dir()
      const calls: { readonly url: string; readonly redirect?: string; readonly credentials?: string; readonly authorization: boolean; readonly cookie: boolean }[] = []
      const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const headers = new Headers(init?.headers)
        calls.push({
          url: String(input),
          ...(init?.redirect === undefined ? {} : { redirect: init.redirect }),
          ...(init?.credentials === undefined ? {} : { credentials: init.credentials }),
          authorization: headers.has("authorization"),
          cookie: headers.has("cookie"),
        })
        if (calls.length === 1) {
          return new Response(null, { status: 302, headers: { location: `https://${cdn}/github-production-release-asset/tiny.bin` } })
        }
        return new Response(MODEL_BODY, { status: 200 })
      }) as unknown as typeof fetch
      try {
        const { value, error, asset, store } = await modelAttempt(root, "https://github.com/owner/repo/releases/download/v1/tiny.bin", fetchImpl)
        expect(error).toBeUndefined()
        expect(value?.state).toBe("cached")
        expect(calls).toEqual([
          {
            url: "https://github.com/owner/repo/releases/download/v1/tiny.bin",
            redirect: "manual",
            credentials: "omit",
            authorization: false,
            cookie: false,
          },
          {
            url: `https://${cdn}/github-production-release-asset/tiny.bin`,
            redirect: "manual",
            credentials: "omit",
            authorization: false,
            cookie: false,
          },
        ])
        expect(await store.verify(asset)).toBe(true)
        expect(readFileSync(modelFile(root))).toEqual(Buffer.from(MODEL_BODY))
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test("refuses canonical GitHub CDN hosts for models pinned outside a GitHub release asset URL", async () => {
    for (const [name, url] of [
      ["non-GitHub host", "https://example.invalid/tiny.bin"],
      ["GitHub non-release path", "https://github.com/owner/repo/archive/v1/tiny.bin"],
    ] as const) {
      const root = dir()
      let calls = 0
      const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        calls += 1
        expect(init?.redirect).toBe("manual")
        expect(init?.credentials).toBe("omit")
        return new Response(null, { status: 302, headers: { location: "https://objects.githubusercontent.com/tiny.bin" } })
      }) as unknown as typeof fetch
      try {
        const { value, error } = await modelAttempt(root, url, fetchImpl)
        expect({ name, refused: value === undefined, code: (error as { code?: string }).code, calls }).toEqual({
          name,
          refused: true,
          code: "MODEL_DOWNLOAD_FAILED",
          calls: 1,
        })
        expect(existsSync(modelFile(root))).toBe(false)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test("refuses model GitHub CDN lookalikes, wrong origins, downgrade and credentials, bounds hops and checks digest", async () => {
    const refusedLocations = [
      "https://objects.githubusercontent.com.evil.example/x",
      "https://evil-objects.githubusercontent.com/x",
      "https://release-assets.githubusercontent.com.evil.example/x",
      "https://raw.githubusercontent.com/x",
      "https://githubusercontent.com/x",
      "https://objects.githubusercontent.com:8443/x",
      "https://user@objects.githubusercontent.com/x",
      "https://objects.githubusercontent.com@evil.example/x",
      "http://objects.githubusercontent.com/x",
      "https://evil.example/x",
    ]
    for (const location of refusedLocations) {
      const root = dir()
      let calls = 0
      const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        calls += 1
        expect(init?.redirect).toBe("manual")
        expect(init?.credentials).toBe("omit")
        return new Response(null, { status: 302, headers: { location } })
      }) as unknown as typeof fetch
      try {
        const { value, error } = await modelAttempt(root, "https://github.com/owner/repo/releases/download/v1/tiny.bin", fetchImpl)
        expect({ location, refused: value === undefined, code: (error as { code?: string }).code, calls }).toEqual({
          location,
          refused: true,
          code: "MODEL_DOWNLOAD_FAILED",
          calls: 1,
        })
        expect(existsSync(modelFile(root))).toBe(false)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
    const limited = dir()
    let redirectCalls = 0
    try {
      const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        redirectCalls += 1
        expect(init?.redirect).toBe("manual")
        expect(init?.credentials).toBe("omit")
        return new Response(null, { status: 302, headers: { location: "/again" } })
      }) as unknown as typeof fetch
      const { value, error } = await modelAttempt(limited, "https://github.com/owner/repo/releases/download/v1/tiny.bin", fetchImpl)
      expect(value).toBeUndefined()
      expect((error as { code?: string }).code).toBe("MODEL_DOWNLOAD_FAILED")
      expect(String(error)).toContain("redirected too many times")
      expect(redirectCalls).toBe(4)
    } finally {
      rmSync(limited, { recursive: true, force: true })
    }
    const mismatch = dir()
    let calls = 0
    try {
      const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        calls += 1
        expect(init?.redirect).toBe("manual")
        expect(init?.credentials).toBe("omit")
        if (calls === 1) {
          return new Response(null, { status: 302, headers: { location: "https://release-assets.githubusercontent.com/tiny.bin" } })
        }
        return new Response(new Uint8Array([9, 9, 9, 9]), { status: 200 })
      }) as unknown as typeof fetch
      const { value, error } = await modelAttempt(mismatch, "https://github.com/owner/repo/releases/download/v1/tiny.bin", fetchImpl)
      expect(value).toBeUndefined()
      expect((error as { code?: string }).code).toBe("INTEGRITY_MISMATCH")
      expect(calls).toBe(2)
      expect(existsSync(modelFile(mismatch))).toBe(false)
    } finally {
      rmSync(mismatch, { recursive: true, force: true })
    }
  })

  test("refuses credentials, non-default ports and downgrade, and accepts the Hugging Face CDN", async () => {
    const body = new Uint8Array([1, 2, 3, 4])
    const digest = createHash("sha256").update(body).digest("hex")
    const makeStore = (root: string, url: string, fetchImpl: typeof fetch) => {
      writeFileSync(
        join(root, "models.json"),
        JSON.stringify({
          version: "0",
          models: [
            {
              role: "stt",
              name: "tiny",
              file: "tiny.bin",
              url,
              sha256: digest,
              bytes: body.length,
              licence: "MIT",
              revision: "r",
            },
          ],
        }),
      )
      return new ModelStore({ cacheRoot: root, manifestPath: join(root, "models.json"), fetchImpl })
    }
    for (const location of [
      `https://${CREDENTIALS}@huggingface.co/x`,
      "https://huggingface.co:8443/x",
      "http://huggingface.co/x",
      "https://huggingface.co.evil.example/x",
    ]) {
      const root = dir()
      try {
        const store = makeStore(
          root,
          "https://huggingface.co/x/resolve/y",
          (async () => new Response(null, { status: 302, headers: { location } })) as unknown as typeof fetch,
        )
        const [asset] = await store.missing()
        const error = await store.download(asset!, new AbortController().signal).then(() => undefined, (cause: unknown) => cause as { code?: string })
        expect({ location, code: error?.code }).toEqual({ location, code: "MODEL_DOWNLOAD_FAILED" })
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
    const root = dir()
    try {
      let calls = 0
      const store = makeStore(
        root,
        "https://huggingface.co/x/resolve/y",
        (async () => {
          calls += 1
          if (calls === 1) return new Response(null, { status: 302, headers: { location: "https://us.aws.cdn.hf.co/x/body" } })
          return new Response(body, { status: 200 })
        }) as unknown as typeof fetch,
      )
      const [asset] = await store.missing()
      expect((await store.download(asset!, new AbortController().signal)).state).toBe("cached")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
