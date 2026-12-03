# Local navigation adapter changes

Upstream `recastnavigation-rs` 0.1.0, MPL-2.0. The included C++ backend retains
its Zlib notice. `UPSTREAM.json` records original file hashes and provenance.
Only build-required source and notices are vendored; demos/assets/tests omitted.

- `Cargo.toml`: isolated dependency workspace, no package identity change.
- `src/detour/query.rs`: reject node pools outside 4..65535 before native
  allocation; the upstream one-node probe crashed on Windows (0xC0000005).
  Add status-preserving query methods. They return detail flags and actual
  iteration/output counts together, including incomplete work. Validate bounded
  sliced iteration requests before converting to the native integer.
- `src/detour/base.rs`: expose status-bit predicates without changing the old
  `to_result` behavior. Callers of new methods must check detail flags before
  accepting a complete route.
  Correct the integer bounds helper's array lengths from 2 to 3: its existing
  implementation reads all three axes, which was an unconditional out-of-bounds
  access and prevents compiling the vendored path dependency without capped lints.

- `src/utils.h` (N13-03): select the ABI layout by the value of
  `IS_ARCH_64`, not its presence. The build defines it as either 0 or 1;
  `#ifdef` incorrectly selected 64-bit sizes on wasm32. All existing C++
  size assertions and Rust layout assertions are retained unchanged.

No algorithm, floating-point tolerance or solver source has been changed.
Engine wrappers must keep mesh/filter lifetimes stable, validate all source
geometry and buffer bounds, and keep backend handles private. The additional
methods do not make arbitrary raw-pointer usage safe or certify navigation.
