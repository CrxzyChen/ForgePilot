//! Per-frame borrowed draw selection. Visibility cache lives on versioned
//! mesh instance rows; auxiliary passes retain candidates outside the main view.
use super::{MeshDraw, OrderedDraw, preparation::Gpu};
use crate::{gpu_wgpu::drawing::Scene3DUniform, visual::draw::RenderItem};
use glam::Mat4;
pub struct Selected<'a> {
    pub ordered: Vec<OrderedDraw<'a>>,
    pub meshes: Vec<MeshDraw<'a>>,
}
pub struct Inputs<'a, 'work> {
    pub resources: &'a crate::render_resources::RenderResources,
    pub mesh_instances: &'a crate::native_mesh_instances::Instances,
    pub primitive_instances: &'work mut crate::native_primitive_instances::Instances,
    pub visibility_work: &'work mut crate::visibility::Work,
    pub trace: Option<&'work mut crate::frame_upload_events::Capture>,
    pub primitive_budget: Result<u64, String>,
}
pub fn collect<'a>(
    input: Inputs<'a, '_>,
    gpu: &Gpu<'_>,
    items: &'a [RenderItem],
    scene3d: Scene3DUniform,
    ready: impl FnOnce(&mut Selected<'a>) -> Result<(), String>,
) -> Result<Selected<'a>, String> {
    // Expand per primitive: sorting whole imported objects breaks layered garments.
    // Centers are derived GPU data, never exposed as authoring identities.
    let collect_span = crate::render_timeline::scope("command.collect-passes");
    let mut ordered = Vec::new();
    let mut scene_meshes = Vec::new();
    #[cfg(target_os = "android")]
    let footprint = super::super::ground_visibility::Footprint::new(Mat4::from_cols_array_2d(&scene3d.view_projection));
    let mut has_blend = false;
    let mut saw_overlay = false;
    let mut overlay_before_mesh = false;
    for (item_slot, item) in items.iter().enumerate() {
        if matches!(item, RenderItem::MeshResource(_)) {
            continue;
        }
        if let RenderItem::Mesh3D(mesh) = item {
            overlay_before_mesh |= saw_overlay;
            let imported = mesh
                .project_path
                .as_ref()
                .map(|_| {
                    input
                        .resources
                        .gpu
                        .mesh_cache
                        .get(&mesh.cache_key)
                        .ok_or_else(|| format!("mesh cache entry missing: {}", mesh.cache_key))
                })
                .transpose()?;
            let lookup = crate::render_timeline::sum_scope("command.instance-lookup");
            let instances = input.mesh_instances.prepared_parts(item_slot, mesh)?;
            drop(lookup);
            for index in 0..imported.map_or(1, |model| model.parts.len()) {
                let part = imported.map(|model| &model.parts[index]);
                let blend = mesh.sprite_surface.is_some()
                    || (mesh.material.is_none() && part.is_some_and(|p| p.alpha_blend));
                let instance = instances.get(index)?;
                // Auxiliary passes use one physical object throughout the colour handoff.
                if mesh.lod_coverage == 0 || mesh.lod_coverage > 32 || mesh.lod_coverage <= -32 {
                    scene_meshes.push((mesh.as_ref(), index, imported, instance));
                }
                input.visibility_work.main_candidates += 1;
                let outline = instance.gpu.outline[0].max(0.);
                let visible_cost = crate::render_timeline::sum_scope("main.visibility");
                let band = instance.gpu.outline;
                let projected = band[0] < 0. && band[1] < 0.;
                if band[0] < 0. && let Some(part) = part {
                    let model = Mat4::from_cols_array_2d(&instance.gpu.model);
                    let a = glam::Vec3::from_array(part.static_bounds[0]);
                    let b = glam::Vec3::from_array(part.static_bounds[1]);
                    let half = (b-a)*0.5;
                    let center = model.transform_point3((a+b)*0.5);
                    let extent = model.x_axis.truncate().abs()*half.x + model.y_axis.truncate().abs()*half.y
                        + model.z_axis.truncate().abs()*half.z;
                    #[cfg(target_os = "android")]
                    if projected && mesh.animation.is_none() {
                        let height = part.max_blade_height * model.y_axis.truncate().length();
                        let factor = instance.gpu.material_factors[0];
                        // Conservative horizontal reach of blade-wind.wgsl and mobile foot contact.
                        let sway = if factor >= 0. { 0. } else if factor >= -2. { -factor * height * height }
                            else if factor < -4. { (4. * (-factor-4.) + 1.5) * height }
                            else { 4. * (-factor-2.) * height };
                        // Projected Y includes the instance's own world offset. Query
                        // all possible surveyed heights before discarding behind a plane.
                        // A material replacement might provide a different data texture.
                        if mesh.texture_cache_key.is_none()
                            && sway.is_finite()
                            && let Some(survey)=part.geometry.survey.as_deref()
                            && let Some([low,high])=survey.range(
                                [center.x-extent.x,center.z-extent.z], [center.x+extent.x,center.z+extent.z])
                        {
                            let tilt=if factor< -4. {4.*(-factor-4.)} else {4.*(-factor-2.).max(0.)};
                            let vertical=if factor>=0. {0.} else if factor>= -2. {
                                0.19*factor*factor*height*height
                            } else {(0.33*tilt*tilt+1.)*height};
                            if vertical.is_finite() {
                                let pad=glam::Vec3::new(sway,vertical,sway)+glam::Vec3::splat(0.08);
                                let bounds=[(center-extent-pad+glam::Vec3::Y*low).to_array(),
                                            (center+extent+pad+glam::Vec3::Y*high).to_array()];
                                if !crate::visibility::visible(bounds,Mat4::from_cols_array_2d(&scene3d.view_projection),0.)? {
                                    input.visibility_work.main_culled+=1;
                                    continue;
                                }
                            }
                        }
                        if sway.is_finite() && !footprint.visible(glam::Vec2::new(center.x, center.z),
                            glam::Vec2::new(extent.x, extent.z) + sway + 0.05) {
                            input.visibility_work.main_culled += 1;
                            continue;
                        }
                    }
                    let radius = extent.length() + 3.;
                    let mut delta = center-glam::Vec4::from_array(scene3d.camera_position).truncate();
                    if projected { delta.y = 0.; }
                    let distance = delta.length();
                    if (band[3] > 0. && distance-radius >= band[3]) || distance+radius < -1.-band[0] {
                        input.visibility_work.main_culled += 1;
                        continue;
                    }
                }
                let (visible, reused) = if projected { (true, false) } else { instance.visibility.mesh(
                    false,
                    mesh.as_ref(),
                    part,
                    Mat4::from_cols_array_2d(&scene3d.view_projection),
                    outline,
                )? };
                drop(visible_cost);
                input.visibility_work.main_cache_hits += u64::from(reused);
                if !visible {
                    input.visibility_work.main_culled += 1;
                    continue;
                }
                has_blend |= blend;
                let depth = if blend {
                    let _depth = crate::render_timeline::sum_scope("main.depth-order");
                    let center = part.map_or([0.; 3], |p| p.sort_center);
                    crate::selection::blend_depth(&scene3d.view_projection, &mesh.gpu.model, center)
                } else {
                    0.
                };
                ordered.push((
                    item,
                    index,
                    if blend { 1 } else { 0 },
                    depth,
                    item_slot,
                    Some((instance, imported)),
                ));
            }
        } else {
            saw_overlay = true;
            ordered.push((item, 0, 2, 0., item_slot, None));
        }
    }
    drop(collect_span);
    let sort_span = crate::render_timeline::scope("command.visible-sort");
    // Dimensional groups are explicit: even a negative 2D layer overlays 3D.
    // Stable sorting preserves the precomputed order inside each group.
    crate::selection::order(&mut ordered, has_blend, overlay_before_mesh, |row| {
        (row.2, row.3)
    });
    drop(sort_span);
    let mut selected = Selected {
        ordered,
        meshes: scene_meshes,
    };
    ready(&mut selected)?;
    let primitive_budget = input.primitive_budget?;
    let primitive_span = crate::render_timeline::scope("command.primitives");
    input.primitive_instances.prepare_observed(
        selected.ordered.iter().map(|draw| draw.0),
        &gpu.device,
        &gpu.queue,
        primitive_budget,
        input.trace,
    )?;
    drop(primitive_span);
    Ok(selected)
}

#[cfg(test)]
mod tests {
    use super::{Gpu, Inputs, Mat4, RenderItem, collect};
    use crate::gpu_wgpu::drawing::{GpuPrimitive, MeshBinding, MeshPartBinding};
    use std::sync::Arc;

    #[test]
    #[ignore = "actual GPU instance rows and primitive batches; run explicitly"]
    fn per_part_order_auxiliary_candidates_cache_and_failure() {
        let mut r = pollster::block_on(crate::Renderer::offscreen(64, 64)).unwrap();
        let snapshot = serde_json::json!({"payload":{"drawables":[
            {"id":"render:visible","space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],"transform3d":{"position":[0,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}},
            {"id":"render:outside","space":"3d","primitive":"mesh3d","visible":true,"tint":[1,1,1,1],"transform3d":{"position":[10,0,0],"rotation":[0,0,0,1],"scale":[1,1,1]}}
        ]}});
        let mut items = crate::visual::snapshot::snapshot_render_items(&snapshot).unwrap();
        let rectangle = GpuPrimitive {
            position: [0., 0.],
            size: [1., 1.],
            layer: -9000.,
            color: [1.; 4],
            basis: [1., 0., 0., 1.],
        };
        items.insert(0, RenderItem::Primitive(rectangle));
        items.push(RenderItem::UiPrimitive(rectangle));
        let RenderItem::Mesh3D(mesh) = &mut items[1] else {
            unreachable!()
        };
        let mesh = Arc::make_mut(mesh);
        mesh.project_path = Some("selection-fixture.glb".into());
        mesh.cache_key = "selection-fixture".into();
        mesh.animation = Some(crate::animation_draw::AnimationDraw {
            binding:
                serde_json::json!({"schemaVersion":crate::native_controller_presentation::BINDING})
                    .into(),
            root_motion: None,
            constraints: None,
            morph: None,
            lod: None,
            bone_lod: None,
            mesh_id: "selection-fixture".into(),
            mesh_hash: "selection-fixture".into(),
            tick: 1,
        });
        let parts = [0.5, 0.2, 0.8, 0.8]
            .into_iter()
            .enumerate()
            .map(|(index, z)| MeshPartBinding {
            cover_bounds: None,
                mobile_skin: None, ray_surface: None,
                water: None,
                graph: None,
                static_bounds: [[-0.1, -0.1, 0.1], [0.1, 0.1, 0.9]],
                max_blade_height: 0.,
                waterline: None,
                animated_bounds: Some([[-0.1, -0.1, 0.1], [0.1, 0.1, 0.9]]),
                material_data_sources: crate::native_material_images::ImportedSources {
                    auxiliary: None,
                    water: false,
                    normal: None,
                    pbr: None,
                    occlusion: None,
                    strength: 1.,
                    direction: [0.; 3],
                },
                alpha_blend: index != 0,
                sort_center: [0., 0., z],
                data_bind_group: r.white_data_bind_group.clone(),
                geometry: crate::gpu_wgpu::drawing::MeshGeometry::whole(
                    r.mesh_vertex_buffer.clone(),
                ),
                vertex_count: r.mesh_vertex_count,
                color: [1.; 4],
                texture: None,
                emissive_texture: None,
                normal_scale: 1.,
                pbr_factors: [-1., 1.],
                double_sided: false,
                alpha_cutoff: -1.,
                toon: [-1., 0., 0.],
                toon_shadow: [0.; 3],
                outline: [0.; 4],
                emissive: [0.; 3],
            })
            .collect();
        r.scene.resources.gpu.mesh_cache.insert(
            mesh.cache_key.clone(),
            MeshBinding {
                gpu_bytes: 0,
                static_allocation: Arc::new(()),
                shared_allocations: Vec::new(),
                parts,
                textures: vec![],
            },
        );
        r.scene
            .mesh_instances
            .prepare(
                &items,
                &r.scene.resources.gpu.mesh_cache,
                &r.graphics.device,
                &r.graphics.queue,
                65536,
            )
            .unwrap();
        let cold = r.scene.mesh_instances.work;
        let mut view = crate::gpu_wgpu::drawing::default_scene3d_uniform();
        view.view_projection = Mat4::IDENTITY.to_cols_array_2d();
        let select = |r: &mut crate::Renderer| -> Result<Vec<(usize, usize)>, String> {
            let budget = r.scene.primitive_budget();
            let selected = collect(
                Inputs {
                    resources: &r.scene.resources,
                    mesh_instances: &r.scene.mesh_instances,
                    primitive_instances: &mut r.scene.primitive_instances,
                    visibility_work: &mut r.scene.visibility_work,
                    trace: None,
                    primitive_budget: budget,
                },
                &Gpu {
                    mobile_skin_layout: None,
                    device: &r.graphics.device,
                    health: &r.graphics.health,
                    generation: r.graphics.device_generation,
                    queue: &r.graphics.queue,
                    sprite_bind_group_layout: &r.sprite_bind_group_layout,
                    material_data_layout: &r.material_data_layout,
                    white_texture: &r.white_texture,
                },
                &items,
                view,
                |_| Ok(()),
            )?;
            assert_eq!(
                selected.meshes.len(),
                5,
                "off-camera candidate must survive for shadow/reflection"
            );
            assert_eq!(
                selected.meshes[4].0.semantic_id.as_deref(),
                Some("render:outside")
            );
            Ok(selected.ordered.iter().map(|v| (v.4, v.1)).collect())
        };
        assert_eq!(
            select(&mut r).unwrap(),
            vec![(1, 0), (1, 2), (1, 3), (1, 1), (0, 0), (3, 0)]
        );
        assert_eq!(r.scene.visibility_work.main_culled, 1);
        assert_eq!(r.scene.visibility_work.main_cache_hits, 0);
        let primitive_cold = r.scene.primitive_instances.work;
        assert!(r.scene.primitive_instances.get(false, 4).is_ok());
        assert!(r.scene.primitive_instances.get(true, 5).is_ok());
        select(&mut r).unwrap();
        assert_eq!(r.scene.visibility_work.main_cache_hits, 5);
        assert_eq!(
            serde_json::json!(r.scene.mesh_instances.work),
            serde_json::json!(cold)
        );
        assert_eq!(
            serde_json::json!(r.scene.primitive_instances.work),
            serde_json::json!(primitive_cold)
        );
        // Pose bounds can change after instances prepare. Visibility must observe
        // the published front instead of caching only the instance identity.
        r.scene
            .resources
            .gpu
            .mesh_cache
            .get_mut("selection-fixture")
            .unwrap()
            .parts[0]
            .animated_bounds = Some([[9.; 3], [10.; 3]]);
        assert_eq!(
            select(&mut r).unwrap(),
            vec![(1, 2), (1, 3), (1, 1), (0, 0), (3, 0)]
        );
        r.scene.resources.gpu.mesh_cache.remove("selection-fixture");
        assert!(
            select(&mut r)
                .unwrap_err()
                .contains("mesh cache entry missing")
        );
        r.release_presentation_resources();
        assert_eq!(r.scene.mesh_instances.live_outputs(), 0);
        assert_eq!(r.scene.primitive_instances.live_outputs(), 0);
    }
}
