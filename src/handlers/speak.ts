import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { COMMIT_INPUT, refusal, RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"
import type { Options } from "../options.js"
import type { Provider } from "../provider/create.js"
import { EngineError, engineFailure } from "../provider/errors.js"

interface SpeakInput {
  readonly provider: Pick<Provider, "engine" | "readiness">
  readonly options: Pick<Options, "voice">
}

/** The text a person confirms: the action's input, and the preview's only input. */
const TEXT = {
  type: "string",
  title: "Text",
  minLength: 1,
  maxLength: 5_000,
  description: "The text to read aloud.",
} as const

const PREVIEW_INPUT = {
  type: "object",
  properties: { text: TEXT },
  required: ["text"],
  additionalProperties: false,
} as const

/**
 * What the one `speech.speak` action answers, and what its preview and its commit both put in `output`: the text a
 * person confirmed and the voice it is read in, and, once committed, the receipt that it played and for how long.
 * `capabilities.actions[0].output` states the same shape, and a test holds the two equal.
 */
const SPEECH_OUTPUT = {
  type: "object",
  properties: {
    text: { type: "string", minLength: 1, maxLength: 5_000 },
    voice: { type: "string", minLength: 1 },
    played: { type: "boolean" },
    seconds: { type: "number" },
  },
  required: ["text", "voice"],
  additionalProperties: false,
} as const

/** What `plan_speak` answers before the register mints its planId, and what the commit reads from `call.plan`. */
const PREVIEW_OUTPUT = {
  type: "object",
  properties: {
    method: { type: "string", enum: ["speak"] },
    output: SPEECH_OUTPUT,
    changes: { type: "array", maxItems: 1, items: { type: "string", minLength: 1, maxLength: 500 } },
    trust: { type: "string", enum: ["untrusted"] },
  },
  required: ["method", "output", "changes", "trust"],
  additionalProperties: false,
} as const

/** The commit's answer: the action's output and the contract's `trust`, which every answer an app reads carries. */
const SPEAK_OUTPUT = {
  type: "object",
  properties: {
    output: SPEECH_OUTPUT,
    trust: { type: "string", enum: ["untrusted"] },
  },
  required: ["output", "trust"],
  additionalProperties: false,
} as const

/** The text and voice a plan carries: the only values the commit reads, and every one a person saw. */
function plannedSpeech(plan: unknown): { readonly text: string; readonly voice: string } {
  const output = typeof plan === "object" && plan !== null ? (plan as Record<string, unknown>)["output"] : undefined
  const record = typeof output === "object" && output !== null ? (output as Record<string, unknown>) : undefined
  const text = record?.["text"]
  const voice = record?.["voice"]
  if (typeof text !== "string" || text.trim() === "" || text.length > 5_000) {
    throw new RegisterError(
      refusal("PLAN_INVALID", "The speech plan carries no text to read aloud", "Plan the speech again, then commit the planId it answers.", {
        nothingWritten: true,
      }),
    )
  }
  if (typeof voice !== "string" || voice === "") {
    throw new RegisterError(
      refusal("PLAN_INVALID", "The speech plan names no voice", "Plan the speech again, then commit the planId it answers.", {
        nothingWritten: true,
      }),
    )
  }
  return { text, voice }
}

/** The refusal a `plan_speak` or `speak` answers when this machine cannot speak: what is absent, and the one step. */
const noEngine = (what: string, next: string) => new RegisterError(refusal("UNAVAILABLE", what, next))

/** A commit refusal for a known failure before any playback: the contract keeps it a failed plan, not an uncertain one. */
const noPlayback = (what: string, next: string) =>
  new RegisterError(refusal("UNAVAILABLE", what, next, { nothingWritten: true }))

/**
 * `plan_speak`: the preview of the one `speech.speak` action (effect `local`). It writes nothing and speaks nothing: it
 * answers the exact text and voice the commit will use, so a person confirms what will be said. It checks the engine
 * and the TTS models first, so a preview never promises a speak that cannot run and the refusal arrives before a person
 * confirms anything.
 */
export function planSpeakHandler(input: SpeakInput): MethodHandler {
  return {
    description:
      "Preview speech.speak: input { text }, 1 to 5000 characters, text only with no file or output path. Writes and speaks nothing; answers exact text, voice and planId, or UNAVAILABLE when the local engine or TTS model is missing. Then call speak. Not for ElevenLabs, Plaud or Utilities speech.",
    input: PREVIEW_INPUT,
    output: PREVIEW_OUTPUT,
    async run(raw) {
      const text = typeof raw["text"] === "string" ? raw["text"] : ""
      if (text.trim() === "") {
        throw new RegisterError(refusal("INPUT_INVALID", "There is nothing to read aloud", "Pass the text to speak, in the text field."))
      }
      const readiness = await input.provider.readiness()
      if (!readiness.ok) throw noEngine(readiness.what, readiness.next)
      return {
        method: "speak",
        output: { text, voice: input.options.voice },
        changes: [`Read ${text.length} characters aloud on this machine.`],
        trust: "untrusted",
      }
    },
  }
}

/**
 * `speak`: the commit of the one `speech.speak` action. It reads the planned text aloud with the local voice, and takes
 * only the planId `plan_speak` answered. It sends nothing to a provider and keeps nothing.
 */
export function speakHandler(input: SpeakInput): MethodHandler {
  return {
    description:
      "Commit a speech.speak plan: input { planId } from plan_speak. Reads the planned text aloud on this machine with the local voice, sends nothing to a model and keeps nothing. Use after preview only. Not for ElevenLabs, Plaud or Utilities speech.",
    input: COMMIT_INPUT,
    output: SPEAK_OUTPUT,
    async run(_raw, call) {
      const plan = plannedSpeech(call.plan)
      if (plan.voice !== input.options.voice) {
        throw new RegisterError(
          refusal("PLAN_INVALID", "The voice changed since this speech was planned", "Plan the speech again, then commit the planId it answers.", {
            nothingWritten: true,
          }),
        )
      }
      if (call.signal.aborted) {
        throw noPlayback("Speaking was stopped before it began", "Nothing to do.")
      }
      const engine = input.provider.engine
      if (engine === undefined) {
        const readiness = await input.provider.readiness()
        throw noPlayback(readiness.what, readiness.next)
      }
      let speech: { readonly path: string; readonly durationMs: number }
      try {
        speech = await engine.synthesize(plan.text, { markdown: false })
      } catch (error) {
        const failure = engineFailure(error)
        throw noPlayback(failure.what, failure.next)
      }
      try {
        if (call.signal.aborted) {
          throw noPlayback("Speaking was stopped before it began", "Nothing to do.")
        }
        await engine.play(speech.path, { signal: call.signal })
      } catch (error) {
        if (error instanceof RegisterError) throw error
        const failure = engineFailure(error)
        // ENGINE_MISSING is not proof of no playback: Player.play also raises it from a child error after spawn,
        // including a failed kill. Only these verified pre-playback failures keep the known-failure treatment.
        const knownNoPlayback = error instanceof EngineError && (error.code === "AUDIO_DEVICE_MISSING" || error.code === "BUSY")
        throw knownNoPlayback
          ? noPlayback(failure.what, failure.next)
          : new RegisterError(refusal("UNAVAILABLE", failure.what, failure.next))
      } finally {
        await engine.release(speech.path)
      }
      return {
        output: { text: plan.text, voice: plan.voice, played: true, seconds: Math.round(speech.durationMs / 100) / 10 },
        trust: "untrusted",
      }
    },
  }
}
