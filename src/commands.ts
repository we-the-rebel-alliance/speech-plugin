import type { Plugin } from "@opencode/plugin"
import { buildDoctor, formatDoctor, type DoctorAnswer, type DoctorInput } from "./handlers/doctor.js"
import type { UnguardedAgentsResult } from "@we-the-rebel-alliance/plugin-contract/access"
import { shortReason } from "./redact.js"
import type { Provider } from "./provider/create.js"
import { asEngineError } from "./provider/errors.js"

export interface CommandInput {
  readonly command: Pick<Plugin.Context["command"], "transform">
  readonly session: Pick<Plugin.Context["session"], "synthetic">
  readonly permission: Pick<Plugin.Context["permission"], "assert">
}

export interface CommandHooks extends Omit<DoctorInput, "provider"> {
  readonly provider: Provider
  /** The agents whose own rules would let a generated rule run without asking, and why when unknown. */
  readonly unguarded: () => Promise<UnguardedAgentsResult>
}

/**
 * `/speech-status` renders the doctor model; `/speech-install` asks once, downloads the pinned engine and models, and
 * verifies every file it wrote. Commands stay outside `capabilities`: they are the person's own actions, not methods.
 */
export function registerCommands(ctx: CommandInput, hooks: CommandHooks): Promise<() => Promise<void>> {
  const post = (sessionID: string, text: string, description: string) =>
    ctx.session.synthetic({ sessionID, text, description, resume: false })

  const readDoctor = async (): Promise<{ readonly answer: DoctorAnswer; readonly problem?: string }> => {
    const facts = await hooks.provider.facts()
    const list = await hooks.unguarded()
    const answer = buildDoctor(hooks, facts, list.ok ? list.agents : [])
    return list.ok ? { answer } : { answer, problem: list.error }
  }

  const registration = ctx.command.transform((editor) => {
    editor.add({
      name: "speech-status",
      description: "Show the speech engine, models, microphone and the one next step",
      execute: async ({ sessionID }) => {
        const text = await readDoctor().then(
          ({ answer, problem }) => `${formatDoctor(answer)}${problem === undefined ? "" : `\nAgent rules: ${problem}`}`,
          (error: unknown) => asEngineError(error).message,
        )
        await post(sessionID, text, "Speech status")
      },
    })
    editor.add({
      name: "speech-install",
      description: "Download and verify the pinned speech engine and the speech models",
      execute: async ({ sessionID }) => {
        let failure: string | undefined
        const request = await hooks.provider.installRequest().catch((error: unknown) => {
          failure = shortReason(asEngineError(error).message) ?? "The install failed."
          return undefined
        })
        if (request === undefined) {
          await post(sessionID, failure ?? "The install failed.", "Speech install")
          return
        }
        if (request.files.length === 0) {
          await post(sessionID, "The speech engine and every speech model are already installed and verified.", "Speech install")
          return
        }
        const controller = new AbortController()
        try {
          await ctx.permission.assert({
            sessionID,
            action: "speech.install",
            resources: [...request.hosts],
            save: [...request.hosts],
            metadata: { bytes: request.bytes, files: [...request.files] },
          })
        } catch {
          await post(sessionID, "The install was not approved, so nothing was downloaded.", "Speech install")
          return
        }
        const result = await hooks.provider.install(controller.signal, async () => undefined).then(
          async (installed) => {
            if (installed.downloaded.length === 0) {
              return "The speech engine and every speech model are already installed and verified."
            }
            const base = `Installed ${installed.downloaded.join(", ")} (${Math.round(installed.bytes / (1024 * 1024))} MB), verified against their pinned hashes.`
            if (!request.engine) return base
            const remaining = await hooks.provider.installRequest().catch(() => undefined)
            return remaining !== undefined && remaining.files.length > 0
              ? `${base} Run /speech-install again to download ${remaining.files.join(", ")}.`
              : base
          },
          (error: unknown) => shortReason(asEngineError(error).message) ?? "The install failed.",
        )
        await post(sessionID, result, "Speech install")
      },
    })
  })
  return registration.then((registration) => registration.dispose)
}
