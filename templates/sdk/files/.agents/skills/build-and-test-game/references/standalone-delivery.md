# Validate native standalone delivery

Inspect both the package schema and `runtime.native.version`; they are separate
contracts. Determine the required format from the installed exporter and the
selected features, including resources, audio and scene catalogs. Check that the
target Player accepts that format and each compiled scene's format; do not copy
a package version from an older example or change its label to force acceptance.
Resource inclusion proves packaging, not decoding, playback or input delivery;
verify the host behavior required by the requested deliverable separately.

Verify the same input and state through the native Player. Observation accepts
ticks and inputs with Tick indices; it does not establish actual window input
delivery. Use the entrypoint's window checks when that behavior is affected.

Reuse builds and evidence only when source and package revisions, runtime/tool
versions and tested scope still cover the affected behavior. Build or launch
what the requested delivery needs; this workflow does not authorize publishing
or installation.
