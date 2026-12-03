---
name: repair-game-failure
description: Diagnose and repair a structured validation, runtime, replay, test, or build failure.
---

# Repair a game failure

1. Reproduce the failure at the same project revision and target. For simulation or replay failures, also preserve the seed and relevant input sequence; for validation or build failures, retain the failing command and diagnostics.
2. Start with the failing validator, compiler or tool's structured diagnostics and the smallest relevant project files. For runtime or replay failures, identify the selected backend and inspect supported `runtime.read_trace` fields, Event Timeline, snapshot hashes, state watches or budgets as needed. Missing legacy debug adapters are not a reason to change a native project's backend.
3. Locate the cause using the available diagnostic code, source location and semantic IDs. Include Tick, phase, System and state paths when they are relevant to the failure.
4. Propose the smallest semantic ChangeSet that fixes the cause rather than hiding the symptom.
5. Apply under existing task authorization and the effective tool approval policy, then rerun the failing check and relevant regressions. Reuse existing checks; add an assertion when it protects meaningful behavior. For runtime failures, use the selected backend's supported replay, input/step or state controls. For visual defects, inspect the affected presentation or interaction rather than requiring an unrelated simulation assertion.
