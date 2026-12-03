# Game UI

Check the installed loader and available `runtime.ui.*` commands before using
this contract. Source support in the engine repository does not upgrade an
installed Studio or Player.

For an installed Project10 with catalog5/document2, read [ui2.md](ui2.md).
Its source grammar and Player15/16 requirements are separate from the earlier
catalog/document contracts described below.

Where supported, the native manifest selects `ui: {version, source}` with
`native-ui-catalog/1`, `/2` or `/3`. The referenced JSON has the matching version and
`documents: [{id, source}]`; document sources use `native-ui-document/1`.
Paths are project-relative JSON paths. Catalog sources participate in project
revision checks; changed source requires reloading the game session.

Catalog `/2` and `/3` require a `bindings: [{node, action}]` array in each document.
Each node must identify a button, appear once in that document's bindings, and
target an input action declared as `number` in the native manifest.
Use `runtime.ui.documents` and `runtime.ui.open_document` to select a declared
document by semantic ID. Opening a source through `runtime.ui.open` is an
unbound preview and does not activate catalog gameplay bindings.

A bound activation queues one value-1 input event for the next unsent Tick.
Handle it through `context.inputEvents()`; do not treat it as a held button in
`readInput()`. The batch is available to each system and repeated reads do not
consume it. Preserve event order and handle queue-limit errors explicitly;
blind retries can duplicate activations.

Catalog `/3` additionally requires `entry` naming one declared document. Where
the installed Studio supports it, opening the running Game view automatically
mounts that document. `/1` and `/2` do not select a startup document. Author layouts
for the actual viewport size; a clipped button's invisible area is not hittable.
Verify the affected host's input ownership and lifecycle. Studio startup support
does not establish standalone Player delivery; a saved-document preview alone
is not evidence of game-window integration.

Where the installed Player includes the UI window adapter, `native-player/7`
single-scene bundles can mount the embedded entry document and route button
activations through the same input events. Verify real window output and input;
package admission alone is insufficient. With the multi-scene `/8` adapter,
scene replacement and save restoration mount the active scene's entry document,
clear old interaction state, and remove the UI when the target has none. Verify
this on the installed host. Guest-driven UI document changes require separate
SDK support; scene lifecycle support does not establish dynamic UI editing.

Where the installed compiler and Studio support `native-ui-catalog/4`, declare
`stateBindings: [{node,key:{object,component},maxTextBytes}]` on every catalog
document, alongside its button `bindings`. This requires native project /5–/8.
Create the referenced `ui:state` scene component with data
`{schemaVersion:'native-ui-state/1',text:'',visible:true,enabled:true}`; the compiler
installs its schema, so do not add a custom descriptor. Grant the system's normal
writer permission for that component, then use ordinary `writeField`/`writeBatch`
to update text, visible or enabled. State follows Tick commit, rollback and saves.

Reserve UTF-8 text bytes per node. Actual unbound source text plus all reservations
must fit 65536 bytes per document; shared state uses the smallest bound allowance.
Panel bindings reserve zero text bytes. Keep initial component and source text
within the allowance. Binding IDs and budgets belong in source, never mutable
component fields. Studio applies committed updates without rebuilding unchanged
UI nodes. Runtime UI patch tools cannot override bound state or change static text
in a state-bound document; edit components or source respectively.

Catalog /4 standalone delivery requires an installed exporter and Player that
support `native-ui-bundle/2` with the matching registry/3 bindings. The package
embeds exact UI source and bindings; the Player applies committed component
changes and rebuilds UI state on restoration. Older Players reject this version.
Verify the exported game and affected window interactions; a Studio preview or
package admission alone does not establish standalone visual or save acceptance.

Where available, `runtime.ui.patch({token,node,fields})` changes text, visibility
or enabled state in a transient Studio UI session and returns affected nodes and
focus. It does not edit source files, persist into game saves, or provide a guest
SDK. In a Studio host with the publication adapter, subscribed Game/document
views update automatically within that same owning runtime. `runtime.ui.current`
reads its current token without replacing the view. A separately launched MCP
server owns a different runtime unless an explicit session bridge is present;
a matching project directory does not establish access to the displayed session.

With the installed live-runtime bridge, Studio-launched MCP uses the authenticated
loopback connection to that Studio owner's native world. Compare `runtime.read_state`
session identity and `runtime.ui.current` token before manipulating displayed UI.
Unsupported live commands or a lost connection fail explicitly without creating a
local fallback world. Standalone MCP without this connection remains independent.
This bridge does not establish Player, guest UI SDK, or performance qualification.

Where available, call `runtime.connection.describe` to verify the owner before
controlling a displayed game. In connected mode, use the advertised native tool
schemas (currently 1–8 ticks per advance); unavailable live adapters are omitted.
Discovery alone does not prove connectivity. A failed connection diagnosis must
not be treated as permission to start a separate runtime or retry a mutation.
