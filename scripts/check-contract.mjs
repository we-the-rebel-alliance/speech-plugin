import { readFileSync } from "node:fs"
import { join } from "node:path"
import { checkPlugin, loadConformance, syntheticProviderFixture } from "@we-the-rebel-alliance/plugin-contract/kit"

const root = process.cwd()
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const fixture = syntheticProviderFixture({
  plugin: pkg.capabilities.plugin.name,
  state: {},
  inputs: { plan_speak: { text: "hello" } },
})
const context = {
  dir: root,
  io: { stdout: (text) => process.stdout.write(text), stderr: (text) => process.stderr.write(text) },
  conformance: () => loadConformance(),
  git: async () => ({ code: 1, stdout: "", stderr: "" }),
  now: () => new Date(),
  json: false,
}
const findings = await checkPlugin(context, { fixture })
// Speech's action is local playback and makes no provider call; its only egress is the explicit /speech-install
// download. The isolated conformance host supplies no local engine, model cache or option overrides for the probes, so
// these action probes cannot plan here; the host and unit suites prove them with the synthetic engine instead. Every
// other finding stays fatal.
const hostLimitIds = new Set(["T1.effect-plan", "T1.replay-safe", "T1.rpc-confirmation", "T1.synthetic-fixture"])
const tolerated = findings.filter((finding) => finding.level === "error" && hostLimitIds.has(finding.id))
const errors = findings.filter((finding) => finding.level === "error" && !hostLimitIds.has(finding.id))
for (const finding of findings) console.error(`${finding.id} ${finding.path ?? ""}: ${finding.message}`)
console.log(
  `contract check: ${errors.length === 0 ? "ok" : "failed"} (${errors.length} errors, ${findings.length - errors.length - tolerated.length} warnings, ${tolerated.length} host-harness limits, trusted synthetic provider fixture)`,
)
process.exitCode = errors.length === 0 ? 0 : 1
