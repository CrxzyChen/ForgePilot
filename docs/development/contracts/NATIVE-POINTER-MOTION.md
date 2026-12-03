# Native window pointer motion

The ordinary Studio preview and standalone Player share the window adapter and
interaction owner. This is a host binding extension, not a new guest API or a
headless device dependency. The installed Game SDK remains `game-sdk/2`.

Declare number actions in `scripts/runtime.json` and bind them to `MouseDeltaX`
and `MouseDeltaY` in `input/actions.json`. Each value is displacement divided by
the full client width or height. Right/down are positive. Consume and sum these
ordered events once from `ctx.inputEvents` in the fixed update. `ctx.readInput`
retains the last value and must not be used as a continuous pointer velocity.

The interaction owner keeps the previous normalized position. First samples,
focus loss, cursor exit/entry, resize, world-context replacement and termination
reset this baseline. Invalid/outside-window positions and blocked lifecycle
states also reset it. No release or held-state resampling is generated for a
motion event. The two nonzero axes use the existing atomic action admission,
bounded queue, sequence receipt and rejection audit; they cannot be partially
admitted or overtake a cancellation fence. A rejected movement is dropped.

This contract uses a visible, bounded client pointer. It does not provide raw
relative input, cursor locking/warping or unbounded FPS camera rotation. UI hit
testing keeps its existing position/activation path. Games choose camera
sensitivity and when to consume motion; no game camera state belongs to the host.

Checks: `cargo test -p ai-game-interaction pointer_ --locked` covers ordering,
non-held delivery, boundary resets, type rejection and atomic capacity rejection.
Ordinary window delivery remains a separate required integration check; unit
tests do not establish input latency, visual quality or stable 60 Hz.

## Scene taps and horizontal swipes

The native Player and ordinary Studio play window recognize these optional
bindings from primary touch or the left mouse button. A visible UI control
gets first use of the contact. A project opts in through its existing input
map and declared scalar actions.

| Physical binding | Action type | Value |
| --- | --- | --- |
| `TouchTapX` | number | Horizontal displacement from screen center in half viewport heights, positive to the right |
| `TouchTapY` | number | Vertical displacement from screen center in half viewport heights, positive upwards |
| `TouchTap` | number or boolean | One press and release when the contact ends as a tap |
| `TouchSwipeLeft`, `TouchSwipeRight` | number or boolean | One press and release in the direction the contact travelled |

On a tap the interaction owner submits a single ordered batch containing X, Y,
press, release, X reset, Y reset. A fixed update can visit `ctx.inputEvents()`
in sequence, cache both coordinates, and resolve the scene target on the press.
The origin is a valid tap. The signed X value includes the viewport aspect
ratio. On a 1200 × 600 surface a touch at (1050, 300) delivers (1.5, 0).
The game owns camera interpretation, navigation and actions on arrival.

A movement exceeding 2.5% of the shorter viewport dimension disarms the tap
for the rest of the contact, including when the finger returns to its origin.
On release a horizontal displacement of at least 10% of that dimension and
1.45 times the vertical displacement delivers one swipe. Focus loss, viewport
resize, touch cancellation and additional simultaneous fingers disarm the
pending gesture. A full input queue rejects the whole batch.

## Virtual stick, HUD buttons and camera drag

Declare the following bindings in the project's ordinary input map to opt into
multi-contact controls in Studio preview and native Player.

| Physical binding | Action type | Game input |
| --- | --- | --- |
| `TouchStickZone` | boolean or number | Bind the same action to a HUD button. Its presented bounds define the active stick region. |
| `TouchStickX`, `TouchStickY` | number | Held axes from −1 to 1, right and forward positive. Read with `ctx.readInput` each fixed update. |
| `TouchLookX`, `TouchLookY` | number | Ordered drag distances in full viewport heights, right and down positive. Sum the values in `ctx.inputEvents()` once per fixed update. |

On contact start, the top enabled and visible button at the touch position
claims the finger. A stick button uses the center and half the shorter side of
its displayed rectangle. The displacement is clamped to a unit circle. Styled
HUDs may place a centered image directly under the stick button in the document
tree. Its first direct image child moves with the finger and recenters on release.

A finger starting on open space controls camera motion until lift. A third
finger can operate another HUD button through its normal matching press and
release while movement and camera drag continue. Moving an existing contact
across another control preserves its original role. One contact is captured
per role. Contacts outside those roles receive no implicit promotion. In a
desktop preview, left-button dragging operates one role at a time.

Focus loss, viewport changes and world replacement retire captures. The
ordinary Player resamples device input on restore. A saved movement axis
returns to neutral when its contact has ended. Projects using the tap/swipe
mapping alone retain the primary-contact behavior specified above. Choosing
the multi-contact bindings assigns the surface to this control scheme.
