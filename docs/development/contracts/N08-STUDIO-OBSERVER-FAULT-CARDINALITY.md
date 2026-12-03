# Observer fault preflight cardinality correction

The first fault collection is preserved at
`artifacts/engine-functional/r17-mcp-output-native/run-c8g0eh9a/result.json`,
with actor `N08/studio-observer-faults/run-rXBUnE`. Both actual fault journeys
exited with code 1 without a harness kill, but the new test incorrectly required
exactly two active native processes. Both raw active snapshots contain two
`game-runtime.exe` identities and one `ui-runtime-v2.exe` identity. This is a
test assumption failure, not a passing actor receipt.

The original lifecycle assertion requires at least two matching native owners,
not exactly two. Restore that original lower bound, additionally require both
native executable types, and require every observed active native PID in the
independent OS collector and retirement set. Do not ignore or exclude the third
owner, infer its role solely from its executable name, or change product work.
Keep all original failures and pre-edit scripts in
`artifacts/engine-product/N08/studio-observer-faults-lmk4nr1h`.
