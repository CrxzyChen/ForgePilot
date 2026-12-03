//! Private source data-image bindings. Scalar material changes do not rebuild groups.
use crate::{
    gpu_wgpu::drawing::MeshBinding, gpu_wgpu::drawing::TextureBinding, visual::draw::MeshDraw,
    visual::draw::RenderItem,
};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone)]
pub struct ImportedSources {
    pub water: bool,
    pub auxiliary: Option<usize>,
    pub normal: Option<usize>,
    pub pbr: Option<usize>,
    pub occlusion: Option<usize>,
    pub strength: f32,
    pub direction: [f32; 3],
}
#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub group_allocations: u64,
    pub group_releases: u64,
    pub settings_bytes_uploaded: u64,
}
type Key = (String, Option<String>, Option<String>, usize);
#[derive(Debug)]
struct Row {
    group: wgpu::BindGroup,
    settings: [u32; 4],
}
#[derive(Debug, Default)]
pub struct Bindings {
    rows: BTreeMap<Key, Row>,
    pub work: Work,
}

pub fn image_key(path: &str, hash: &str) -> String {
    format!("linear-image/1:{path}:{hash}")
}
pub fn image_parts(value: &Value) -> Option<(String, &str, &str)> {
    let path = value.get("projectPath")?.as_str()?;
    let hash = value
        .get("derivedHash")
        .or_else(|| value.get("sourceHash"))?
        .as_str()?;
    Some((image_key(path, hash), path, hash))
}
pub fn references(mesh: &MeshDraw) -> Vec<(String, &str, &str)> {
    mesh.material
        .iter()
        .flat_map(|m| {
            [
                m.normal_texture.as_ref(),
                m.metallic_roughness_texture.as_ref(),
            ]
        })
        .flatten()
        .filter_map(image_parts)
        .collect()
}
fn prefix(mesh: &MeshDraw) -> Option<(String, Option<String>, Option<String>)> {
    let material = mesh.material.as_ref()?;
    if material.normal_texture.is_none() && material.metallic_roughness_texture.is_none() {
        return None;
    }
    Some((
        mesh.cache_key.clone(),
        material
            .normal_texture
            .as_ref()
            .and_then(image_parts)
            .map(|p| p.0),
        material
            .metallic_roughness_texture
            .as_ref()
            .and_then(image_parts)
            .map(|p| p.0),
    ))
}
fn key(mesh: &MeshDraw, part: usize) -> Option<Key> {
    prefix(mesh).map(|p| (p.0, p.1, p.2, part))
}
impl Bindings {
    pub fn payload_bytes(&self) -> u64 {
        self.rows.len() as u64 * crate::material_data_binding::SETTINGS_BYTES as u64
    }
    pub fn clear(&mut self) {
        self.work.group_releases += self.rows.len() as u64;
        self.rows.clear();
    }
    pub fn retain_draws(&mut self, items: &[RenderItem]) {
        let live: BTreeSet<_> = items
            .iter()
            .filter_map(|item| {
                if let RenderItem::Mesh3D(mesh) = item {
                    prefix(mesh)
                } else {
                    None
                }
            })
            .collect();
        let before = self.rows.len();
        self.rows
            .retain(|key, _| live.contains(&(key.0.clone(), key.1.clone(), key.2.clone())));
        self.work.group_releases += (before - self.rows.len()) as u64;
    }
    pub fn get(&self, mesh: &MeshDraw, part: usize) -> Result<Option<&wgpu::BindGroup>, String> {
        key(mesh, part)
            .map(|key| {
                self.rows
                    .get(&key)
                    .map(|r| &r.group)
                    .ok_or("NATIVE_MATERIAL_DATA_BINDING_MISSING".into())
            })
            .transpose()
    }
    #[allow(clippy::too_many_arguments)]
    pub fn prepare(
        &mut self,
        items: &[RenderItem],
        meshes: &BTreeMap<String, MeshBinding>,
        textures: &BTreeMap<String, TextureBinding>,
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
        white: &TextureBinding,
        max_bytes: u64,
    ) -> Result<(), String> {
        self.prepare_observed(
            items, meshes, textures, device, layout, white, max_bytes, None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn prepare_observed(
        &mut self,
        items: &[RenderItem],
        meshes: &BTreeMap<String, MeshBinding>,
        textures: &BTreeMap<String, TextureBinding>,
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
        white: &TextureBinding,
        max_bytes: u64,
        mut observation: Option<&mut crate::mesh_upload_events::Capture>,
    ) -> Result<(), String> {
        let mut candidates = BTreeMap::new();
        for item in items {
            let RenderItem::Mesh3D(mesh) = item else {
                continue;
            };
            let Some(_) = prefix(mesh) else {
                continue;
            };
            if !mesh
                .project_path
                .as_ref()
                .is_some_and(|p| p.to_ascii_lowercase().ends_with(".glb"))
            {
                return Err("NATIVE_RENDER_MATERIAL_MASK_UNAVAILABLE".into());
            }
            let imported = meshes
                .get(&mesh.cache_key)
                .ok_or("NATIVE_MATERIAL_DATA_MESH_MISSING")?;
            for (index, part) in imported.parts.iter().enumerate() {
                let key = key(mesh, index).unwrap();
                let sources = &part.material_data_sources;
                if sources.water {
                    return Err("NATIVE_WATER_MATERIAL_OVERRIDE_UNSUPPORTED".into());
                }
                if sources.auxiliary.is_some() {
                    return Err("NATIVE_GRAPH_LAYER_MATERIAL_OVERRIDE_UNSUPPORTED".into());
                }
                let resolve = |override_key: &Option<String>,
                               imported_index: Option<usize>|
                 -> Result<&TextureBinding, String> {
                    if let Some(key) = override_key {
                        textures
                            .get(key)
                            .ok_or("NATIVE_MATERIAL_DATA_IMAGE_MISSING".into())
                    } else {
                        imported_index
                            .map(|i| {
                                imported
                                    .textures
                                    .get(i)
                                    .map(|binding| &binding.texture)
                                    .ok_or("NATIVE_MATERIAL_DATA_IMPORT_MISSING".into())
                            })
                            .unwrap_or(Ok(white))
                    }
                };
                let normal = resolve(&key.1, sources.normal)?;
                let pbr = resolve(&key.2, sources.pbr)?;
                let occlusion = resolve(&None, sources.occlusion)?;
                candidates.insert(
                    key,
                    (
                        normal,
                        pbr,
                        occlusion,
                        sources.strength,
                        sources.direction,
                        mesh,
                    ),
                );
                if candidates.len() > 65536
                    || candidates.len() as u64 * crate::material_data_binding::SETTINGS_BYTES as u64
                        > max_bytes
                {
                    return Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into());
                }
            }
        }
        let before = self.rows.len();
        self.rows.retain(|key, _| candidates.contains_key(key));
        self.work.group_releases += (before - self.rows.len()) as u64;
        for (key, (normal, pbr, occlusion, strength, direction, mesh)) in candidates {
            let settings = [
                strength.to_bits(),
                direction[0].to_bits(),
                direction[1].to_bits(),
                direction[2].to_bits(),
            ];
            if self
                .rows
                .get(&key)
                .is_none_or(|row| row.settings != settings)
            {
                let group = crate::material_data_binding::bind_mesh_observed(
                    device,
                    layout,
                    normal,
                    pbr,
                    occlusion,
                    strength,
                    direction,
                    observation
                        .as_deref_mut()
                        .map(|trace| (trace, mesh.as_ref())),
                );
                if self.rows.insert(key, Row { group, settings }).is_some() {
                    self.work.group_releases += 1;
                }
                self.work.group_allocations += 1;
                self.work.settings_bytes_uploaded +=
                    crate::material_data_binding::SETTINGS_BYTES as u64;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;
    fn sampled(renderer: &crate::Renderer, texture: &TextureBinding) -> [f32; 4] {
        let layout =
            renderer
                .graphics
                .device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("linear-channel-probe"),
                    entries: &[
                        wgpu::BindGroupLayoutEntry {
                            binding: 0,
                            visibility: wgpu::ShaderStages::COMPUTE,
                            ty: wgpu::BindingType::Texture {
                                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                                view_dimension: wgpu::TextureViewDimension::D2,
                                multisampled: false,
                            },
                            count: None,
                        },
                        wgpu::BindGroupLayoutEntry {
                            binding: 1,
                            visibility: wgpu::ShaderStages::COMPUTE,
                            ty: wgpu::BindingType::Buffer {
                                ty: wgpu::BufferBindingType::Storage { read_only: false },
                                has_dynamic_offset: false,
                                min_binding_size: None,
                            },
                            count: None,
                        },
                    ],
                });
        let buffer = renderer
            .graphics
            .device
            .create_buffer(&wgpu::BufferDescriptor {
                label: Some("sampled-linear-data"),
                size: 16,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            });
        let readback = renderer
            .graphics
            .device
            .create_buffer(&wgpu::BufferDescriptor {
                label: Some("sampled-linear-readback"),
                size: 16,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
        let group = renderer
            .graphics
            .device
            .create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&texture.view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: buffer.as_entire_binding(),
                    },
                ],
            });
        let shader=renderer.graphics.device.create_shader_module(wgpu::ShaderModuleDescriptor{label:None,source:wgpu::ShaderSource::Wgsl("@group(0) @binding(0) var t:texture_2d<f32>; @group(0) @binding(1) var<storage,read_write> output:vec4<f32>; @compute @workgroup_size(1) fn sample(){output=textureLoad(t,vec2<i32>(0,0),0);}".into())});
        let pipeline_layout =
            renderer
                .graphics
                .device
                .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                    label: None,
                    bind_group_layouts: &[Some(&layout)],
                    immediate_size: 0,
                });
        let pipeline =
            renderer
                .graphics
                .device
                .create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                    label: None,
                    layout: Some(&pipeline_layout),
                    module: &shader,
                    entry_point: Some("sample"),
                    compilation_options: Default::default(),
                    cache: None,
                });
        let mut encoder = renderer
            .graphics
            .device
            .create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_compute_pass(&Default::default());
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
        encoder.copy_buffer_to_buffer(&buffer, 0, &readback, 0, 16);
        renderer.graphics.queue.submit(Some(encoder.finish()));
        let (sender, receiver) = std::sync::mpsc::channel();
        readback.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            let _ = sender.send(r);
        });
        renderer
            .graphics
            .device
            .poll(wgpu::PollType::wait_indefinitely())
            .unwrap();
        receiver
            .recv_timeout(std::time::Duration::from_secs(5))
            .unwrap()
            .unwrap();
        let mapped = readback.slice(..).get_mapped_range().unwrap();
        let value = bytemuck::cast_slice::<u8, f32>(&mapped).try_into().unwrap();
        drop(mapped);
        readback.unmap();
        value
    }
    #[test]
    #[ignore = "local GPU and explicit fresh source image fixture; actual sampled channels/cache/disposal"]
    fn actual_source_data_images_sample_linear_and_scalar_updates_reuse_material_bindings() {
        let root = PathBuf::from(std::env::var("AIGAME_R15_MATERIAL_IMAGE_ROOT").unwrap());
        let snapshot_path = std::env::var("AIGAME_R15_MATERIAL_IMAGE_SNAPSHOTS").unwrap();
        let snapshots: Vec<Value> =
            serde_json::from_slice(&std::fs::read(snapshot_path).unwrap()).unwrap();
        assert_eq!(snapshots.len(), 7);
        let mut renderer = pollster::block_on(crate::Renderer::offscreen(128, 72)).unwrap();
        let render = |renderer: &mut crate::Renderer, snapshot: &Value| {
            renderer.configure_scene_output(Some(snapshot)).unwrap();
            assert!(
                renderer
                    .render(
                        &crate::visual::snapshot::snapshot_render_items(snapshot).unwrap(),
                        crate::visual::snapshot::snapshot_camera(snapshot, 128, 72),
                        crate::visual::snapshot::snapshot_scene3d(snapshot, 128, 72).unwrap(),
                        &root,
                        None
                    )
                    .unwrap()
            );
        };
        let mut observations = Vec::new();
        for snapshot in &snapshots {
            render(&mut renderer, snapshot);
            let before = json!({"reads":renderer.scene.resources.gpu.static_texture_work.read_attempts,"decodes":renderer.scene.resources.gpu.static_texture_work.decoded_images,"uploads":renderer.scene.resources.gpu.static_texture_work.gpu_uploads,"groups":renderer.scene.material_images.work.group_allocations,"settings":renderer.scene.material_images.work.settings_bytes_uploaded,"instances":renderer.scene.mesh_instances.work});
            for _ in 0..4 {
                render(&mut renderer, snapshot);
            }
            let after = json!({"reads":renderer.scene.resources.gpu.static_texture_work.read_attempts,"decodes":renderer.scene.resources.gpu.static_texture_work.decoded_images,"uploads":renderer.scene.resources.gpu.static_texture_work.gpu_uploads,"groups":renderer.scene.material_images.work.group_allocations,"settings":renderer.scene.material_images.work.settings_bytes_uploaded,"instances":renderer.scene.mesh_instances.work});
            assert_eq!(before, after, "unchanged source output repeated work");
            observations.push(after);
        }
        render(&mut renderer, &snapshots[2]);
        let normal = &snapshots[2]["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["objectId"] == "fixture:mesh")
            .unwrap()["materialBinding"]["normalTexture"];
        let normal_key = image_parts(normal).unwrap().0;
        let texture = &renderer.scene.resources.gpu.texture_cache[&normal_key];
        assert_eq!(texture._texture.format(), wgpu::TextureFormat::Rgba8Unorm);
        let normal_values = sampled(&renderer, texture);
        for (i, byte) in [218., 128., 218., 255.].iter().enumerate() {
            assert!((normal_values[i] - byte / 255.).abs() < 1e-5);
        }
        let mr = &snapshots[2]["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["objectId"] == "fixture:mesh")
            .unwrap()["materialBinding"]["metallicRoughnessTexture"];
        let mr_key = image_parts(mr).unwrap().0;
        let mr_values = sampled(
            &renderer,
            &renderer.scene.resources.gpu.texture_cache[&mr_key],
        );
        for (i, byte) in [255., 64., 224., 255.].iter().enumerate() {
            assert!((mr_values[i] - byte / 255.).abs() < 1e-5);
        }
        let mut scalar = snapshots[2].clone();
        scalar["payload"]["drawables"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|d| d["objectId"] == "fixture:mesh")
            .unwrap()["materialBinding"]["roughness"] = json!(0.8);
        let before_group = renderer.scene.material_images.work.group_allocations;
        let before_bytes = renderer.scene.mesh_instances.work.output_bytes;
        render(&mut renderer, &scalar);
        assert_eq!(
            renderer.scene.material_images.work.group_allocations,
            before_group
        );
        assert_eq!(
            renderer.scene.mesh_instances.work.output_bytes - before_bytes,
            148
        );
        let path = mr["projectPath"].as_str().unwrap();
        let hash = mr["sourceHash"].as_str().unwrap();
        let color_key =
            crate::static_texture_source::key(path, hash, wgpu::FilterMode::Linear).unwrap();
        renderer
            .preparation()
            .load_texture(
                &color_key,
                path,
                wgpu::FilterMode::Linear,
                &root,
                Some(hash),
            )
            .unwrap();
        assert_ne!(color_key, mr_key);
        let color_values = sampled(
            &renderer,
            &renderer.scene.resources.gpu.texture_cache[&color_key],
        );
        let srgb = |v: f32| {
            if v <= 0.04045 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        };
        for i in 0..3 {
            assert!((color_values[i] - srgb(mr_values[i])).abs() < 0.001);
        }
        let resident = renderer.scene.static_gpu_payload_bytes().unwrap();
        assert!(
            resident
                >= renderer.scene.mesh_instances.payload_bytes()
                    + renderer.scene.material_images.payload_bytes()
                    + 3 * 16 * 16 * 4
        );
        renderer.release_presentation_resources();
        assert_eq!(renderer.scene.material_images.payload_bytes(), 0);
        assert_eq!(renderer.scene.mesh_instances.payload_bytes(), 0);
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);
        assert!(renderer.scene.resources.gpu.texture_cache.is_empty());
        render(&mut renderer, &snapshots[2]);
        assert_eq!(
            renderer.scene.material_images.payload_bytes(),
            crate::material_data_binding::SETTINGS_BYTES as u64
        );
        let output = root.join("actual-material-data-gpu.json");
        std::fs::write(&output,serde_json::to_vec_pretty(&json!({"status":"PASS","snapshots":7,"unchangedRepeatsPerSnapshot":4,"normalSampled":normal_values,"mrSampled":mr_values,"sameImageSrgbSampled":color_values,"scalarInstanceBytes":148,"scalarGroupAllocations":0,"observations":observations,"fullQualification":"NOT_RUN"})).unwrap()).unwrap();
        println!("R15_MATERIAL_DATA_GPU {}", output.display());
    }
}
