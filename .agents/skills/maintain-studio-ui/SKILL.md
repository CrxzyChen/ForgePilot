---
name: maintain-studio-ui
description: Preserve and extend the AI Game Studio desktop interface when changing its Electron renderer, project manager, Workbench, panels, dialogs, menus, or visual interaction states. Do not use this skill to impose the Studio shell style on a game's own HUD or art direction.
---

# Maintain Studio UI

1. Read the relevant sections of
   [`docs/design/STUDIO-UI-SYSTEM.md`](../../../docs/design/STUDIO-UI-SYSTEM.md).
   Review the whole contract when establishing the baseline or changing the
   global visual language; a local edit need not reload unrelated sections.
2. Inspect the existing component and its neighboring patterns. Reuse the
   established tokens, typography, density, borders, states, and layout grammar;
   do not introduce a second visual language for one feature.
3. Keep visual constants in CSS. Inline style is allowed only for genuinely
   dynamic geometry or data values. A new global token requires an explicit
   design-system decision and an update to the contract check.
4. For affected components, preserve the applicable normal, hover,
   active/selected, focus-visible, disabled, loading, empty, error and destructive
   states. Add missing states when the changed interaction needs them; a local
   edit does not require redesigning unrelated states or components. Use the
   established control styles instead of Chromium's native form appearance.
5. Validate the affected behavior with a targeted style, geometry, interaction
   or visual check. Add a regression assertion for meaningful behavior or an
   invariant; cosmetic changes do not require new test infrastructure.
6. Inspect affected layout and interaction in the running Electron preview.
   Check minimum size when resizing or overflow is affected, and 150% scale
   when scaling or density is affected. Choose visual, computed-style, geometry
   or interaction evidence to match the change; not every edit needs all four.
7. Follow the root AGENTS fast-iteration policy. Use `npm run check:studio-ui-contract`
   for shared design invariants and the Electron gate when affected behavior needs it;
   do not automatically run the full suite or package. Reuse the running preview;
   reuse evidence only when its source revision, runtime/tool version and scope
   still cover the affected behavior. Update roadmap only for verified delivery work.

Game-facing UI remains project-specific. For a game's HUD, menus, sprites, or
art assets, follow that game's `AGENTS.md` and art-direction Skill instead.
