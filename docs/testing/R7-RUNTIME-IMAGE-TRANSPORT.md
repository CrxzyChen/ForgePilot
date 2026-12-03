# R7 runtime and package image transport

The real prop Copilot could inspect model observations but received only paths
from runtime/package capture tools. This prevented its own visual verification;
state hashes and the supervisor's screenshot review did not fill that gap.

## Implemented contract

- `runtime.capture_frame`, `runtime.read_observation`,
  `runtime.navigate_checkpoint` and `runtime.compare_player` retain their complete
  structured evidence and additionally return native MCP PNG image blocks.
- Runtime pixels validate observation identity and hash, resolve the real path
  inside the project, verify PNG signature and recheck bytes before transmission.
- `build.verify_package` and `build.read_verification` return the receipt-bound
  native-window screenshot. The existing bounded, no-links receipt/frame reader
  remains authoritative. Reading a verification never reruns the game.
- Base64 is not duplicated in text/structured metadata. No new authority, source
  mutation or arbitrary file-read tool is introduced.
- MCP default build/server version now comes from repository package metadata,
  not the historical `0.3.0-preview.1` literal. Explicit host override remains.

## Evidence

- `check-p30-agent-observation-bridge.ts` exited 0: actual bundled MCP images match
  runtime observation hashes for navigation, reads and Studio/Player comparison;
  metadata contains no duplicated image bytes. Server initialization version
  matches package.json. Existing input-log, replay and forbidden-handle tests pass.
- `check-p31-package-verification.ts` exited 0:
  `artifacts/p31-package-verification-KwSQ6A`. Native package pixels match the
  receipt hash; existing package/archive/receipt tamper checks remain in scope.
- Build, typecheck and lint pass. Required full check first found formatting and
  an explicit-any test type; both corrected. It then passed static/types/P14/build
  and stopped at the known sandbox P15 GPU startup failure, not a suite pass.
- Real prop Copilot retry `01a08f4a-d4a3-7fe1-8335-75c9653c552f` is in progress
  in the original conversation. Its task is actual pixel review and a rebuilt
  local package with the corrected version. Do not count it complete yet.

These are transport and version fixes, not aesthetic acceptance, exhaustive
rendering parity, independent-environment acceptance or public-release permission.

The real retry has rebuilt the ZIP with engineVersion `0.4.0-preview.1` and an
unchanged project revision. Supervisor verification matched ZIP SHA-256
`5e37709c9a4df3f480f896a9f9aa6ee163bdbe3eab7ce249188194e3d47066d2`.
The saved Studio/Player comparison images `d9f4d8546fdbddb903979f60.png` and
`f452b0c7a18f784b5cf3f710.png` were inspected and show the same framed lantern at
this checkpoint. Copilot's live turn is not yet terminal; retain that distinction
from the independently checked files and images. No new texture generation.

Terminal update: native turn completed normally with 35 activities. Copilot
directly inspected runtime and package pixels, corrected an initially misleading
small-image display after checking full-size encoded images, and recorded
`observation-comparison:5f3d8028376fe3580d926fd3` with identical full-size PNGs.
New receipt: `package-verification:c61569ebba91a43620840e0d0a8868321e6196420e2bb1b7450c14375dea2c3e`.
Nine files, startup and five native frames passed. The handle remains dark and
shell grain noticeable; no clean-machine/gameplay/full-phase acceptance is implied.
The old transport-gap proposal remains unapplied history, not silently deleted.
