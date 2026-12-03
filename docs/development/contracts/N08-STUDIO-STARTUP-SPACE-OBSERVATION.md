# N08 startup space observation correction

Recorded after actual installed-runtime mechanism collection, before correction
of the checker. `N08/studio-startup-capacity/run-1OHE6D` retains three successful
actual arms and a failed comparison. Baseline main new_space peak is 50,593,792
bytes; development is 10,485,760 and desktop layout is 9,175,040. All original
96 × 32768 allocation work/checksums, renderer dump and normal exit checks pass.
Main heap_size_limit is identically 4,307,550,208 in the two startup-policy arms;
the representative Worker is 8,912,896 / 549,453,824 in all three arms.

The last checker assertion incorrectly equates observed main space_size peaks
across separate process lifetimes. The configured nursery policy and heap limit
do not promise identical physical page observations. Keep both measured values
and the existing relative decrease assertion, verify equal configured startup
flags and main heap limits, and do not invent an 8 MiB physical cap. This does
not change any adopted process/tree budget or acceptance workload.

Preserve the failed checker source as
`artifacts/engine-product/N08/startup-capacity-before-physical-equality.py` and
its complete original result. Re-evaluate these already completed raw captures
with an explicit supplemental receipt; no favorable runtime retry. New raw
entry/exit/failure tests and subsequent ordinary Studio journeys remain required.
