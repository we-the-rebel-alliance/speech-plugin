import { describe, expect, test } from "vitest"
import { readFileSync } from "node:fs"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import * as z from "zod"
import type { Provider } from "../../src/provider/create.js"
import { EngineError } from "../../src/provider/errors.js"
import { createHandlers } from "../../src/handlers/index.js"
import { DEFAULTS, type Options } from "../../src/options.js"

const manifest = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { capabilities: Manifest }).capabilities
const options = { ...(DEFAULTS as unknown as Options) }

const call = (agents: readonly string[] = [], plan?: unknown): MethodCall =>
  ({
    sessionID: "ses",
    agent: "build",
    messageID: "msg",
    id: "call",
    signal: new AbortController().signal,
    progress: async () => undefined,
    account: "default",
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    ...(plan === undefined ? {} : { plan }),
    bus: { name: "speech", emit: async () => ({ ok: true }) },
    unguardedAgents: async () => ({ ok: true, agents }),
    door: "tool",
  }) as unknown as MethodCall

interface Engine {
  synthesize(text: string, options?: { markdown?: boolean }): Promise<{ path: string; spoken: string; durationMs: number; voice: string }>
  play(path: string, options?: { signal?: AbortSignal }): Promise<void>
  release(path: string): Promise<void>
}

function provider(engine: Engine | undefined, facts: Awaited<ReturnType<Provider["facts"]>> = { microphone: "authorized" }, readiness?: Provider["readiness"]): Provider {
  return {
    engine: engine as unknown as Provider["engine"],
    installRequest: async () => ({ files: [], bytes: 0, hosts: [], engine: false }),
    install: async () => ({ downloaded: [], bytes: 0 }),
    facts: async () => facts,
    readiness: readiness ?? (async () => (engine === undefined ? { ok: false, what: "The pinned speech engine is not installed", next: "Run /speech-install." } : { ok: true, what: "", next: "" })),
    dispose: async () => undefined,
  }
}

const handlers = (engine: Engine | undefined, facts?: Awaited<ReturnType<Provider["facts"]>>, readiness?: Provider["readiness"]) =>
  createHandlers({ provider: provider(engine, facts, readiness), manifest, version: "0.0.0", options, keybind: "ctrl+space", hostVersion: "2.6.7" })

/** An engine that speaks nothing: enough for a preview, which only asks that one is present. */
const engine = (): Engine => ({ synthesize: async (text) => ({ path: "/tmp/x.wav", spoken: text, durationMs: 1, voice: "Luna" }), play: async () => undefined, release: async () => undefined })

const plan = (text = "hello", voice = "Luna") => ({ method: "speak", output: { text, voice }, changes: [], trust: "untrusted" })

describe("plan_speak", () => {
  test("answers the exact text and voice the commit will use, and speaks nothing", async () => {
    const answer = await handlers(engine()).plan_speak.run({ text: "hello" }, call())
    expect(answer).toEqual({
      method: "speak",
      output: { text: "hello", voice: "Luna" },
      changes: ["Read 5 characters aloud on this machine."],
      trust: "untrusted",
    })
  })

  test("whitespace is nothing to read", async () => {
    const failure = await handlers(engine()).plan_speak.run({ text: "   " }, call()).then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("INPUT_INVALID")
  })

  test("a missing engine refuses before it previews a speak that cannot run", async () => {
    const failure = await handlers(undefined).plan_speak.run({ text: "hello" }, call()).then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("UNAVAILABLE")
    expect(String(failure)).toContain("/speech-install")
    expect(String(failure)).not.toContain("Read 5 characters aloud")
    expect(String(failure)).toContain("Next step: ")
  })

  test("a missing TTS model refuses at plan time, not at the commit", async () => {
    const missingModel: Provider["readiness"] = async () => ({
      ok: false,
      what: "The speech model kitten.onnx is not installed, so there is nothing to speak with",
      next: "Run /speech-install to download the speech models.",
    })
    const failure = await handlers(engine(), undefined, missingModel).plan_speak.run({ text: "hello" }, call()).then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("UNAVAILABLE")
    expect(String(failure)).toContain("kitten.onnx")
    expect(String(failure)).toContain("/speech-install")
    expect(String(failure)).not.toContain("Read 5 characters aloud")
  })

  test("the input schema takes one to 5,000 characters and nothing else", () => {
    const schema = z.fromJSONSchema(handlers(engine()).plan_speak.input as never)
    expect(schema.safeParse({ text: "hello" }).success).toBe(true)
    expect(schema.safeParse({ text: "" }).success).toBe(false)
    expect(schema.safeParse({ text: "x".repeat(5_001) }).success).toBe(false)
    expect(schema.safeParse({ text: "hello", account: "work" }).success).toBe(false)
    expect(schema.safeParse({ text: "hello", file: "/tmp/audio.wav" }).success).toBe(false)
    expect(schema.safeParse({ path: "/tmp/audio.wav" }).success).toBe(false)
    expect(schema.safeParse({}).success).toBe(false)
  })
})

describe("speak", () => {
  test("synthesizes, plays and releases the planned text", async () => {
    const calls: string[] = []
    const engine: Engine = {
      synthesize: async (text) => {
        calls.push(`synthesize:${text}`)
        return { path: "/tmp/speech.wav", spoken: text, durationMs: 1_500, voice: "Luna" }
      },
      play: async (path) => void calls.push(`play:${path}`),
      release: async (path) => void calls.push(`release:${path}`),
    }
    const answer = await handlers(engine).speak.run({ planId: "plan_1" }, call([], plan("hello")))
    expect(answer).toEqual({ output: { text: "hello", voice: "Luna", played: true, seconds: 1.5 }, trust: "untrusted" })
    expect(calls).toEqual(["synthesize:hello", "play:/tmp/speech.wav", "release:/tmp/speech.wav"])
  })

  test("releases the file when playback fails, and refuses the call", async () => {
    const released: string[] = []
    const engine: Engine = {
      synthesize: async () => ({ path: "/tmp/speech.wav", spoken: "hello", durationMs: 100, voice: "Luna" }),
      play: async () => {
        throw new EngineError("SIDECAR_FAILED", "The reply could not be played.")
      },
      release: async (path) => void released.push(path),
    }
    const failure = await handlers(engine).speak.run({ planId: "plan_1" }, call([], plan())).then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("UNAVAILABLE")
    expect(released).toEqual(["tmp/speech.wav"].map((path) => `/${path}`))
  })

  test("a commit without a plan, or with a plan that names no text, is PLAN_INVALID", async () => {
    const engine: Engine = {
      synthesize: async () => ({ path: "/tmp/x.wav", spoken: "x", durationMs: 1, voice: "Luna" }),
      play: async () => undefined,
      release: async () => undefined,
    }
    const absent = await handlers(engine).speak.run({ planId: "plan_1" }, call()).then(() => undefined, (error: unknown) => error)
    expect(String(absent)).toContain("PLAN_INVALID")
    const empty = await handlers(engine).speak.run({ planId: "plan_1" }, call([], plan("   "))).then(() => undefined, (error: unknown) => error)
    expect(String(empty)).toContain("PLAN_INVALID")
  })

  test("a commit whose plan names another voice is PLAN_INVALID, and speaks nothing", async () => {
    const calls: string[] = []
    const engine: Engine = {
      synthesize: async (text) => {
        calls.push(`synthesize:${text}`)
        return { path: "/tmp/x.wav", spoken: text, durationMs: 1, voice: "Luna" }
      },
      play: async (path) => void calls.push(`play:${path}`),
      release: async (path) => void calls.push(`release:${path}`),
    }
    const failure = await handlers(engine).speak.run({ planId: "plan_1" }, call([], plan("hello", "Mia"))).then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("PLAN_INVALID")
    expect(calls).toEqual([])
  })

  test("an already aborted call is refused before synthesis or playback", async () => {
    const calls: string[] = []
    const engine: Engine = {
      synthesize: async (text) => {
        calls.push(`synthesize:${text}`)
        return { path: "/tmp/speech.wav", spoken: text, durationMs: 100, voice: "Luna" }
      },
      play: async (path) => void calls.push(`play:${path}`),
      release: async (path) => void calls.push(`release:${path}`),
    }
    const controller = new AbortController()
    controller.abort()
    const abortedCall = { ...call([], plan()), signal: controller.signal } as unknown as MethodCall
    const failure = await handlers(engine).speak.run({ planId: "plan_1" }, abortedCall).then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("UNAVAILABLE")
    expect(String(failure)).toContain("stopped before it began")
    expect(calls).toEqual([])
  })

  test("an abort during synthesis releases the file and plays nothing", async () => {
    const calls: string[] = []
    let releaseSynth!: () => void
    const synthHeld = new Promise<void>((resolve) => {
      releaseSynth = resolve
    })
    const engine: Engine = {
      synthesize: async (text) => {
        calls.push(`synthesize:${text}`)
        await synthHeld
        return { path: "/tmp/speech.wav", spoken: text, durationMs: 100, voice: "Luna" }
      },
      play: async (path) => void calls.push(`play:${path}`),
      release: async (path) => void calls.push(`release:${path}`),
    }
    const controller = new AbortController()
    const speaking = handlers(engine).speak.run({ planId: "plan_1" }, { ...call([], plan()), signal: controller.signal } as unknown as MethodCall)
    controller.abort()
    releaseSynth()
    const failure = await speaking.then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("UNAVAILABLE")
    expect(calls).toEqual(["synthesize:hello", "release:/tmp/speech.wav"])
  })

  test("an abort during playback is UNAVAILABLE, releases the file and never claims it played", async () => {
    const calls: string[] = []
    const controller = new AbortController()
    const engine: Engine = {
      synthesize: async (text) => {
        calls.push(`synthesize:${text}`)
        return { path: "/tmp/speech.wav", spoken: text, durationMs: 100, voice: "Luna" }
      },
      play: async (path, options) => {
        calls.push(`play:${path}`)
        controller.abort()
        expect(options?.signal?.aborted).toBe(true)
        throw new EngineError("CANCELLED", "Playback was stopped.")
      },
      release: async (path) => void calls.push(`release:${path}`),
    }
    const failure = await handlers(engine)
      .speak.run({ planId: "plan_1" }, { ...call([], plan()), signal: controller.signal } as unknown as MethodCall)
      .then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("UNAVAILABLE")
    expect(String(failure)).toContain("Playback was stopped")
    expect(calls).toEqual(["synthesize:hello", "play:/tmp/speech.wav", "release:/tmp/speech.wav"])
  })

  test("an absent engine is UNAVAILABLE with the install step", async () => {
    const failure = await handlers(undefined).speak.run({ planId: "plan_1" }, call([], plan())).then(() => undefined, (error: unknown) => error)
    expect(String(failure)).toContain("UNAVAILABLE")
    expect(String(failure)).toContain("/speech-install")
  })

  test("the commit takes only the planId plan_speak answered", () => {
    const schema = z.fromJSONSchema(handlers(undefined).speak.input as never)
    expect(schema.safeParse({ planId: "plan_1" }).success).toBe(true)
    expect(schema.safeParse({}).success).toBe(false)
    expect(schema.safeParse({ planId: "plan_1", text: "hello" }).success).toBe(false)
    expect(schema.safeParse({ planId: "plan_1", file: "/tmp/audio.wav" }).success).toBe(false)
  })
})

describe("status and doctor through the handler table", () => {
  test("status answers the strict shape with an empty account list", async () => {
    const answer = (await handlers(undefined).status.run({}, call(["build"]))) as Record<string, unknown>
    expect(Object.keys(answer).sort()).toEqual(["accounts", "host", "name", "nextStep", "state", "unguardedAgents", "version"])
    expect(answer["accounts"]).toEqual([])
    expect(answer["unguardedAgents"]).toEqual(["build"])
    expect(answer["state"]).toBe("error")
    expect(String(answer["nextStep"])).toContain("/speech-install")
  })

  test("doctor carries the engine facts and the empty account list is not repeated there", async () => {
    const answer = (await handlers(undefined).doctor.run({}, call([]))) as Record<string, unknown>
    expect(answer["name"]).toBe("speech")
    expect(answer["state"]).toBe("not_configured")
    expect(answer["engine"]).toMatchObject({ installed: false })
    expect(answer["host"]).toMatchObject({ version: "2.6.7", range: "2.6.7", tested: false })
  })
})
