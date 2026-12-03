---
name: build-and-test-game
description: Validate Game SDK gameplay through supported Studio controls and compare a requested build with the native Player.
---

# Validate native gameplay

Use the shared runtime start, pause, resume, step_tick, advance_ticks, restart,
stop, input and read_trace commands. Inspect installed descriptors for exact
arguments. The native backend reports `game-runtime`, execution revision,
session/generation and Tick. `read_trace` can select component instance keys.
For automated state checks, inspect the installed `test.run` descriptor. If it
advertises `native-project-test/1`, read [references/project-tests.md](references/project-tests.md)
and author a versioned test. Older installed tools may not support this executor;
do not invoke legacy replay/test/debug commands as if they ran native code.

For engine capability diagnosis, inspect `capability.test.list` when available
and run the relevant fixed recipe with `capability.test.run`. These use isolated
engine fixtures; they do not validate the current game's behavior. Inspect the
returned scope and durable report. Missing repository recipes and incomplete
capability admission remain gaps even when one installed recipe passes.

For a local change, check the affected behavior and failure diagnostics. Use a
fixed seed for simulation checks and a reproducible input sequence when input
affects the result. Compare repeated restarts when determinism matters; use
bounded step batches and confirm exact state at the intended Tick. Empty input
frames preserve held actions, so send releases deliberately. A rendered frame
and a state assertion verify different things.

For window-control changes, read [references/window-input.md](references/window-input.md)
to select the affected host and distinguish dispatch checks from physical input
and latency evidence.

For requested standalone delivery, read
[references/standalone-delivery.md](references/standalone-delivery.md) for package
contracts and Player verification. Local source edits use the affected checks
above; packaging and launch verification belong to the requested delivery scope.

For save/load or scene-switch changes, read
[references/persistence-and-scenes.md](references/persistence-and-scenes.md)
and select the affected host and behavior. Component state is not a disk save;
Studio and Player formats are distinct. Use that reference's fresh-process check
when implementing or accepting cross-scene Player restoration.

When validating new engine capabilities, separate direct compiled-program tests
from a game authored through the selected project manifest. Engine physics tests
do not prove scene-component compilation, guest SDK access, complete solver saves
or a Studio/Player journey. Use the ordinary authoring path for the capability
being delivered and identify any unimplemented link explicitly.
For changes involving scene physics, commands, characters, physical Prefabs or
queries, read [references/physics.md](references/physics.md) and select the
affected checks. Physical observations are not restorable solver checkpoints.

Keep source revisions, runtime/tool versions and tested scope in evidence; include
package revisions when a package is tested. Reuse a previous result only when
these identities and its coverage still apply to the changed behavior.
Before accepting a report, confirm that its intended cases actually ran and
inspect failures and skips. A PASS label or zero exit code cannot substitute for
the required coverage. For cross-host or fresh-process claims, inspect the
existing host/process receipts and continuation artifacts; a named test alone
does not prove those paths ran. Apply this to the requested acceptance scope,
without expanding local checks into a full qualification run.
Failed initialization or unsupported
capability must remain visible; never remove the native manifest to make a check
pass. Continue authorized implementation and relevant fixes to the requested
outcome, using existing transaction, approval, audit and rollback contracts.
