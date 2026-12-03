# N08 bounded UI backend read allocation

Frozen before implementation, 2026-10-17. The ordinary Studio three-lifetime
diagnostic `N08/studio-main-allocation-rate/run-FXGW9I` passes all original
UI200/audio32 work, 360 captures, six static pixel pairs and retirement checks.
Inclusive allocation attribution estimates 14,434,836 bytes under
`nativeUiBackendIdentityAsyncV2`, primarily FileHandle promise read wrappers.
The profile retains 341,228 bytes with missing sample-tree nodes explicitly.
This is allocation traffic, not retained memory or qualification. The preceding
whole-tree matrix still fails and remains authoritative failure evidence.

Replace only the per-chunk FileHandle promise read wrappers with one callback
read pump and one completion promise per file. Keep the privately owned
FileHandle open through completion and close it in the existing finally block.
Only this function owns that handle; one asynchronous read is in flight. Reuse
one 64 KiB scratch buffer and one callback per file. Hash the complete scratch
directly on full reads; use a bounded view on partial reads. No content cache,
metadata shortcut, larger chunk, synchronous live I/O, worker or protocol change.

Preserve full actual-byte SHA-256 identity, ordered installed paths, 512 MiB
resource cap, file kind checks, short-read handling and one sentinel byte beyond
the observed length. Keep assertCurrent calls before/after each awaited read,
exact cancellation errors, missing/I/O failure mapping and close-on-all-paths.
Synchronous compiler identity and session before/after identity checks remain.
Cancellation does not cancel the underlying OS read; retirement joins it and
closes its descriptor before returning, as before.

Snapshot the exact prior source. Compare identities and check counts over empty,
boundary, partial and multi-chunk files; exercise cancellation at each reachable
checkpoint, growth, truncation, same-length changes, missing resources and read
failures, with observable descriptor retirement. Run the existing N02 admission
scheduling check unchanged. A fixed separate-process allocation diagnostic
compares identical full-content work, with no forced GC or timing qualification.
Then rebuild and run the ordinary Studio lifecycle before any memory acceptance.
