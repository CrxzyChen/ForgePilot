# N08 workspace JSON syntax allocation

Frozen before implementation, 2026-10-18. Current ordinary three-lifetime
diagnostic `N08/studio-main-allocation-rate/run-3UvGA0` maps 15,510,828 sampled
allocation bytes to `WorkspaceJsonDiagnostics.read`. It only needs syntax
status, yet constructs UTF-8 text and a complete JSON value. Sampling estimates
traffic, not retained memory. Original matrix `studio-memory-matrix-odkjisn5`
remains incomplete, and supplemental `studio-complete-group-failures-y9ru60ri`
proves third-window complete DPI 1/1.5 private slopes 36.09375/46.657986 MiB
exceed the unchanged 30.72 MiB budget. No helper proof can remove those failures.
Main heap capacity falls 54.6875 MiB between cycles 20/21 while native main
private commit falls 56.91796875 MiB; this is correlation, not exact attribution.

Replace only the cold syntax-status parse with an iterative byte recognizer.
The result must equal success/failure of `JSON.parse(bytes.toString('utf8'))`:
strict ASCII whitespace, string escapes/control characters, JSON number grammar,
literals, nested arrays/objects, trailing data rejection, duplicate keys and
unpaired escaped surrogates. UTF-8 replacement decoding preserves ASCII syntax;
non-ASCII bytes may occur only inside quoted strings. Do not turn syntax status
into semantic validation or expose reconstructed values. No recursion or new
depth/file limit; auxiliary storage may grow only with nesting depth.

Preserve reading, actual-byte hash binding, every warm full-byte check, cache
budgets/eviction, error propagation and owner disposal. Never omit files or
trust size/mtime. Snapshot the prior source before editing. Differentially check
valid/invalid grammar, malformed UTF-8, chunk-sized/large input, deep nesting,
deterministic generated JSON and mutations, plus existing cache race/eviction
checks unchanged. Measure fixed identical input allocation against the old
parse in isolated Node processes; no forced GC, claimed memory qualification or
changed budgets. Rebuild the actual ordinary entry and verify its original
UI/audio lifetime before any subsequent memory acceptance.
