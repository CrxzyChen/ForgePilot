# N08 capability field constraint discovery correction

Frozen before correction, 2026-10-17. Actual ordinary MCP control failure:
`artifacts/engine-functional/R17/P88-01-control-phase-baseline-v2/run-JNNHKe/result.json`.
The 2D journey passes; 3D discovery rejects the existing mesh LOD `constraints`
metadata. Mixed and full-coverage failures follow the interrupted 3D window.
The diagnostic remains incomplete, not a memory pass.

The existing native registry rules remain authoritative. Extend only the shared
authoring descriptor schema and TypeScript field type to describe its optional
constraint object: minimum, maximum, gpuFinite, positiveNormal, nonzeroVector,
opaqueColor, rgbaColor, enum and resourceCatalog. Reject unknown keys, null,
wrong scalar types and malformed bounded lists. Keep other descriptor fields
closed. This repairs an omitted metadata shape; it does not add SDK support,
change content defaults, relax runtime admission, or make authoring discovery
proof of runtime value enforcement. Runtime cross-field/type/UTF-8 validation
remains in engine-world's native_schema/value_constraints.rs.

Verify actual all-capability discovery, exact installed mesh LOD metadata,
negative metadata cases, the existing descriptor suite, and the unchanged
three-preset ordinary MCP workload. Preserve original failures and assertion
identities. Source/bundled entry validity is distinct from memory qualification.
