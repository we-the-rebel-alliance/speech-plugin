// One real embedded OpenCode 2.6.7 SDK host for the installed-package speak proof. The host script is copied into the
// clean consumer folder before it runs, so both @opencode/sdk and @opencode/plugin resolve from the installed
// dependencies there. The plugin definition is the installed package's own server entry; the proxy only supplies the
// plugin options a config file would give it. The synthetic engine and model fixture live outside this script.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { OpenCode } from "@opencode/sdk"
import { load, resolve } from "@opencode/plugin/host"

const cfg = JSON.parse(readFileSync(process.argv[2], "utf8"))
const writeOut = (value) => {
  mkdirSync(dirname(cfg.out), { recursive: true })
  writeFileSync(cfg.out, `${JSON.stringify(value, null, 2)}\n`)
}
const log = (...args) => appendFileSync(cfg.hostLog, `${JSON.stringify(args)}\n`)
mkdirSync(cfg.project, { recursive: true })

const entry = resolve({ directory: cfg.packageDir }).server
const module = await load(entry)
const installed = module.default
const definition = {
  id: installed.id,
  async setup(context) {
    const proxy = new Proxy(context, {
      get(target, property) {
        if (property === "options") return cfg.options ?? {}
        return Reflect.get(target, property)
      },
    })
    return await installed.setup(proxy)
  },
}
const host = await OpenCode.create({
  plugins: [definition],
  config: { directory: cfg.project },
  app: { name: "opencode", version: "2.6.7" },
  log: { level: "error", emit: () => undefined },
})
const session = await host.sessions.create({ location: { directory: cfg.project }, agent: "build", permissions: [] })
await host.sessions.prompt({ sessionID: session.id, text: "activate the speech plugin", delivery: "queue" }).catch(() => undefined)
const activationDeadline = Date.now() + 20_000
let active = false
while (Date.now() < activationDeadline) {
  const list = await host.plugin.list({ location: { directory: cfg.project } }).catch(() => ({ data: [] }))
  if (list.data.some((plugin) => plugin.id === "speech")) {
    active = true
    break
  }
  await new Promise((done) => setTimeout(done, 25))
}
if (!active) throw new Error("the speech plugin did not activate in the embedded host")

const promptedAsks = []

async function withAsks(probe, action) {
  if (probe === undefined) return await action()
  const decision = probe
  let done = false
  const seen = new Set()
  const loop = (async () => {
    while (!done) {
      let listed
      try {
        listed = await host.permission.list({ sessionID: session.id })
      } catch {
        break
      }
      const rows = Array.isArray(listed) ? listed : Array.isArray(listed?.data) ? listed.data : []
      for (const request of rows) {
        if (typeof request?.id !== "string" || seen.has(request.id)) continue
        seen.add(request.id)
        promptedAsks.push({ action: request.action, decision })
        log("ask", request.action, decision)
        await host.permission
          .reply({
            sessionID: session.id,
            requestID: request.id,
            decision: decision === "approve" ? "once" : "reject",
            ...(decision === "approve" ? {} : { message: "The synthetic fixture declined this ask." }),
          })
          .catch(() => undefined)
      }
      if (!done) await new Promise((tick) => setTimeout(tick, 5))
    }
  })()
  try {
    return await action()
  } finally {
    done = true
    await loop.catch(() => undefined)
  }
}

async function call(method, input, probe, signal) {
  try {
    const answer = await withAsks(probe, () =>
      host.rpc.call(
        { rpcID: "speech", method, input: { sessionID: session.id, input }, location: { directory: cfg.project } },
        signal === undefined ? undefined : { signal },
      ),
    )
    log("call", method, true)
    return { ok: true, output: answer?.output }
  } catch (cause) {
    log("call", method, false, cause?.data?.code ?? cause?.type ?? null, cause?.message)
    return {
      ok: false,
      code: cause?.data?.code ?? cause?.type ?? "UNAVAILABLE",
      message: cause?.message ?? String(cause),
    }
  }
}

const lastPlayPid = () => {
  const path = process.env.FAKE_AURUM_LOG
  if (path === undefined || !existsSync(path)) return undefined
  const events = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.event === "play")
  const pid = events.at(-1)?.pid
  return typeof pid === "number" ? pid : undefined
}

const processAlive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === "EPERM"
  }
}

const waitFor = async (path, timeoutMs = 20_000) => {
  const deadline = Date.now() + timeoutMs
  while (!existsSync(path)) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${path}`)
    await new Promise((tick) => setTimeout(tick, 10))
  }
}

let closed = false
try {
  const packageVersion = JSON.parse(readFileSync(join(cfg.packageDir, "package.json"), "utf8")).version
  const sdkVersion = JSON.parse(readFileSync(join(cfg.consumer, "node_modules", "@opencode", "sdk", "package.json"), "utf8")).version
  const pluginVersion = JSON.parse(readFileSync(join(cfg.consumer, "node_modules", "@opencode", "plugin", "package.json"), "utf8")).version
  const result = {
    packageVersion,
    sdkVersion,
    pluginVersion,
    hostVersion: "2.6.7",
    entry,
    asks: promptedAsks,
    steps: [],
    plans: {},
  }
  for (const step of cfg.steps) {
    if (step.kind === "status") {
      result.steps.push({ kind: "status", answer: await call("status", {}) })
    } else if (step.kind === "plan") {
      const answer = await call("plan_speak", { text: step.text }, step.probe)
      const planId = answer.ok ? answer.output?.planId : undefined
      if (step.name !== undefined && typeof planId === "string") result.plans[step.name] = planId
      result.steps.push({ kind: "plan", text: step.text, answer, planId })
    } else if (step.kind === "speak") {
      const planId = result.plans[step.planId] ?? step.planId
      result.steps.push({ kind: "speak", planId, answer: await call("speak", { planId }, step.probe) })
    } else if (step.kind === "speak_discard_ack") {
      const planId = result.plans[step.planId] ?? step.planId
      const answer = await call("speak", { planId }, step.probe)
      result.steps.push({ kind: "speak_discard_ack", planId, acknowledged: false, answerOk: answer.ok })
    } else if (step.kind === "speak_abort") {
      const planId = result.plans[step.planId] ?? step.planId
      const controller = new AbortController()
      const pending = call("speak", { planId }, step.probe, controller.signal)
      await waitFor(step.readyFile, step.timeoutMs)
      log("sink-ready", step.readyFile)
      controller.abort()
      const answer = await pending
      await new Promise((tick) => setTimeout(tick, step.settleMs ?? 250))
      const pid = lastPlayPid()
      result.steps.push({
        kind: "speak_abort",
        planId,
        answer,
        ...(pid === undefined ? {} : { sinkPid: pid, sinkAlive: processAlive(pid) }),
      })
    } else if (step.kind === "speak_crash") {
      const planId = result.plans[step.planId] ?? step.planId
      const pending = call("speak", { planId }, step.probe)
      pending.then((answer) => {
        result.steps.push({ kind: "speak_crash_unexpected_completion", planId, answer })
        writeOut(result)
      })
      await waitFor(step.readyFile, step.timeoutMs)
      log("sink-ready", step.readyFile)
      process.kill(process.pid, "SIGKILL")
    } else {
      throw new Error(`unknown step ${String(step.kind)}`)
    }
    writeOut(result)
  }
  writeOut(result)
} catch (error) {
  writeOut({ error: String(error), stack: error?.stack })
  process.exitCode = 1
} finally {
  if (!closed) {
    closed = true
    await host.close().catch(() => undefined)
  }
}
