//! Domain-owned implementation extracted from the former application root.
pub use wgpu::FilterMode;
use crate::gpu_wgpu::drawing::{GpuMesh3D, GpuPrimitive, GpuSprite};
use crate::{animation_draw, native_material_selected, sprite_upload_events, ui_raster_v2};
#[derive(Debug, Clone)]
pub struct SpriteDraw {
    pub upload_identity: Option<sprite_upload_events::Identity>,
    pub ui_raster: Option<ui_raster_v2::Source>,
    pub expected_hash: Option<String>,
    pub gpu: GpuSprite,
    pub project_path: String,
    pub cache_key: String,
    pub filter: wgpu::FilterMode,
    pub atlas_region: Option<[f32; 4]>,
    pub atlas_pixels: bool,
    pub affine_basis: Option<[f32; 4]>,
    pub screen_space: bool,
}

#[derive(Debug, Clone)]
pub struct MeshDraw {
    pub stream_cell: Option<String>,
    pub terrain: Option<std::sync::Arc<super::terrain::Draw>>,
    pub sprite_surface: Option<super::sprite_surface::SpriteSurface>,
    /// Private ordered screen coverage during a live resource handoff. Zero is fully opaque.
    pub lod_coverage: i8,
    pub lod_mesh_keys: Vec<String>,
    pub variant_meshes: Vec<super::mesh_variants::Lease>,
    pub semantic_id: Option<String>,
    pub material: Option<native_material_selected::Parameters>,
    pub texture_expected_hash: Option<String>,
    pub expected_hash: Option<String>,
    pub animation: Option<animation_draw::AnimationDraw>,
    pub gpu: GpuMesh3D,
    pub project_path: Option<String>,
    pub cache_key: String,
    pub texture_project_path: Option<String>,
    pub texture_cache_key: Option<String>,
}

#[derive(Debug, Clone)]
pub enum RenderItem {
    Primitive(GpuPrimitive),
    UiPrimitive(GpuPrimitive),
    Sprite(SpriteDraw),
    // Immutable parsed draw; exact-version cache hits share this allocation.
    Mesh3D(std::sync::Arc<MeshDraw>),
    // Declared static dependency with no instances in this frame. Retained and
    // admitted by the resource owner, never selected for GPU draw commands.
    MeshResource(std::sync::Arc<MeshDraw>),
}

impl RenderItem {
    pub fn layer(&self) -> f32 {
        match self {
            Self::Primitive(value) => value.layer,
            Self::UiPrimitive(value) => value.layer,
            Self::Sprite(value) => value.gpu.layer,
            Self::Mesh3D(_) | Self::MeshResource(_) => -1_000.0,
        }
    }
}

/// The marker cannot be supplied separately from its immutable item collection.
/// It is private CPU provenance, not a resource/device/version protocol handle.
#[derive(Debug)]
pub struct InputIdentity(());

#[derive(Debug)]
pub struct ResidentDraws {
    items: Vec<RenderItem>,
    scene_len: usize,
    identity: std::sync::Arc<InputIdentity>,
    // Filtered rows may lease glyphs. Only the source publication may retain them.
    #[cfg(any(target_os = "android", test))]
    subset: std::sync::Mutex<Option<(std::sync::Arc<[usize]>, std::sync::Arc<ResidentDraws>)>>,
}
impl ResidentDraws {
    pub fn new(mut scene: Vec<RenderItem>, ui: &[RenderItem]) -> Self {
        let scene_len = scene.len();
        scene.extend_from_slice(ui);
        Self {
            items: scene,
            scene_len,
            identity: std::sync::Arc::new(InputIdentity(())),
            #[cfg(any(target_os = "android", test))]
            subset: Default::default(),
        }
    }
    pub fn scene_len(&self) -> usize {
        self.scene_len
    }
    pub fn replace_ui(&mut self, ui: &[RenderItem]) {
        // Called at actual UI installation, including a new lease with equal paint.
        #[cfg(any(target_os = "android", test))]
        { self.subset = Default::default(); }
        self.items.truncate(self.scene_len);
        self.items.extend_from_slice(ui);
        self.identity = std::sync::Arc::new(InputIdentity(()));
    }
}
impl std::ops::Deref for ResidentDraws {
    type Target = [RenderItem];
    fn deref(&self) -> &Self::Target {
        &self.items
    }
}

#[derive(Clone, Copy)]
pub enum DrawInput<'a> {
    Borrowed(&'a [RenderItem]),
    Resident(&'a ResidentDraws),
}
impl<'a> DrawInput<'a> {
    #[cfg(any(target_os = "android", test))]
    pub(crate) fn subset(self, slots: &std::sync::Arc<[usize]>) -> Option<std::sync::Arc<ResidentDraws>> {
        use std::sync::Arc;
        let items = self.items();
        if slots.len() == items.len() { return None; }
        let make = || Arc::new(ResidentDraws::new(slots.iter().map(|&i| items[i].clone()).collect(), &[]));
        match self {
            Self::Borrowed(_) => Some(make()),
            Self::Resident(source) => {
                let mut cache = source.subset.lock().unwrap_or_else(|e| e.into_inner());
                if let Some((cached_slots, rows)) = cache.as_ref() && Arc::ptr_eq(cached_slots, slots) {
                    return Some(rows.clone());
                }
                let rows = make();
                *cache = Some((slots.clone(), rows.clone()));
                Some(rows)
            }
        }
    }
    pub fn items(self) -> &'a [RenderItem] {
        match self {
            Self::Borrowed(items) => items,
            Self::Resident(items) => &items.items,
        }
    }
    pub fn identity(self) -> Option<std::sync::Weak<InputIdentity>> {
        match self {
            Self::Borrowed(_) => None,
            Self::Resident(items) => Some(std::sync::Arc::downgrade(&items.identity)),
        }
    }
}
impl<'a> From<&'a [RenderItem]> for DrawInput<'a> {
    fn from(items: &'a [RenderItem]) -> Self {
        Self::Borrowed(items)
    }
}

#[cfg(test)]
#[test]
fn filtered_draws_retire_with_their_source_ui() {
    use std::sync::Arc;
    use bytemuck::Zeroable;
    let row = RenderItem::Primitive(GpuPrimitive::zeroed());
    let mut source = ResidentDraws::new(vec![row.clone()], &[row]);
    let slots = Arc::<[usize]>::from([1]);
    let filtered = DrawInput::from(&source).subset(&slots).unwrap();
    assert!(Arc::ptr_eq(&filtered, &DrawInput::from(&source).subset(&slots).unwrap()));
    let weak = Arc::downgrade(&filtered);
    drop(filtered);
    source.replace_ui(&[]);
    assert!(weak.upgrade().is_none());
    let filtered = DrawInput::from(&source).subset(&Arc::from([])).unwrap();
    let weak = Arc::downgrade(&filtered);
    drop(filtered);
    drop(source);
    assert!(weak.upgrade().is_none());
}
impl<'a> From<&'a Vec<RenderItem>> for DrawInput<'a> {
    fn from(items: &'a Vec<RenderItem>) -> Self {
        Self::Borrowed(items)
    }
}
impl<'a, const N: usize> From<&'a [RenderItem; N]> for DrawInput<'a> {
    fn from(items: &'a [RenderItem; N]) -> Self {
        Self::Borrowed(items)
    }
}
impl<'a> From<&'a ResidentDraws> for DrawInput<'a> {
    fn from(items: &'a ResidentDraws) -> Self {
        Self::Resident(items)
    }
}

// Rendering consumes borrowed fields through a monomorphized domain contract.
impl crate::visibility::Mesh for MeshDraw {
    type Part = crate::gpu_wgpu::drawing::MeshPartBinding;
    fn animated(&self) -> bool {
        self.animation.is_some()
    }
    fn model(&self) -> &[[f32; 4]; 4] {
        &self.gpu.model
    }
}
impl crate::visibility::Part for crate::gpu_wgpu::drawing::MeshPartBinding {
    fn static_bounds(&self) -> [[f32; 3]; 2] {
        self.static_bounds
    }
    fn animated_bounds(&self) -> Option<[[f32; 3]; 2]> {
        self.animated_bounds
    }
}
