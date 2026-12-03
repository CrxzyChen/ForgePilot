# Game project state tests

Use this format only when the installed `test.run` descriptor advertises
`native-project-test/1`. Author `tests/<name>.test.json` with at least one
structured assertion, then use `test.run {path}` and `test.result {id}`.
Human and AI execution use the same isolated native-world executor; tests do
not advance or replace the current preview. A failed assertion is a failed test.

```json
{
  "version": "native-project-test/1",
  "seed": 7,
  "ticks": 2,
  "inputs": [
    {"tick": 0, "action": "input:move", "phase": "value", "value": 3},
    {"tick": 1, "action": "input:move", "phase": "value", "value": 0}
  ],
  "assertions": [{
    "id": "test:moved",
    "tick": 2,
    "target": {"objectId": "game:actor", "componentId": "game:position", "field": "x"},
    "operator": "greaterThan",
    "compareTick": 0
  }]
}
```

Replace the example IDs with declared project IDs. Tick 0 means initial state;
input Tick 0 precedes the first fixed update. Empty input frames retain held
values. Use `value` for numeric/vector updates, and the action's declared type
for button pressed/released events. Optional `scene` must match the selected
native manifest's scene; it does not override the manifest.

Assertions support equals/notEquals/lessThan/greaterThan, with exactly one of
`expected` or `compareTick`, and exists/absent with neither. Component targets
read their value; optional dot-separated `field` reads nested object fields.
Object-only targets support existence. Missing values cannot pass comparisons.
Observations and assertions can be paged with `test.result` sections
`observations` and `assertions`, filtered by Tick/object ID. Reports identify
the execution revision, session and test-source hash, not an unmeasured full-world hash.

Limits: 3,600 Ticks, 1,000 assertions, 4,096 inputs, 256 inputs per Tick,
1 MiB definition and 8 MiB selected observations. Only one test runs per
workspace registry; cancel or finish it before starting another.

Version 1 checks a single world. It rejects scene/save boundaries, legacy replay
and command fields, hash assertions and UI geometry operators. Use the applicable
lifecycle/window checks for those behaviors; this test result does not establish
visual, audio, performance, installed Player or full capability qualification.
