import { describe, expect, test } from "vitest"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { readSkills, registerSkills, type SkillFile } from "../../src/skills.js"

const dir = () => mkdtempSync(join(tmpdir(), "speech-skill-"))

const writeSkill = (root: string, name: string, frontmatter: string, body = "# Speech\n\nBody.") => {
  mkdirSync(join(root, "skills", name), { recursive: true })
  writeFileSync(join(root, "skills", name, "SKILL.md"), `---\n${frontmatter}\n---\n${body}\n`)
}

describe("the skill loader", () => {
  test("reads every skills/<name>/SKILL.md by directory, with the YAML description", () => {
    const root = dir()
    try {
      writeSkill(root, "speech", "name: speech\ndescription: Local speech.")
      writeSkill(root, "speech-search", "name: speech-search\ndescription: Search the speech logs.")
      const skills = readSkills(join(root, "skills"))
      expect(skills.map((skill) => skill.id)).toEqual(["speech", "speech-search"])
      expect(skills[0]).toMatchObject({ id: "speech", name: "speech", description: "Local speech.", content: "# Speech\n\nBody." })
      expect(skills[0]!.path).toBe(join(root, "skills", "speech", "SKILL.md"))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a block-scalar description is the folded text, never the marker", () => {
    const root = dir()
    try {
      writeSkill(root, "folded", "name: folded\ndescription: >\n  Local speech, folded.\n  Two lines become one.")
      writeSkill(root, "literal", "name: literal\ndescription: |\n  Local speech, literal.\n  Two lines stay two.")
      writeSkill(root, "chomped", "name: chomped\ndescription: >-\n  Local speech, chomped.")
      const skills = readSkills(join(root, "skills"))
      const byId = new Map(skills.map((skill) => [skill.id, skill.description.trim()]))
      expect(byId.get("folded")).toBe("Local speech, folded. Two lines become one.")
      expect(byId.get("literal")).toBe("Local speech, literal.\nTwo lines stay two.")
      expect(byId.get("chomped")).toBe("Local speech, chomped.")
      for (const marker of [">", "|", ">-", "|-"]) expect([...byId.values()]).not.toContain(marker)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a bare block marker, a mismatched name, an empty description and no body are refused", () => {
    const cases: readonly [string, string, string][] = [
      ["bare", "name: bare\ndescription: >", "# Bare"],
      ["marker", "name: marker\ndescription: |-", "# Marker"],
      ["speech", "name: other\ndescription: Local speech.", "# Wrong name"],
      ["empty", "name: empty\ndescription:", "# Empty"],
      ["nobody", "name: nobody\ndescription: Local speech.", ""],
    ]
    for (const [name, frontmatter, body] of cases) {
      const root = dir()
      try {
        writeSkill(root, name, frontmatter, body)
        expect({ name, error: capture(() => readSkills(join(root, "skills"))) }).toMatchObject({ name, error: expect.stringContaining("SCHEMA_VIOLATION:") })
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test("invalid YAML is a SCHEMA_VIOLATION with a next step", () => {
    const root = dir()
    try {
      writeSkill(root, "speech", "name: speech\ndescription: Local: speech")
      const error = capture(() => readSkills(join(root, "skills")))
      expect(error).toContain("SCHEMA_VIOLATION:")
      expect(error).toContain("Next step:")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("registerSkills adds every skill and returns the transform registration", async () => {
    const skills: readonly SkillFile[] = [
      { id: "speech", name: "speech", description: "Local speech.", path: "/skills/speech/SKILL.md", content: "Body." },
    ]
    const added: unknown[] = []
    let disposed = false
    const context = {
      skill: {
        transform: async (callback: (editor: { add: (skill: unknown) => void }) => void) => {
          callback({ add: (skill: unknown) => added.push(skill) })
          return {
            dispose: async () => {
              disposed = true
            },
          }
        },
      },
    }
    const registration = await registerSkills(context as never, skills)
    expect(added).toHaveLength(1)
    expect((added[0] as { id: string }).id).toBe("speech")
    await registration.dispose()
    expect(disposed).toBe(true)
  })

  test("the shipped skill is speech with a description within the fixed-context budget", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url))
    const skills = readSkills(join(root, "skills"))
    expect(skills.map((skill) => skill.id)).toEqual(["speech"])
    const line = readFileSync(join(root, "skills", "speech", "SKILL.md"), "utf8").match(/^description: (.+)$/m)?.[1] ?? ""
    expect(skills[0]!.description).toBe(line)
    expect(Array.from(skills[0]!.description).length).toBeLessThanOrEqual(300)
    expect(skills[0]!.content.trim().length).toBeGreaterThan(0)
  })
})

function capture(run: () => unknown): string {
  try {
    run()
    return ""
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
