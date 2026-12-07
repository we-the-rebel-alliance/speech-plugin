import { describe, expect, test } from "vitest"
import { Endpointer } from "../../src/provider/endpoint.js"
import { isSilent, makeWav, readWav, tone } from "../../src/provider/wav.js"
import { speakable } from "../../src/provider/speakable.js"
import { microphonePermission, parseDoctor } from "../../src/provider/doctor.js"

describe("the endpointer", () => {
  test("ends after the thinking pause early and the shorter pause later", () => {
    const early = new Endpointer()
    expect(early.push(-20)).toBe("listening")
    for (let index = 0; index < 10; index += 1) early.push(-20)
    expect(early.state).toBe("speech")
    // 1.0 s of silence is inside the 1.2 s thinking pause.
    for (let index = 0; index < 50; index += 1) early.push(-70)
    expect(early.state).toBe("pause")
    for (let index = 0; index < 15; index += 1) early.push(-70)
    expect(early.state).toBe("end")
  })

  test("a long utterance uses the 0.7 s floor", () => {
    const late = new Endpointer()
    for (let index = 0; index < 150; index += 1) late.push(-20)
    for (let index = 0; index < 36; index += 1) late.push(-70)
    expect(late.state).toBe("end")
  })

  test("a quiet room never becomes speech, and times out", () => {
    const quiet = new Endpointer({ noSpeechTimeoutMs: 200 })
    for (let index = 0; index < 12; index += 1) quiet.push(-70)
    expect(quiet.state).toBe("no-speech")
  })

  test("a key press ends the turn at once", () => {
    const key = new Endpointer()
    for (let index = 0; index < 10; index += 1) key.push(-20)
    expect(key.finish()).toBe("end")
  })

  test("at Aurum v0.0.24's 100 ms cadence, a half-second utterance is heard and ends after 1.2 s of silence", () => {
    const shortTurn = new Endpointer()
    // 0.5 s of speech = 5 events at 100 ms.
    expect(shortTurn.push(-20, 100)).toBe("listening")
    expect(shortTurn.push(-20, 100)).toBe("speech")
    for (let index = 0; index < 3; index += 1) expect(shortTurn.push(-20, 100)).toBe("speech")
    // 1.1 s of silence = 11 events -> still in thinking pause, not ended yet.
    for (let index = 0; index < 11; index += 1) shortTurn.push(-70, 100)
    expect(shortTurn.state).toBe("pause")
    // 1.2 s of silence = 12th event -> ends promptly at 1.2 s (not 6.0 s).
    expect(shortTurn.push(-70, 100)).toBe("end")
  })

  test("at 100 ms cadence, a long utterance uses the 0.7 s silence floor and quiet room times out at 8 s", () => {
    const longTurn = new Endpointer()
    for (let index = 0; index < 30; index += 1) longTurn.push(-20, 100)
    expect(longTurn.state).toBe("speech")
    for (let index = 0; index < 6; index += 1) longTurn.push(-70, 100)
    expect(longTurn.state).toBe("pause")
    expect(longTurn.push(-70, 100)).toBe("end")

    const quiet = new Endpointer()
    for (let index = 0; index < 79; index += 1) expect(quiet.push(-70, 100)).toBe("listening")
    expect(quiet.push(-70, 100)).toBe("no-speech")
  })

  test("exact digital silence (-Infinity dBFS from rms 0) keeps finite noise floor and threshold", () => {
    const ep = new Endpointer()
    ep.push(Number.NEGATIVE_INFINITY, 100)
    expect(Number.isFinite(ep.noiseFloorDbfs)).toBe(true)
    expect(Number.isFinite(ep.thresholdDbfs)).toBe(true)
  })
})

describe("the WAV contract", () => {
  test("reads a tone as sound and silence as silent", () => {
    const loud = readWav(tone(0.5))
    expect(loud.sampleRate).toBe(16_000)
    expect(loud.channels).toBe(1)
    expect(isSilent(loud)).toBe(false)
    const quiet = readWav(makeWav(new Int16Array(16_000)))
    expect(isSilent(quiet)).toBe(true)
  })

  test("refuses a non-WAV, stereo, and a wrong rate", () => {
    expect(() => readWav(new Uint8Array([1, 2, 3, 4]))).toThrow(/WAV/)
    const stereo = Buffer.from(tone(0.2))
    stereo.writeUInt16LE(2, 22)
    expect(() => readWav(stereo)).toThrow(/mono/)
    const wrongRate = Buffer.from(tone(0.2))
    wrongRate.writeUInt32LE(44_100, 24)
    expect(() => readWav(wrongRate)).toThrow(/16 kHz/)
  })
})

describe("speakable", () => {
  test("drops code fences, link targets, headings and table pipes", () => {
    const text = speakable("# Title\n\nLook at [this](https://example.com) and `code`.\n\n```js\nconst x = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |")
    expect(text).toContain("Title")
    expect(text).toContain("this")
    expect(text).not.toContain("https://")
    expect(text).not.toContain("```")
    expect(text).not.toContain("|")
  })

  test("cuts at a word boundary", () => {
    const text = speakable("one two three four five", 12)
    expect(text.endsWith("…")).toBe(true)
    expect(text.length).toBeLessThanOrEqual(12)
  })
})

describe("the doctor parser", () => {
  test("reads checks and the microphone permission", () => {
    const checks = parseDoctor(JSON.stringify({ checks: [{ id: "microphone", ok: true, detail: "authorized" }, { id: "engine", ok: false, detail: "missing" }] }))
    expect(checks).toHaveLength(2)
    expect(microphonePermission(checks!)).toBe("authorized")
    expect(parseDoctor("not json")).toBeUndefined()
  })

  test("maps denied and undetermined", () => {
    expect(microphonePermission([{ id: "microphone", ok: false, detail: "denied by the user" }])).toBe("denied")
    expect(microphonePermission([{ id: "microphone", ok: false, detail: "not determined" }])).toBe("not_determined")
    expect(microphonePermission([])).toBe("unknown")
  })
})

describe("the 0.0.24 doctor report", () => {
  test("reads summary, hint, the microphone object and the model cache", () => {
    const checks = parseDoctor(
      JSON.stringify({
        checks: [{ id: "ffmpeg", ok: false, summary: "ffmpeg not found", hint: "install ffmpeg" }],
        microphone: { probed: true, available: true, name: "MacBook Air Microphone", devices: [], reason: "48000 Hz" },
        models: { stt: "tiny-q5_1", stt_cached: true, tts: "kitten-nano-int8", tts_cached: true },
      }),
    )
    expect(checks?.find((check) => check.id === "ffmpeg")).toMatchObject({ ok: false, detail: "ffmpeg not found", next: "install ffmpeg" })
    expect(checks?.find((check) => check.id === "microphone")).toMatchObject({ ok: true, detail: "MacBook Air Microphone" })
    expect(microphonePermission(checks!)).toBe("authorized")
    expect(checks?.find((check) => check.id === "models")?.ok).toBe(true)
  })
})
