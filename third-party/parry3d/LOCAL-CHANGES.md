# Local initial support-cast stall correction

Vendored from the Cargo.lock-verified crates.io parry3d0.31.1 archive.
UPSTREAM.json records the archive and every original file hash, plus the source
commit's Apache-2.0 license. Package identity and dependency versions are retained.
The Cargo registry cache is untouched.

`src/query/gjk/gjk.rs` retains the original algorithm and public return values.
A private status bit distinguishes an initial-simplex numerical stall from a
miss established with a genuine support plane. At that stall, the upstream
last-chance path clips against a simplex projection rather than a shape support
point; that plane can report separation on a physically approaching trajectory.

`src/query/shape_cast/shape_cast_support_map_support_map.rs` retries only that
failed initial stall once in the opposite shape's coordinate frame, with the
same geometry, target distance, relative velocity and finite time bound. The
rounded target margin is applied to the opposite support map, producing the
same rounded Minkowski difference. Local witnesses and normals are swapped
back by the existing ShapeCastHit helper. Existing hits and proven misses do
not retry. There is no recursive retry, heap allocation, solver checkpoint,
world scan, changed character configuration or game-specific branch. At most
two bounded GJK casts replace one for this failure path.

Engine regressions retain the observed seven surface positions and all32
character positions, assert real controller climb/collision results, and check
separating motion and finite cast horizons. Full SDK/Player and performance
qualification are tracked by R14 receipts, not established by this patch note.
