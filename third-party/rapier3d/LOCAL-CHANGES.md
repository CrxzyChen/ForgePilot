# Local Rapier state-release fixes

Vendored from the Cargo.lock-verified crates.io 0.36.0 archive. UPSTREAM.json
records all original package hashes; package identity and dependency versions
are preserved. The matching source commit LICENSE is included (Apache-2.0):
https://raw.githubusercontent.com/dimforge/rapier/b716d375efc0201003f0cd9ef7168eee0b62c177/LICENSE

`src/geometry/narrow_phase/pair_management.rs`: before collider node removal,
release color bits for its adjacent contact pairs using the existing helper.
The existing direct pair removal path already releases these bits; node removal
previously discarded pair data without doing so, retaining phantom color owners.
This is O(affected degree), with no global scan, recooking, tolerance change or
save-time repair. Engine tests cover 160 removal/recreation cycles in 2D/3D.
No registry cache is modified. This is a local patch, not an upstream release.

`src/geometry/broad_phase_bvh/update.rs`: capture removed collider adjacency
before new pairs overwrite a reused coarena slot. The original ordering left
old-generation pair-map entries unreachable by cleanup, accumulating one stale
pair per remove/reinsert cycle. This moves the existing collection block;
stale-pair removal and event ordering stay in their original phase, with no
whole-map scan. Regression alternates single/both-body replacement over 160
cycles per dimension and requires one live pair and exact reciprocal adjacency.

`src/dynamics/island_manager/{persistent,local_split}.rs`: saturate pending
constraint-removal increments and island-merge addition. This count is only a
pending-work predicate (> 0), reset after splitting; wrapping would lose work
and debug builds panicked at u32::MAX. No new scan or public state is added.
The separate sleep-scan cooldown arithmetic is not changed by this patch.

`src/dynamics/island_manager/{persistent,global_split}.rs`: rebase the sleep
clock at u32::MAX-16 before increment or split-deadline creation. Subtract the
old stamp from island deadlines with saturation and reset skipped sleep-scan
workspace stamps. This preserves remaining cooldown durations and expiry; the
O(slot capacity + scratch) rebase occurs once per ~2^32 scans in ordinary use.
It prevents both deadline overflow and zero-stamp collisions after wrap.
