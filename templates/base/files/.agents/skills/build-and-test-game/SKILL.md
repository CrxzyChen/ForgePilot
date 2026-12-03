---
name: build-and-test-game
description: Validate, replay, test, or build this AI Game Kernel project.
---

# Validate and test the requested change

Select the workflow by the requested outcome:

- Diagnosis or a local fix: inspect the relevant diagnostics and source, run the narrowest meaningful check, repair failures caused by the change and rerun affected checks. Do not automatically build or run the full suite.
- Runtime changes: validate the affected host and behavior. Compare Studio and Player when shared behavior changes or cross-host acceptance requires it, using the same revision and relevant input sequence; compare deterministic state when simulation changes. A host-local fix does not require a new standalone package. Reuse evidence only when its source revision, runtime/tool version and coverage still apply.
- Requested standalone delivery: use `prepare-standalone-release` for package contents, hashes, licenses and launch evidence after applicable validation.

Consult [engine workflows](references/engine-workflows.md) only for the needed assertion format, checkpoint navigation, input-log comparison or tool details. Discover installed descriptors for current capabilities; an older project SDK declaration is not proof that the engine lacks an API.

For an active Studio Goal, read `completion.run_current` to recover its recorded state after a restart. Recheck a live job before restarting work; do not duplicate provider calls, ChangeSets or builds because feedback disappeared. This applies to Studio completion tools when available, not every unrelated local task.

Keep tests tied to observable behavior. Empty smoke checks do not prove gameplay; images and state assertions answer different questions. Continue authorized work until its deliverable and relevant checks are complete, and report actual blockers without treating each passing substep as a review stop.

Before using a test report as acceptance evidence, confirm that the intended
cases actually ran and inspect failures and skips. A PASS label or zero exit
code alone does not establish coverage; an empty or partial run cannot satisfy
the requested matrix. Use existing receipts and artifacts for this check rather
than adding a new reporting system for ordinary edits.
