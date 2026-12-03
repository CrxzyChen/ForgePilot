# ForgePilot Studio identity

The owner approved the F/anvil logo concept in this task. The cyan F, anvil base,
and forward cuts retain that design. The 512-unit SVG is the editable master;
the flat midnight background and cyan match the Studio theme. The concept PNG
is retained as a design reference, not used as a screenshot crop in the UI.

Run `node scripts/build-brand-icons.mjs` to regenerate the PNG, multi-size ICO,
and favicon copies; use `--check` to detect stale output. ICO sizes are
16, 24, 32, 48, 64, 128 and 256 pixels. Electron's window and renderer consume
local assets copied by the desktop build. Existing UI dimensions are preserved.

Concept generation: built-in ImageGen. Final prompt: retain the F/anvil silhouette
and ForgePilot Studio wording, remove glow and gradients, use flat midnight navy,
cyan and off-white. The production SVG regularizes the approved silhouette for
small icons; it is not a raster-to-vector conversion of the presentation text.
