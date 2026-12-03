# Game physics validation

Choose checks for the affected behavior or the capability being accepted; routine
gameplay tuning does not require the entire engine acceptance suite.

For initial scene physics selected through `/6`, `/7` or mixed `/8`, verify
source-derived body motion and protected components in the selected dimension.
Mixed `/8` selects at most one solver; a second dimensional presentation group
does not imply a second physics simulation.
When changing gameplay using installed `commandPhysics`, verify the affected
displacement and velocity/impulse behavior. Check transform-key write permission,
ordering, bounded rejection and discard on guest failure when changing command
admission or accepting that SDK contract. Admission alone does not prove solver execution; solver-phase
failure quarantines the session and does not establish full solver rollback.
For physical destruction changes, use installed `destroyPhysicsObject` on an
authored physical root with ordinary child objects. Verify component removal at
callback exit and collider absence after the engine phase, plus the affected
presentation. Check namespace, conflicts, budgets and failed-Tick recovery when
changing that admission/transaction contract. Physical children and runtime body
creation require separate support; deletion alone does not establish either.
For physical Prefab creation, select the installed catalog contract and use
ordinary prefab sources. Check affected birth/motion/destruction and presentation,
including creation from resources absent in the initial scene. When changing or
accepting the creation contract, check callback/solver visibility, capacity and
shared budgets, namespace isolation, ID reuse and guest-failure discard. A
component record or creation receipt alone does not prove a solver body or image.
When changing character movement, verify an authored kinematic capsule against
the relevant ground/wall/slope geometry. Compare actual positions with returned
corrections and check next-Tick grounded/sliding/collision results. Include idle
or jump contrasts when affected. Test mixed-intent rejection and the shared queue
budget when changing command admission or accepting that SDK contract; routine
gameplay tuning does not require repeating the entire engine acceptance suite.
Core character tests alone do not prove project or Player delivery.
For gameplay using `queryPhysicsSnapshot`, check the relevant hit geometry and
filters. Check bounded-result rejection and callback lifetime when changing the
query contract or accepting that capability; spatial broad-phase candidates do not
establish exact physical hits. Physical Player observation uses
`native-player-observation/2`, with component observations and an explicitly
unavailable checkpoint; successful observation does not establish physical saves.
