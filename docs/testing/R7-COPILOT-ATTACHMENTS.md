# Copilot attachment entry points

The Composer now offers **添加附件** (multi-file picker), file drop, and image
clipboard paste. **引用当前文件** remains separate. Selected images show local
blob thumbnails; other files are explicitly labeled file references. A chip
removes the selection, not the stored local copy. Adding does not start a turn
or send content to an external service. Sending still uses the existing model
modality, image snapshot/hash and total-image-size checks.

The main-process import handler checks the expected active project and writes
only explicit bytes to a generated unique filename under
`.aigame/local/copilot-attachments/`. It accepts no destination path, refuses
linked directories, checks encoded/decoded bounds and image signatures, and
never overwrites an existing file. Per-file limit is 16 MiB, selection limit 16;
the existing send path enforces 20 MiB total image content. Ordinary file content
is not automatically placed in the multimodal request: its project-local path is
a reference that project tools can read. Local copies are not game resources or
automatically published assets.

UI imports acknowledge busy state, disable duplicate additions and sending,
retain successfully added files if a later import fails, and show actionable
errors. Plain text paste remains normal text input. Blob URLs are released on
removal/unmount. Project switching prevents stale results entering a new editor.
The Composer is height-bounded; expanded Goal/Plan retains a readable minimum.

Evidence:

- `scripts/check-copilot-attachment-import.ts`: `copilot-attachment-OMnpiM`,
  exact image bytes through production input preparation, unique names, path
  sanitization, bad image/base64/size and junction rejection.
- `scripts/check-copilot-attachments-ui.ts`: `copilot-attachments-ui-RNd8XZ`,
  real Electron component using a mock import boundary; picker activation,
  selection/drop/paste, thumbnail/removal/error and 100%/150% geometry pass.
  This is not an end-to-end external Codex upload test or OS chooser automation.
- Studio UI contract and TypeScript pass; Electron build generated.
- Full `npm run check` stops at repository-wide formatting differences (264
  files at this run). Unrelated source was not reformatted. No full-green claim.

The isolated screenshot uses a one-pixel white synthetic image, not the private
character reference. Visual review: compact attachment controls remain inside
the Composer, tokens unchanged, no horizontal overflow. Whole-Workbench gate is
also required; first run caught squeezed progress disclosure and prompted the
bounded Composer / expanded-card correction.

After that correction the real P15 Workbench gate passed, including 150% scale,
minimum viewport, Goal/Plan expansion and draft/review interactions. Its progress
evidence is `artifacts/p32-plan-status-ui-yOPY5X`. Scoped visual rubric: hierarchy
2, surface discipline 2, typography 2, states 2, rendered finish 1 (9/10); the
isolated attachment screenshot is not a full external-upload journey.
