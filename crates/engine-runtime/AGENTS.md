# runtime framework boundary

Compose ordered ticks, commit/failure isolation, checkpoints, sessions and existing backend SDK adapters. game-runtime is a thin process adapter; Player uses this same library. Preserve failed-session rules and specific rollback scope.

Follow the root agent contract and [framework workflow](../../docs/ENGINE-FRAMEWORK-WORKFLOW.md). R10 remains a historical FRAMEWORK_ONLY round. The owner cancelled unfinished R11–R18 advancement on 2026-10-17. Follow the sole active engine-product-development/1 plan in docs/development/ENGINE-PLAN.json; do not resume the old Goal or its task chain. Reuse existing code and freeze changed contracts before implementation. Preserve original test identities and assertions; qualify functionality and performance with current evidence. No retired-path forwarding sources.

Targeted check: `npm run check:r10:architecture:composition`. Real source guard: `npm run check:r10:architecture:guard`. For Rust behavior changes, refresh `npm run check:r10:architecture:rust-regression` first. Record original failures/ignored cases explicitly; a source identity or ignored case is not a pass.
