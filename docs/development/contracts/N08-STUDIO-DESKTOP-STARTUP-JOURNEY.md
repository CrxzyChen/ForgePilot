# N08 default desktop startup journey

Frozen before the new journey. This supplements N08-STUDIO-STARTUP-CAPACITY;
it does not change memory budgets or admit a release.

Use the existing release bootstrap with no development switch and no entry
argument. Its fixed sibling Electron runtime loads `resources/app/package.json`
and an observer entry which imports the unchanged current Studio main bundle.
Keep `app.isPackaged` true. Copy the frozen candidate resources into an isolated
artifact layout, using the production `prepareStudioBootstrap` helper. Map its
already-built native binaries into `resources/app/bin`, the actual packaged
lookup. Do not execute packaging, install, publish, or replace an active client.

The existing observer host's development-only UI gate is unavailable in packaged
mode. The addressed test specialization must instead use the existing ordinary
`AIGAME_STUDIO_OPEN_PROJECT` entry and remove `AIGAME_STUDIO_ROOT`, exercising
the packaged `process.resourcesPath/app` fallback. No product gate or forged
`app.isPackaged` value is allowed. The test window is made non-focusable through
its actual BrowserWindow API to avoid activating over the user's client.

The candidate does not contain a Codex vendor distribution. Retain the ordinary
missing-sidecar error; do not replace it with a mock or claim Copilot acceptance.
This test covers the native default startup, Studio project/render/audio/resource
journey, not AI integration, release completeness, or numeric memory acceptance.
Require the original three complete lifetimes, 360 changing captures, six exact
pixel comparisons, audio/resource retirement, bootstrap parent identity, actual
runtime executable, packaged state and native normal exit. All original failures
and source/binary bindings remain recorded. No favorable retry without a specific
correction. Native-root 100 ms numeric collection remains a separate obligation.
