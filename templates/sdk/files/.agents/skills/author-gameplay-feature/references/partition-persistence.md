# Explicit partition persistence

Check the installed compiler, Runtime and host before selecting this capability.
The initial contract requires `game-project/10`, an explicit persistence mailbox,
and an admitted complete physical-save path. It adds no guest filesystem API.

`scripts/runtime.json` may select `persistence_regions`:

```json
{
  "version": "native-persistence-regions/1",
  "regions": [
    {"id":"region:town", "roots":["world:town"], "requires":["region:bridge"]},
    {"id":"region:bridge", "roots":["world:bridge"], "requires":[]}
  ]
}
```

There are 1–256 regions, at most 4096 unique declared roots in total, and at most 32
dependency IDs per region. Roots must exist in the source; dependencies must
exist, be unique and not self-referential. Dependency cycles are allowed because
this contract restores the entire generation atomically. A committed object uses
its nearest declared ancestor root; all its components and metadata have that
same owner. Nested roots override ancestors. New descendants follow the same
rule; deletion and reparenting enter the next complete save. Unassigned objects,
script state, input, RNG, pending events and the complete physics/navigation
checkpoint remain global. Remote economy is not suspended by partition saves.

Continue using `requestSave`, `requestLoad` and `takePersistenceResult`. The
ordinary native Studio/Player host writes a version 5 save root and immutable
slot-local `.pack` dependencies. Each region retains its own content hash and
range; unchanged ranges are reused. Changes append one pack, and the host compacts
when there would be more than 8 live packs or the total byte budget would be
exceeded. Keep the root **and its sibling `.SLOT.parts` directory**
together when manually copying a save. Unchanged partition payloads are reused;
the root binds every part to one committed Tick and source/layout revision.
Missing/corrupt/foreign parts reject the candidate before replacing the session.
Pending external requests from the old process are cancelled by existing policy.
Never edit hashes to bypass admission, partially merge regions from unrelated
saves or treat component-only rollback as solver/I/O rollback.

The existing 4 MiB host save budget covers the complete root and all dependencies,
not 4 MiB per part. The charge includes entire live packs, including unused
ranges; compaction cannot hide fragmentation from the budget. Reclamation occurs
under an OS slot lease. A deferred cleanup
receipt after successful publication does not mean the save was rolled back.
Other host envelopes are not interchangeable; diagnostic TypeScript storage can
carry the complete transfer but does not claim native slot dependency reuse.

This is persistence partitioning, not live authoritative-world paging. All
regions are required on restore; physics/navigation and source validation remain
complete. A schema selection does not prove device performance or stable 60 Hz.
