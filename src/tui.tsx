import { fileURLToPath } from "node:url"
import { Plugin } from "@opencode/plugin/tui"
import { TextAttributes } from "@opentui/core"
import { createSignal } from "solid-js"
import { unguardedAgents, rulesFor } from "@we-the-rebel-alliance/plugin-contract/access"
import { assertHost } from "@we-the-rebel-alliance/plugin-contract/register"
import { DictationFlow } from "./dictation/flow.js"
import { TranscriptHistory, type HistoryEntry } from "./dictation/history.js"
import { label, type Phase } from "./dictation/state.js"
import { buildDoctor, formatDoctor, type DoctorAnswer } from "./handlers/doctor.js"
import { defaultKeybind, TUI_ID } from "./constants.js"
import { manifest, VERSION } from "./manifest.js"
import { parseOptions } from "./options.js"
import { createProvider } from "./provider/create.js"
import { asEngineError } from "./provider/errors.js"
import { cut, oneLine } from "./redact.js"

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url))
const TITLE = "Speech status"

type ToastKind = "info" | "success" | "warning" | "error"

interface Settings {
  submit: "send" | "review"
  autoSpeak: boolean
}

interface HistoryState {
  entries: HistoryEntry[]
}

/** The session the prompt is routed to, if the route is a session. */
function activeSession(context: Plugin.Context): string | undefined {
  const route = context.ui.router.current()
  return typeof route === "object" && route !== null && route.type === "session" ? route.sessionID : undefined
}

export default Plugin.define({
  id: TUI_ID,
  async setup(context) {
    assertHost(context, manifest)
    const parsed = parseOptions(context.options)
    if (parsed.ok === false) {
      context.ui.toast.show({ message: `${parsed.error.code}: ${parsed.error.message}`, variant: "error" })
      return
    }
    const options = parsed.options
    const keybind = options.keybind ?? defaultKeybind()

    const [stored, updateStored] = context.storage.store<Settings>("settings", {
      initial: { submit: options.submit, autoSpeak: options.autoSpeak },
    })
    const settings = (): Settings => ({
      submit: stored.submit === "review" ? "review" : "send",
      autoSpeak: stored.autoSpeak === true,
    })

    const [historyState, updateHistoryState] = context.storage.store<HistoryState>("history", { initial: { entries: [] } })
    const history = new TranscriptHistory({
      read: () => (Array.isArray(historyState.entries) ? historyState.entries : []),
      write: async (entries) => {
        await updateHistoryState((draft) => {
          draft.entries = [...entries]
        })
      },
    })

    const provider = createProvider({ packageRoot: PACKAGE_ROOT, options })

    const [, setPhase] = createSignal<Phase>("idle")
    const [line, setLine] = createSignal<string | undefined>(undefined)
    const [conflict, setConflict] = createSignal<{ key: string; command: string } | undefined>(undefined)

    const toast = (message: string, variant: ToastKind = "info") => context.ui.toast.show({ message, variant })
    const status = (next: Phase, text?: string) => {
      if (next === "idle") {
        setPhase("idle")
        setLine(undefined)
      } else {
        setPhase(next)
        setLine(text === undefined ? label(next) : `${label(next)}${text === "pause" ? " · pause" : ""}`)
      }
    }

    const flow = new DictationFlow({
      get engine() {
        return provider.engine as NonNullable<typeof provider.engine>
      },
      activeSession: () => activeSession(context),
      submit: (sessionID, text) => context.client.session.prompt({ sessionID, text }).then(() => undefined),
      review: (text) => context.ui.dialog.prompt({ title: "Speech transcript", description: "Edit before sending", value: text }),
      toast,
      status,
      submitMode: () => settings().submit,
      record: (text) => {
        if (options.keepTranscripts) void history.add(text)
      },
    })

    let footerDispose: (() => void) | undefined
    if (options.statusIndicator === "footer") {
      footerDispose = context.ui.slot({
        append: "prompt.footer.status",
        render: () => {
          const text = line()
          return text === undefined ? <text> </text> : <text fg={context.theme.text.muted}>{`Speech: ${text}`}</text>
        },
      })
    }

    const requireEngine = () => {
      const current = provider.engine
      if (current === undefined) {
        toast("UNAVAILABLE: The speech engine is not installed. Run /speech-install.", "error")
        return undefined
      }
      return current
    }

    const dictate = async () => {
      if (requireEngine() === undefined) return
      await flow.start()
    }
    const speakLast = async () => {
      if (requireEngine() === undefined) return
      const sessionID = activeSession(context)
      if (sessionID === undefined) {
        toast("Open a session first", "warning")
        return
      }
      await context.data.session.message.sync(sessionID)
      const messages = context.data.session.message.list(sessionID)
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        const message = messages[index] as { type?: string; content?: { type?: string; text?: string }[] }
        if (message?.type !== "assistant") continue
        const text = (message.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n")
        if (text.trim() === "") continue
        await flow.speak(text, { markdown: true })
        return
      }
      toast("There is no reply to read aloud", "info")
    }

    /** The one doctor model, built from the same module the server's `doctor` method answers with. */
    const readDoctor = async (): Promise<DoctorAnswer> => {
      const rules = rulesFor(manifest, options.access)
      const agents = context.data.location.agent.list(context.location) ?? []
      return buildDoctor(
        { provider, manifest, version: VERSION, options, keybind, hostVersion: context.app.version },
        await provider.facts(),
        unguardedAgents(agents, rules),
      )
    }

    const doctorLines = async (): Promise<string> => {
      const answer = await readDoctor()
      const facts = await provider.facts()
      const checks = (facts.doctor ?? []).map((check) => `${check.ok ? "ok" : "failed"} · ${check.id}: ${cut(oneLine(check.detail), 120)}`)
      return [formatDoctor(answer), ...checks].join("\n")
    }

    const openStatus = () => {
      const [text, setText] = createSignal("Reading the speech status…")
      const [busy, setBusy] = createSignal(false)
      const [current, setCurrent] = createSignal<DoctorAnswer | undefined>(undefined)
      let stopped = false
      const stops: (() => void)[] = []

      const refresh = () => {
        if (stopped) return
        setBusy(true)
        void readDoctor()
          .then((answer) => {
            if (stopped) return
            setCurrent(answer)
            const rows = formatDoctor(answer).split("\n").slice(1).join("\n")
            setText(conflict() === undefined ? rows : `Keybind: ${conflict()!.key} is also used by ${conflict()!.command}\n${rows}`)
          }, (error: unknown) => setText(cut(oneLine(asEngineError(error).message), 400)))
          .then(() => setBusy(false))
      }

      const install = async () => {
        const request = await provider.installRequest().catch((error: unknown) => {
          setText(cut(oneLine(asEngineError(error).message), 400))
          return undefined
        })
        if (request === undefined) return
        if (request.files.length === 0) {
          toast("The engine and every speech model are already installed", "info")
          refresh()
          return
        }
        const confirmed = await context.ui.dialog.confirm({
          title: "Speech",
          message: `Download ${request.engine ? "the Aurum engine and " : ""}${request.files.length} file${request.files.length === 1 ? "" : "s"} (${Math.round(request.bytes / (1024 * 1024))} MB) from ${request.hosts.join(", ")}?`,
          label: { confirm: "Download", cancel: "Cancel" },
        })
        if (confirmed !== true) return
        setText("Downloading the engine and speech models…")
        void provider.install(new AbortController().signal, async () => undefined).then(
          (result) => {
            toast(result.downloaded.length === 0 ? "Everything is already installed" : "Speech installed", "success")
            refresh()
          },
          (error: unknown) => setText(cut(oneLine(asEngineError(error).message), 400)),
        )
      }

      const doctor = async () => {
        setText("Running the speech doctor…")
        const answer = await doctorLines().catch((error: unknown) => cut(oneLine(asEngineError(error).message), 400))
        setText(answer)
      }

      const toggleSubmit = () => {
        const next = settings().submit === "send" ? "review" : "send"
        updateStored((draft) => {
          draft.submit = next
        })
        toast(next === "review" ? "Speech: review before sending" : "Speech: send on pause", "info")
        refresh()
      }
      const toggleAutoSpeak = () => {
        const next = !settings().autoSpeak
        updateStored((draft) => {
          draft.autoSpeak = next
        })
        toast(next ? "Speech: read replies aloud" : "Speech: auto-speak off", "info")
        refresh()
      }
      const clearHistory = () => {
        void history.clear().then(() => {
          toast("Speech: transcript history cleared", "info")
          refresh()
        })
      }

      const StatusDialog = () => {
        context.keymap.layer(() => ({
          mode: "modal",
          commands: [
            { title: "Refresh the speech status", group: "Speech", bind: "r", run: () => refresh() },
            { title: "Install the speech models", group: "Speech", bind: "i", run: () => void install() },
            { title: "Run the speech doctor", group: "Speech", bind: "d", run: () => void doctor() },
            { title: "Toggle review before sending", group: "Speech", bind: "s", run: () => toggleSubmit() },
            { title: "Toggle auto-speak", group: "Speech", bind: "a", run: () => toggleAutoSpeak() },
            { title: "Clear the transcript history", group: "Speech", bind: "c", run: () => clearHistory() },
            { title: "Close the speech status", group: "Speech", bind: "escape", run: () => context.ui.dialog.clear() },
          ],
        }))
        const theme = context.theme.text
        return (
          <box flexDirection="column" gap={1} paddingLeft={2} paddingRight={2} paddingBottom={1}>
            <box flexDirection="row" justifyContent="space-between">
              <text fg={theme.base} attributes={TextAttributes.BOLD}>
                {TITLE}
              </text>
              <text fg={theme.muted}>{busy() ? "refreshing…" : "r refresh · esc close"}</text>
            </box>
            <text fg={theme.base} wrapMode="word">
              {text()}
            </text>
            <text fg={theme.muted}>
              {`i install · d doctor · s send/review · a auto-speak · c clear history${current() === undefined ? "" : ` · ${historySummary(current()!, history.count())}`}`}
            </text>
          </box>
        )
      }

      const subscribed = ["server.connected", "mcp.status.changed", "agent.updated"].flatMap((type) =>
        [context.data.on(type as never, () => refresh())],
      )
      stops.push(...subscribed)
      context.ui.dialog.show(() => <StatusDialog />, () => {
        stopped = true
        for (const stop of stops.splice(0)) stop()
      })
      context.ui.dialog.set({ size: "large" })
      refresh()
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: `${TUI_ID}.dictate`,
          title: "Speech: Dictate",
          description: "Start dictation; a pause or a second press sends it",
          group: "Speech",
          palette: true,
          bind: keybind,
          slash: { name: "speech-dictate" },
          run: () => void dictate(),
        },
        {
          id: `${TUI_ID}.status`,
          title: "Speech: Status",
          description: "The engine, the models, the microphone and the next step",
          group: "Speech",
          palette: true,
          slash: { name: "speech" },
          run: () => openStatus(),
        },
        {
          id: `${TUI_ID}.speak`,
          title: "Speech: Speak last response",
          description: "Read the last assistant reply aloud",
          group: "Speech",
          palette: true,
          slash: { name: "speech-speak" },
          run: () => void speakLast(),
        },
        {
          id: `${TUI_ID}.cancel`,
          title: "Speech: Cancel",
          description: "Stop the recording, transcription or playback",
          group: "Speech",
          bind: "escape",
          enabled: () => flow.active || flow.state === "playing",
          run: () => flow.cancel(),
        },
      ],
    }))

    // A key another plugin already owns is reported, once, and in the dialog: registering it is silent otherwise.
    const owner = context.keymap.commands().find((command) => command.bind === keybind && command.id !== `${TUI_ID}.dictate`)
    if (owner !== undefined) {
      const found = { key: keybind, command: owner.title ?? owner.id ?? "another command" }
      setConflict(found)
      toast(`Speech: ${keybind} is also used by ${found.command}`, "warning")
    }

    const stops: (() => void)[] = []
    let spoken = new Set<string>()
    stops.push(
      context.data.on("session.execution.succeeded", (event) => {
        if (!settings().autoSpeak) return
        const data = event.data as { sessionID?: string } | undefined
        if (data?.sessionID === undefined || data.sessionID !== activeSession(context)) return
        void context.data.session.message.sync(data.sessionID).then(() => {
          const messages = context.data.session.message.list(data.sessionID!)
          for (let index = messages.length - 1; index >= 0; index -= 1) {
            const message = messages[index] as { id?: string; type?: string; content?: { type?: string; text?: string }[] }
            if (message?.type !== "assistant" || message.id === undefined || spoken.has(message.id)) continue
            const text = (message.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n")
            if (text.trim() === "") continue
            spoken.add(message.id)
            if (spoken.size > 100) spoken = new Set([...spoken].slice(-50))
            if (provider.engine === undefined) return
            void flow.speak(text, { markdown: true })
            return
          }
        })
      }),
    )

    return async () => {
      for (const stop of stops) stop()
      footerDispose?.()
      flow.cancel()
      await provider.dispose()
    }
  },
})

/** The dialog's footer names the history state and its count. */
function historySummary(answer: DoctorAnswer, count: number): string {
  return answer.privacy.transcriptHistory ? `history ${count}/20` : "history off"
}
