# N13-02 explicit mobile canvas contract

Status: implemented and verified for the recorded Android/iOS Simulator subset. Desktop regression and all-owner retirement passed; iOS system audio interruption and physical qualification remain unaccepted. This extends
N13-02 after the observed iOS Simulator `RENDER_CUBE_ARRAY_UNSUPPORTED` failure;
it does not alter `rendering-features/1`, its original assertions, or that failure.

Projects opt in through `renderingFeatures` with version `rendering-mobile2d/1`,
tier `mobile2d`, fallback `reject`, and both effects `off`. There is no automatic
fallback from the desktop contract and no target-name-based capability override.
The same contract can execute on any admitted graphics backend.

- Application/compiler admit one project-wide request across all scenes. They
  reject 3D render components/effects before execution. Rendering also rejects
  3D draw items before resource preparation, covering dynamic input.
- Rendering owns selection, canvas pipelines, detached draw state, glyph atlas,
  GPU uploads, surface/device generation and retirement. The existing 2D/UI/text
  preparation, ordering and draw executor remain shared; no alternate Runtime,
  Text implementation or CPU glyph renderer is introduced.
- Platform reports actual adapter/format limits and owns native surfaces/device
  creation. It neither selects quality nor fabricates missing cube-array support.
- Presentation retains UI layout, semantic input and detached view composition;
  Text retains fonts, shaping and CPU glyph caches. Neither owns GPU handles.

The admitted image is ordinary 2D primitives/sprites plus UI and text. The initial
bound is 4096 pixels per edge and 8,388,608 pixels per view, with existing bounded
resource/upload/glyph budgets. It retains the existing four-sample painter and
requires actual depth render/MSAA support.
The shared canvas shaders request three inter-stage variables (color, UV and glyph bounds).
Rendering supplies explicit device limits; Platform forwards them to the actual
adapter validator. Desktop profiles retain their original default limits.
Unsupported formats, excessive extents,
3D meshes/materials, lighting, shadows, probes, water, weather, exposure and spatial
effects fail explicitly. They are never silently dropped. HDR/cube-array/3D effect
pipelines are not constructed for this selection. Loss/recreation retains the
exact admitted request and CPU resource leases, and retires old GPU generations.

Acceptance requires positive and negative admission tests, unchanged desktop
assertions, ordinary desktop Player/Studio, and real simulator presentation,
touch, IME, rotation, background/resume, audio interruption and storage lifecycle.
The earlier desktop-profile simulator failures remain evidence. Emulator success
does not qualify physical devices, final signing/distribution, or performance.

Final evidence: `artifacts/engine-product/N13/mobile-final-evidence-01.json`. Canvas retirement has no 3D quality target; its observation returns `None` and the actual-GPU regression asserts this before and after retirement. Ordinary desktop quality targets are unchanged.
