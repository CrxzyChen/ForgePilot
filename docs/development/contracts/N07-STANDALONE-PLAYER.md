# N07 standalone Player closure

Identity: `engine-standalone-player-closure/1`, frozen 2026-10-17.

Build a current neutral UI200/audio32 source through StudioGameBuildService into
a copied portable folder. Hide only the test-owned original source directory
after checking absolute containment. Launch the copied Release executable with
system-only PATH, isolated local app data and empty working directory. The
default package-discovery entry must work without a Node/Studio/AI child process.
No user network, firewall, audio endpoint or display setting is changed.

Run the same journey in ordinary mode (no tracing switches) and observer mode:
actual owned 96-DPI window, posted keyboard, UI click, complete UI pixels, SDK
save to a real isolated file, changed state, load restoring saved state, target
scene and return, default-endpoint tone output and normal close. Compare stable
state pixels and saved semantic values across modes; timing/session identities
need not match. The observer must not synthesize or replace gameplay input/state.

Require source/package/binary hashes, PID+birth ownership, actual resource
closure, bounded nontruncated observer receipts, balanced voice retirement and
endpoint loopback silence after close. Observe only owned window rectangles.
Preserve all failures. No test reduction or performance conclusion is made from
this shorter integration journey; earlier lifecycle load and budgets remain.

Network independence is bounded to a local executable/package with no external
service endpoint or runtime interpreter in its launch environment and no such
descendant. This is not firewall-isolated traffic certification. Loopback is
endpoint signal evidence, not human listening; N06-A2 remains deferred by the
user. Physical input latency, 192 DPI, another endpoint, memory and long-duration
qualification remain separate.

The first run passed. A later source-bound rerun exposed an observer race in
`run-zVXkv6`: Windows reported a present save path, then denied the immediate
read. The holder/cause of that denial was not measured; the writer explicitly
closes its temporary-file handle before rename. Preserve that failure and probe. Readiness is
now a successful read within the existing bounded wait, recording every missing
file/sharing denial; invalid JSON or contents still fail immediately. No save
implementation, deadline, workload or success assertion is relaxed.
