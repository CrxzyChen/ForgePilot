# Local wgpu-hal changes

This is the crates.io `wgpu-hal 30.0.1` package, verified against the existing
Cargo.lock checksum. `UPSTREAM.json` records every original archive file hash
and size, the upstream base commit, and the exact backported patch. Both original
licenses and all package files are preserved. No global Cargo cache is modified.

## Windows Vulkan acquire fence backport

In `src/vulkan/swapchain/native.rs`, the extra Windows acquire fence
is created only for `Fifo` and `FifoRelaxed`. This is the exact production change
from gfx-rs/wgpu PR #10714, merged on 2026-11-06 as
`46176d45b1ed218e9c0d753dbf4c2ee708099edd`:
https://github.com/gfx-rs/wgpu/commit/46176d45b1ed218e9c0d753dbf4c2ee708099edd

The fence was introduced to correct FIFO pacing with Windows Vulkan/DXGI
presentation. Applying it to `Immediate` and `Mailbox` also introduces an
unnecessary acquisition wait; the merged upstream fix limits its creation to
the modes that need that pacing workaround. FIFO behavior, prior-submission
semaphore-reuse protection, image acquisition, fence wait/reset, error handling,
and non-Windows behavior remain unchanged. This backport does not change image
quality, frame-latency configuration, shader compilation, or GPU work budgets.
It does not add a vendor exception, environment override, or warm-up path.

The original package version, manifest, dependencies, and features are unchanged.
Only this package is selected through the workspace's standard crates.io patch;
other wgpu crates remain at their existing locked versions. This is a local
backport, not a newly published upstream release. Its runtime benefit must be
established by this project's ordinary Player/Studio comparisons; upstream
reports are not local performance evidence.

Removal: once a compatible published `wgpu-hal` release contains this merged
change, compare the released implementation and dependency requirements, run the
same affected ordinary-path/quality/lifecycle checks, then remove the workspace
patch and this vendor copy together. Do not retain two alternative implementations
or carry this override after an equivalent released dependency is adopted.

## GLES vertex array lifetime

`src/gles/command.rs` tracks active vertex attribute locations when the adapter
has separate vertex binding layouts (OpenGL ES 3.1, desktop OpenGL 4.3 or the
corresponding extension). Vertex array enables persist on the shared VAO across
program changes. The encoder disables locations absent from the new pipeline
before binding its attributes, and the existing end-of-pass cleanup now sees
the current layout. This matters when a skinned mesh gives way to a sprite,
HUD or a static mesh with fewer inputs and smaller vertex buffers.

The location transition test covers sparse layouts, overlapping locations,
identical layouts, empty layouts and reuse. The source hash of this local
change is recorded separately from the merged Vulkan backport in `UPSTREAM.json`.
When updating the upstream package, compare both changes independently and
repeat the GLES skinned-mesh, static-geometry and HUD draw sequence.
