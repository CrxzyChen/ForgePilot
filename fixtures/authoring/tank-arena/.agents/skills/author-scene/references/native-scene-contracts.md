# Native scene contract notes

These versioned examples help interpret an existing native scene. The installed
manifest and runtime discovery remain authoritative; do not upgrade a project
merely to match an example.

Native projects using manifest /3 or /4 require flat, enabled,
visible objects; explicit `game-project/5` supports object hierarchy and inherited
enabled/visible state and component enabled flags. Check the installed
native contract for supported rendering and camera transforms; do not infer
support for additional component types from authoring-tool acceptance.
Manifest /6 retains /5 object semantics and explicitly adds spatial snapshots;
this does not establish physics or 3D rendering support. Explicit /7 can select
3D transforms, spatial bounds, Camera3D, cube Mesh3D and opaque Material
tint/roughness. Check installed discovery for the selected scene and components;
resource meshes require an installed resource-catalog adapter: explicit /7 may
declare `resource_catalog` with `native-resource-catalog/1` OBJ/GLB entries,
stable mesh IDs, project-relative paths and content hashes. Bind Mesh3D by the
declared resource ID; a path or editor asset alone is not runtime admission.
This does not imply texture overrides, lights or other primitives. For newer
versions, consult their installed contract instead of
extrapolating these examples.
