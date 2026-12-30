# Automations

Speech has no events source and emits no bus events: `sources: []` and `events: {}`. There is nothing to poll or to
re-read, so there is no timer recipe here.

A person who wants a recurring speech action can call the `speech.speak` action from an OpenCode automation: `plan_speak`
previews the text and voice, and `speak` commits the planId it answered. `/speech-speak` reads the last reply without a
tool call. Permissions are allowed by default under `access: all`; an explicit user `ask` or `deny` rule,
`ask-changes`, `read-only`, a signed action grant and a durable single-use plan still apply, so an automation that
speaks runs under the session's rules, exactly as an agent's call does.
