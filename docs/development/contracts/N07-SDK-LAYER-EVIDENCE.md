# N07 content admission: five-layer evidence

Identity: `engine-content-sdk-layer-evidence/1`.

The sole public contract is installed `game-sdk/2`, module `@aigame/sdk`.
Three template selections are `game-project/6` (2D), `/7` (3D), `/8`
(mixed); the UI/audio closure fixture selects `/10` and emits
`native-player/16`. These are explicit current content selections, not SDK
fallback. The versioned operation/limit description remains in
`sdk/game-sdk/description.ts`; `runtime.sdk.describe` reports selection and
`NOT_EVALUATED`, never certification inferred from editor registration.

| Layer | Actual boundary checked | Evidence |
| --- | --- | --- |
| Internal engine | Existing runtime executes three authoritative ticks and owns committed system state; raw unavailable-import rollback remains enforced | Current Rust regression and three-preset checkpoint/reopen checks |
| Compiler | Installs exact declarations, transpiles unchanged CommonJS, validates emitted static dependencies against the current registered source catalog; resource integrity and target-scene closure | Static-module admission, frozen compiler parity, content-admission negatives and relocated build |
| Guest SDK | `defineSystem` from the installed module executes state updates through the actual QuickJS runtime; file-before-index and relative parent imports return 7 and 11; raw dynamic resolution stays guarded | Real NativeProjectSession checkpoints and unchanged raw guest tests |
| Studio | Ordinary registry start/input/step/stop uses the same selected runtime and semantic input sequence | `studio-semantic-sdk-start-input-step-stop` in the fresh SDK gate |
| Player | Actual standalone executable admits compiled three-preset packages and executes three ticks; a relocated Release build validates both entry and target-scene resources with source unavailable | Three Player verify results and isolated development-build commands |

The SDK gate also checks installed discovery/types and rejects twenty negative
typed examples, old project/package versions and historical creation selectors.
No authoring metadata alone is counted as one of the runtime observations above.
This task establishes consistent content/SDK selection and executable admission.
Its Player checks are headless: window input/audio/UI/persistence are N07-03;
the operation-by-operation B01–B13 matrix remains N09-01. No rendering,
performance, physical-device or publication qualification is inferred here.

The original missing-import failure is preserved in
`artifacts/engine-functional/N07/content-admission/run-Zr2OPq/result.json`.
The historical P65-03 fixture comparison also remains FAIL in
`artifacts/r10-architecture/P65-03/run-ugMb3R/result.json`: its expected value
predates the `sceneSource` identity. A separate current parity check executes
the frozen pre-N07 loader/compiler and current loader against the same three
fixtures, requires exact equality, and verifies that the sole historical
difference is the already-present scene ID/path/hash. The old assertion and
fixture are not rewritten and that failure is not counted as PASS.
