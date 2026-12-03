# Application boundary

Application assembles the sole Runtime with admitted source and Presentation.
`ExecutionOwner` preserves commit/delta/output ordering; it never imports World,
QuickJS, a concrete platform driver, windows or GPU implementation types.
`GameSession` owns lifecycle control, bounded receipts and one replacement owner.
Do not put live execution, render scenes, mixers or per-Tick payload forwarding in it.

Hosts select Storage Context and optional diagnostic clocks/selection. Keep these
capabilities statically typed where they touch execution; do not add per-Tick
allocation, serialization, full-world copying, virtual dispatch or another runtime.
Resource retirement remains with each domain; always attempt remaining retirement
and worker join after a prior failure, preserving the first error.

Original test oracles may inspect private state through the `inspection` feature;
ordinary builds must not enable it. Preserve test target multiplicity, assertions,
ignored reasons and existing failures. Run layer checks and ordinary dual-host
paths for boundary migrations, and synchronize the sole ENGINE-PLAN.
