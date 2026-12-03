use super::{BTreeSet, MeshBinding, MeshBindings, OutputUsage};
use crate::{
    Renderer,
    gpu_wgpu::drawing::{MeshGeometry, MeshPartBinding},
};
use std::sync::Arc;

#[test]
fn selected_output_byte_overflow_is_reported_without_losing_exact_total() {
    let mut usage = OutputUsage {
        bytes: u128::from(u64::MAX),
        ..Default::default()
    };
    assert_eq!(usage.bytes(), Ok(u64::MAX));
    usage.bytes += 1;
    assert_eq!(
        usage.bytes(),
        Err("STATIC_RESOURCE_GPU_BUDGET_OVERFLOW".into())
    );
    usage.bytes -= 1;
    assert_eq!(usage.bytes(), Ok(u64::MAX));
}

fn part(renderer: &Renderer, buffer: wgpu::Buffer) -> MeshPartBinding {
    MeshPartBinding {
            cover_bounds: None,
        mobile_skin: None, ray_surface: None,
        water: None,
        graph: None,
        static_bounds: [[0.; 3], [1.; 3]],
        max_blade_height: 0.,
        waterline: None,
        animated_bounds: Some([[0.; 3], [1.; 3]]),
        material_data_sources: crate::native_material_images::ImportedSources {
            auxiliary: None,
            water: false,
            normal: None,
            pbr: None,
            occlusion: None,
            strength: 1.,
            direction: [0.; 3],
        },
        alpha_blend: false,
        sort_center: [0.; 3],
        data_bind_group: renderer.white_data_bind_group.clone(),
        geometry: MeshGeometry::whole(buffer),
        vertex_count: 1,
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
    }
}
fn mesh(parts: Vec<MeshPartBinding>) -> MeshBinding {
    MeshBinding {
        gpu_bytes: 0,
        static_allocation: Arc::new(()),
        shared_allocations: vec![],
        parts,
        textures: vec![],
    }
}
// The retired production algorithm is retained only as an independent oracle.
fn assert_reference(bindings: &MeshBindings, expected: u64) {
    let mut buffers = BTreeSet::new();
    let total = bindings
        .selected
        .iter()
        .filter_map(|key| bindings.entries.get(key))
        .flat_map(|mesh| &mesh.parts)
        .filter(|part| part.animated_bounds.is_some())
        .filter(|part| buffers.insert(part.geometry.buffer.clone()))
        .map(|part| part.geometry.buffer.size())
        .try_fold(0u64, |a, b| a.checked_add(b))
        .unwrap();
    assert_eq!(total, expected);
    assert_eq!(bindings.selected_bytes(), Ok(total));
    assert_eq!(bindings.outputs.references.len(), buffers.len());
}

#[test]
#[ignore = "requires actual GPU; exercises allocation ownership, not performance"]
fn selected_output_gpu_ownership_tracks_aliases_mutation_retirement_and_peak_budget() {
    let renderer = pollster::block_on(Renderer::offscreen(16, 16)).unwrap();
    let buffer = |size| {
        renderer
            .graphics
            .device
            .create_buffer(&wgpu::BufferDescriptor {
                label: Some("selected-output-accounting"),
                size,
                usage: wgpu::BufferUsages::VERTEX,
                mapped_at_creation: false,
            })
    };
    let a = buffer(64);
    let b = buffer(128);
    let mut resources = crate::render_resources::RenderResources::new(None, None);
    let cache = &mut resources.gpu.mesh_cache;
    cache.select("actor:a@1");
    assert_reference(cache, 0);
    cache.insert(
        "actor:a@1".into(),
        mesh(vec![part(&renderer, a.clone()), part(&renderer, a.clone())]),
    );
    assert_reference(cache, 64);
    cache.select("actor:a@1");
    assert_reference(cache, 64);
    cache.insert("actor:b@1".into(), mesh(vec![part(&renderer, a.clone())]));
    assert_reference(cache, 64);
    cache.select("actor:b@1");
    assert_reference(cache, 64);
    cache.retain_selected(&["actor:b@1".into()].into());
    assert_reference(cache, 64);
    cache.select("actor:a@1");
    assert_reference(cache, 64);
    cache.insert("actor:a@1".into(), mesh(vec![part(&renderer, b.clone())]));
    assert_reference(cache, 192);
    resources.gpu.static_mesh_budget = 192;
    assert_eq!(resources.reserve(0, 0), Ok(()));
    assert_eq!(
        resources.reserve(1, 0),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    // A replacement cannot spend bytes which are still owned by the old output.
    assert_eq!(
        resources.reserve(64, 0),
        Err("STATIC_RESOURCE_GPU_BUDGET_EXCEEDED".into())
    );
    let cache = &mut resources.gpu.mesh_cache;
    assert_reference(cache, 192);
    cache.get_mut("actor:a@1").unwrap().parts[0].geometry = MeshGeometry::whole(a.clone());
    assert_reference(cache, 64);
    cache.get_mut("actor:a@1").unwrap().parts[0].animated_bounds = None;
    assert_reference(cache, 64);
    cache.get_mut("actor:b@1").unwrap().parts[0].animated_bounds = None;
    assert_reference(cache, 0);
    cache.get_mut("actor:b@1").unwrap().parts[0].animated_bounds = Some([[0.; 3], [1.; 3]]);
    assert_reference(cache, 64);
    cache.remove("actor:b@1");
    assert_reference(cache, 0);
    cache.insert("actor:b@1".into(), mesh(vec![part(&renderer, b.clone())]));
    assert_reference(cache, 128);
    cache.retain(|key, _| key == "actor:a@1");
    assert_reference(cache, 0);
    cache.insert("actor:b@1".into(), mesh(vec![part(&renderer, b.clone())]));
    assert_reference(cache, 128);
    cache.clear();
    assert_reference(cache, 0);
    cache.insert("actor:b@1".into(), mesh(vec![part(&renderer, b.clone())]));
    assert_reference(cache, 128);
    cache.clear_selected();
    assert_reference(cache, 0);
    cache.select("actor:b@1");
    assert_reference(cache, 128);
    let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let mut binding = cache.get_mut("actor:b@1").unwrap();
        binding.parts[0].geometry = MeshGeometry::whole(a.clone());
        panic!("intentional failed preparation; no component/GPU rollback claim");
    }));
    assert!(failed.is_err());
    assert_reference(cache, 64);
    let weak = Arc::downgrade(&cache.get("actor:b@1").unwrap().static_allocation);
    cache.retire_selected();
    assert_reference(cache, 0);
    assert!(weak.upgrade().is_none());
    assert!(cache.selected.is_empty());
    assert!(cache.outputs.references.is_empty());
    cache.insert("actor:b@2".into(), mesh(vec![part(&renderer, b)]));
    assert_reference(cache, 0);
    cache.select("actor:b@2");
    assert_reference(cache, 128);
    resources.clear_animation();
    assert_reference(&resources.gpu.mesh_cache, 0);
    resources.clear_static();
    assert!(resources.gpu.mesh_cache.is_empty());
    assert!(resources.gpu.mesh_cache.outputs.references.is_empty());
}
