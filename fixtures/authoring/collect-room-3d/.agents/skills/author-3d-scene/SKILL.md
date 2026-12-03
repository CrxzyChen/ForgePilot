---
name: author-3d-scene
description: Compose a 3D Scene with Transform3D, Camera3D, mesh, material, light, and collider Components.
---

# Author a 3D Scene

Inspect the selected runtime manifest and `component.types`, including each
component's `runtimeSupport`. A visible 3D Scene needs a primary Camera3D;
lighting, materials and resource bindings must match the installed backend.
Native `/7` initially supports cube meshes and opaque tint/roughness, without
light components. Its selected resource catalog binds meshes by declared resource
ID; editor resource registration or a source path alone does not admit a native
resource. Consult the shared scene skill's native contracts before adding other
rendering features. Use stable project IDs and references, never renderer handles.

Keep simulation independent from frame rate and viewport. Prefer Prefabs for repeated object graphs. Apply the inspected ChangeSet within existing task authorization and effective approval policy, then validate affected references and behavior with controls supported by the selected backend.

Resolve ray-pick results through `scene.object.pick` and stable object IDs. Apply viewport-equivalent edits with `scene.transform.move`, `scene.transform.rotate`, and `scene.transform.scale`; never persist renderer handles or guess object array positions.

The following shadow workflow requires runtime light/shadow support as well as
the authoring tool; it does not apply to the current native primitive renderer.

If advertised by the installed tool list, use `scene.light.shadow` with `{scene,objectId,componentId,shadow:{version:1,center:[x,y,z],radius:r,resolution:1024,bias:0.002}}` through the normal ChangeSet preview/approval flow. The component must be the first enabled directional light in scene order. Center/radius and bias use world meters; resolution is 256/512/1024/2048, radius 0.001–100000, bias 0–0.05. Fit the explicit volume to casters and receivers. Use `shadow:null` to remove it; do not pass renderer matrices or texture handles. Inspector uses this same command. Current Scene casting is limited to GLB drawables; unsupported geometry must be resolved, not silently ignored. Visually check affected shadows in the selected runtime, especially masked hair and thin clothing. Verify the corresponding Player when shared rendering behavior changes or standalone delivery is requested; local scene edits do not automatically require packaging. It is not AO, environment lighting, or a claim that character quality is complete.
