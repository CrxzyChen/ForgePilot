# Codex owns Studio Copilot permissions

Studio uses the bundled Codex app-server permission protocol. The composer selects
native presets; Agent and Goal share the same conversation permission.

| Preset           | approvalPolicy | approvalsReviewer | sandbox            |
| ---------------- | -------------- | ----------------- | ------------------ |
| Ask for approval | on-request     | user              | workspace-write    |
| Approve for me   | on-request     | auto_review       | workspace-write    |
| Full access      | never          | user              | danger-full-access |

Native session config and explicit request overrides must carry the same preset,
including approval_policy, approvals_reviewer and sandbox_mode. A cold resume
can otherwise combine a saved never policy with a workspace-write config and
reject MCP writes without offering review. Studio starts from the conservative
request-approval preset on project open; existing native read-only configurations
remain visible. This does not infer full access from historical grants. Selecting a preset stages
the parameters for the next `turn/start`; the UI reports this pending state.
Resuming a paused Goal reconnects its native session, verifies the returned
permission, model and effort, and then activates the original Goal ledger. Active
work must stop before changing the preset.

Studio does not infer full access from legacy project-auto settings or Goal
grants. The old project policy setter rejects calls. Historical grants remain
readable for audit but do not authorize the production Copilot path.

Engine MCP declares tool side effects and uses native Codex tool admission.
`change.apply` requires the exact previewed proposal hash. Once Codex dispatches
that call, Studio records Codex as its authorization source and retains validation,
content/base hashes, transactional application, audit and rollback. There is no
second Studio approval prompt. Generated asset calls similarly record native
admission; manual generation remains an explicit user action. Candidate selection
is creative review, not an additional execution permission.

Only native server approval requests enter the Copilot approval queue. Permission
requests return precisely the requested scope on acceptance and no permissions on
decline. Unsupported approval shapes cannot be accepted through a generic button.

Verification: `npm run check:codex-native-permissions` exercises the bundled
app-server with an isolated home and local Responses fixture: three native
presets, restore, next-turn changes, exact-hash application and rollback.
`node scripts/check-p38-idle-goal-resume.ts` checks Goal reconnect and failure
handling. These checks do not make external model/provider calls or evaluate the
quality of live automated approval decisions.

`node scripts/check-native-mcp-admission.ts` reproduces the restricted-never
rejection through a real native MCP tool call, verifies full-access admission,
and verifies admission after a cold reconnect with coherent native config.
Only an isolated receipt is written; project proposals are not applied by the test.
