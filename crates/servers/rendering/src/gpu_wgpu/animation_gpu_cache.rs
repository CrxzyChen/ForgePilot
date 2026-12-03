//! Device-local immutable animation prototypes; cloned draw parts own dynamic overrides.

use crate::{gpu_wgpu::drawing::MeshBinding, static_glb::StaticModel, static_mesh_gpu};
use std::collections::{BTreeMap, BTreeSet};

const MAX_ENTRIES: usize = 128;
#[derive(Debug, Default)]
pub struct Pending {
    pub required: u64,
    pub upload: static_mesh_gpu::upload::Upload,
}
#[derive(Debug, Default)]
pub struct GpuCache {
    pub bindings: BTreeMap<String, MeshBinding>,
    pub pending: BTreeMap<String, Pending>,
    used: BTreeSet<String>,
    planned: BTreeSet<String>,
    pub uploads: u64,
    pub hits: u64,
    pub evictions: u64,
    pub uncached_uploads: u64,
}
impl GpuCache {
    pub fn key(hash: &str) -> Result<String, String> {
        static_mesh_gpu::validate_hash(hash)?;
        Ok(format!("animation-static/1:{hash}"))
    }
    pub fn ready(&mut self, hash: &str) -> Result<MeshBinding, String> {
        let key = Self::key(hash)?;
        let binding = self
            .bindings
            .get(&key)
            .ok_or("ANIMATION_STATIC_GPU_NOT_READY")?;
        self.used.insert(key);
        self.hits += 1;
        Ok(binding.clone())
    }
    pub fn select(&mut self, key: &str) {
        self.used.insert(key.into());
    }
    pub fn admit(&mut self) -> Result<(), String> {
        while self.bindings.len() + self.pending.len() >= MAX_ENTRIES {
            if !self.evict_unused() {
                return Err("ANIMATION_STATIC_GPU_ENTRY_BUDGET_EXCEEDED".into());
            }
        }
        Ok(())
    }
    pub fn retire_unused_pending(&mut self) {
        self.pending
            .retain(|key, _| self.used.contains(key) || self.planned.contains(key));
    }
    pub fn is_used(&self, key: &str) -> bool {
        self.used.contains(key) || self.planned.contains(key)
    }
    pub fn begin_frame(&mut self) {
        self.used.clear();
        self.planned.clear();
    }
    /// Protect existing versions needed later in this frame before any allocation.
    /// This is eviction planning only; draw preparation still validates source bytes.
    pub fn protect_existing(&mut self, hash: &str) {
        let key = format!("animation-static/1:{hash}");
        if self.bindings.contains_key(&key) || self.pending.contains_key(&key) {
            self.planned.insert(key);
        }
    }
    pub fn end_frame(&mut self) {
        self.bindings.retain(|key, _| {
            let keep = self.used.contains(key);
            if !keep {
                self.evictions += 1;
            }
            keep
        });
        self.planned.clear();
    }
    pub fn evict_unused(&mut self) -> bool {
        if let Some(key) = self.pending.keys().find(|key| !self.is_used(key)).cloned() {
            self.pending.remove(&key);
            return true;
        }
        let Some(key) = self.bindings.keys().find(|key| !self.is_used(key)).cloned() else {
            return false;
        };
        self.bindings.remove(&key);
        self.evictions += 1;
        true
    }
    pub fn clear(&mut self) {
        self.pending.clear();
        self.evictions += self.bindings.len() as u64;
        self.bindings.clear();
        self.used.clear();
        self.planned.clear();
    }
}
pub fn cache_enabled() -> bool {
    #[cfg(test)]
    {
        crate::animation_frame_batch::ENABLED.with(|v| v.get())
    }
    #[cfg(not(test))]
    {
        true
    }
}
impl crate::render_resources::RenderResources {
    /// The path identifies the verified published mesh, never its model recipe.
    pub fn animation_static_binding_observed(
        &mut self,
        context: &mut crate::render_resources::UploadContext<'_>,
        model: &StaticModel,
        hash: &str,
        project_path: Option<&str>,
    ) -> Result<MeshBinding, String> {
        static_mesh_gpu::validate_hash(hash)?;
        let key = format!("animation-static/1:{hash}");
        let enabled = cache_enabled();
        if enabled && let Some(binding) = self.gpu.animation_gpu.bindings.get(&key) {
            self.gpu.animation_gpu.used.insert(key);
            self.gpu.animation_gpu.hits += 1;
            return Ok(binding.clone());
        }
        if enabled {
            self.gpu.animation_gpu.admit()?;
        }
        self.reserve(
            static_mesh_gpu::estimated_gpu_bytes(model)?,
            context.derived.bytes()?,
        )?;
        let binding = static_mesh_gpu::upload_observed(
            &context.device,
            &context.queue,
            &context.sprite_bind_group_layout,
            &context.material_data_layout,
            &context.white_texture,
            model,
            context.observation.as_deref_mut().map(|trace| {
                (
                    trace,
                    crate::static_upload_events::Resource {
                        path: project_path.unwrap_or_default(),
                        hash: Some(hash),
                    },
                )
            }),
        )?;
        if enabled {
            self.gpu.animation_gpu.uploads += 1;
            self.gpu.animation_gpu.used.insert(key.clone());
            self.gpu.animation_gpu.bindings.insert(key, binding.clone());
        } else {
            self.gpu.animation_gpu.uncached_uploads += 1;
        }
        Ok(binding)
    }
}

#[cfg(test)]
use crate::Renderer;
#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::{path::PathBuf, sync::Arc};
    #[test]
    #[ignore = "requires actual GPU and neutral GLB fixture"]
    fn animation_gpu_cache_textures_budget_and_isolation() {
        let root = PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_FIXTURE").unwrap());
        let output = PathBuf::from(std::env::var("AIGAME_ANIMATION_SOURCE_OUTPUT").unwrap());
        let mut model =
            crate::static_glb::decode(&std::fs::read(root.join("part-0.glb")).unwrap()).unwrap();
        model.images.push(image::RgbaImage::from_pixel(
            2,
            2,
            image::Rgba([128, 64, 32, 255]),
        ));
        let texture = crate::static_glb::StaticTexture {
            image: 0,
            wrap_s: gltf::texture::WrappingMode::Repeat,
            wrap_t: gltf::texture::WrappingMode::Repeat,
            min_filter: None,
            mag_filter: None,
        };
        model.parts[0].texture = Some(texture.clone());
        model.parts[0].emissive_texture = Some(texture.clone());
        model.parts[0].normal_texture = Some(texture);
        model.texture_mips = crate::content::mip::Prepared::for_model(
            &model.parts,
            &model.images,
            256 * 1024 * 1024,
        )
        .unwrap();
        // This isolates GPU upload/accounting; published-file integrity is exercised by the render fixture.
        let hash = format!("{:x}", Sha256::digest(b"textured-gpu-fixture/1"));
        let other_hash = format!("{:x}", Sha256::digest(b"textured-gpu-fixture/2"));
        let bytes = static_mesh_gpu::estimated_gpu_bytes(&model).unwrap();
        let mut renderer = pollster::block_on(Renderer::offscreen(64, 64)).unwrap();
        renderer.scene.resources.gpu.static_mesh_budget = bytes;
        let first = renderer
            .preparation()
            .animation_static_binding(&model, &hash)
            .unwrap();
        assert_eq!(first.textures.len(), 2); // Same sRGB sampler shares; normal map uses linear color space.
        let mut second = renderer
            .preparation()
            .animation_static_binding(&model, &hash)
            .unwrap();
        assert_eq!(
            first.parts[0].geometry.buffer,
            second.parts[0].geometry.buffer
        );
        assert_eq!(first.textures[0]._texture, second.textures[0]._texture);
        assert!(Arc::ptr_eq(
            &first.static_allocation,
            &second.static_allocation
        ));
        second.parts[0].geometry =
            crate::gpu_wgpu::drawing::MeshGeometry::whole(renderer.graphics.device.create_buffer(
                &wgpu::BufferDescriptor {
                    label: Some("isolated-animation-test-output"),
                    size: first.parts[0].geometry.bytes.end - first.parts[0].geometry.bytes.start,
                    usage: wgpu::BufferUsages::VERTEX,
                    mapped_at_creation: false,
                },
            ));
        second.parts[0].animated_bounds = Some([[0.0; 3], [1.0; 3]]);
        assert_ne!(
            first.parts[0].geometry.buffer,
            second.parts[0].geometry.buffer
        );
        assert!(first.parts[0].animated_bounds.is_none());
        let weak = Arc::downgrade(&first.static_allocation);
        renderer
            .scene
            .resources
            .gpu
            .mesh_cache
            .insert("test:actor-a".into(), first);
        renderer
            .scene
            .resources
            .gpu
            .mesh_cache
            .insert("test:actor-b".into(), second);
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), bytes);
        assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 1);
        assert_eq!(renderer.scene.resources.gpu.animation_gpu.hits, 1);
        assert_eq!(
            renderer
                .preparation()
                .animation_static_binding(&model, &other_hash)
                .unwrap_err(),
            "STATIC_RESOURCE_GPU_BUDGET_EXCEEDED"
        );
        assert_eq!(renderer.scene.resources.gpu.animation_gpu.uploads, 1);
        assert!(
            renderer
                .preparation()
                .animation_static_binding(&model, "invalid")
                .is_err()
        );

        let mesh = "v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n";
        std::fs::write(output.join("mixed.obj"), mesh).unwrap();
        let mesh_hash = format!("{:x}", Sha256::digest(mesh.as_bytes()));
        let key = static_mesh_gpu::versioned_key("mixed.obj", &mesh_hash).unwrap();
        let static_model =
            static_mesh_gpu::read_model("mixed.obj", &output, Some(&mesh_hash)).unwrap();
        let static_bytes = static_mesh_gpu::estimated_gpu_bytes(&static_model).unwrap();
        renderer.scene.resources.gpu.static_mesh_budget = bytes + static_bytes;
        assert!(
            renderer
                .preparation()
                .load_mesh(&key, "mixed.obj", &output, Some(&mesh_hash))
                .unwrap()
        );
        assert_eq!(
            renderer.scene.static_gpu_payload_bytes().unwrap(),
            bytes + static_bytes
        );
        let png = output.join("mixed.png");
        image::RgbaImage::from_pixel(2, 2, image::Rgba([64, 128, 32, 255]))
            .save(&png)
            .unwrap();
        let png_hash = format!("{:x}", Sha256::digest(std::fs::read(png).unwrap()));
        let texture_key =
            crate::static_texture_source::key("mixed.png", &png_hash, wgpu::FilterMode::Nearest)
                .unwrap();
        assert!(
            renderer
                .preparation()
                .load_texture(
                    &texture_key,
                    "mixed.png",
                    wgpu::FilterMode::Nearest,
                    &output,
                    Some(&png_hash)
                )
                .is_err()
        );
        assert_eq!(
            renderer.scene.resources.gpu.static_texture_work.gpu_uploads,
            0
        );
        renderer.scene.resources.gpu.static_mesh_budget += 16;
        assert!(
            renderer
                .preparation()
                .load_texture(
                    &texture_key,
                    "mixed.png",
                    wgpu::FilterMode::Nearest,
                    &output,
                    Some(&png_hash)
                )
                .unwrap()
        );
        assert_eq!(
            renderer.scene.static_gpu_payload_bytes().unwrap(),
            bytes + static_bytes + 16
        );
        renderer.release_presentation_resources();
        assert!(weak.upgrade().is_none());
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .is_empty()
        );
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 0);

        // An unused prototype may be reclaimed before an unrelated sprite's decode/admission.
        renderer.scene.resources.gpu.static_mesh_budget = bytes;
        renderer
            .preparation()
            .animation_static_binding(&model, &hash)
            .unwrap();
        renderer.scene.resources.gpu.animation_gpu.begin_frame();
        assert!(
            renderer
                .preparation()
                .load_texture(
                    &texture_key,
                    "mixed.png",
                    wgpu::FilterMode::Nearest,
                    &output,
                    Some(&png_hash)
                )
                .unwrap()
        );
        assert!(
            renderer
                .scene
                .resources
                .gpu
                .animation_gpu
                .bindings
                .is_empty()
        );
        assert_eq!(renderer.scene.static_gpu_payload_bytes().unwrap(), 16);
        std::fs::write(
            output.join("gpu-accounting.json"),
            serde_json::to_vec_pretty(&serde_json::json!({
                "result":"PASS", "prototypePayloadBytes":bytes, "sharedTextureAllocations":2,
                "twoActorsUniquePayloadBytes":bytes, "dynamicBufferIsolated":true,
                "budgetRejectedBeforeUpload":true, "mixedStaticMeshBytes":static_bytes,
                "mixedStandaloneTextureBytes":16, "unusedPrototypeReclaimed":true,
                "releasePayloadBytes":0
            }))
            .unwrap(),
        )
        .unwrap();
        crate::animation_frame_skin::verify_selected_owned_inputs(&root, &output);
    }
}
