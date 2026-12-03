use super::{Inventory, Layouts};
use crate::{
    quality::Tier::{High, Low, Medium},
    shadow::ShadowSettings,
};
use serde_json::json;

#[test]
#[ignore = "actual GPU; C04 render quality allocation and retirement"]
fn render_quality_tiers_bound_actual_targets() {
    use crate::{gpu_wgpu::drawing::default_scene3d_uniform, visual::snapshot::snapshot_camera};
    let snapshot = json!({"payload":{"cameras":[{"space":"3d","primary":true,"spatialLighting":{
        "version":"native-spatial-lighting/1","radius":2.,"occlusionStrength":0.8,"indirectStrength":0.5}}],"lights":[],"resources":[]}});
    let mut scene = default_scene3d_uniform();
    scene.light_direction = [0., -1., 0., 0.];
    for (tier, shadow, width, height) in [
        (High, 2048, 65, 37),
        (Medium, 1024, 65, 37),
        (Low, 512, 33, 19),
    ] {
        let mut r = pollster::block_on(crate::Renderer::offscreen(129, 73)).unwrap();
        r.scene_pipeline.quality = tier;
        r.configure_scene_output(Some(&snapshot)).unwrap();
        let authored = ShadowSettings {
            version: 1,
            center: [0.; 3],
            radius: 2.,
            resolution: 2048,
            bias: 0.002,
        };
        r.scene_pipeline.shadow.settings = Some(authored);
        let render = |r: &mut crate::Renderer| {
            r.render(
                &[],
                snapshot_camera(&snapshot, 129, 73),
                scene,
                std::path::Path::new("."),
                None,
            )
        };
        assert!(render(&mut r).unwrap());
        let prepare_water = |r: &mut crate::Renderer| {
            r.scene_pipeline.water.prepare(
                &r.graphics.device,
                &r.graphics.queue,
                &r.graphics.config,
                Some(0.),
                scene,
                tier,
            )
        };
        assert!(prepare_water(&mut r).unwrap());
        assert!(
            !prepare_water(&mut r).unwrap(),
            "stable size must reuse its attachments"
        );
        let inv = r.scene_pipeline.inventory().unwrap();
        assert_eq!(r.graphics.config.width, 129);
        assert_eq!(inv.auxiliary().count(), 7);
        assert!(
            inv.auxiliary()
                .all(|t| (t.width(), t.height()) == (width, height))
        );
        assert_eq!(r.scene_pipeline.shadow.depth.texture.width(), shadow);
        assert_eq!(r.scene_pipeline.shadow.settings.unwrap().resolution, 2048);
        println!(
            "tier={} shadow={} auxiliary=7x{}x{} main=129x73",
            tier.name(),
            shadow,
            width,
            height
        );
        let id = r.scene_pipeline.shadow.depth.texture.clone();
        r.scene_pipeline.shadow.settings = Some(ShadowSettings {
            resolution: 4096,
            ..authored
        });
        assert!(render(&mut r).unwrap_err().contains("invalid bounded"));
        assert_eq!(r.scene_pipeline.shadow.depth.texture, id);
        r.release_presentation_resources();
        assert_eq!(r.scene_pipeline.inventory().unwrap().auxiliary().count(), 0);
        assert!(r.scene_pipeline.shadow.settings.is_none());
    }
}

#[test]
#[ignore = "actual GPU; explicit output root"]
fn module_exports_and_late_scene_resolution() {
    use super::super::{bindings, frame, plan};
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_OWNER_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let r = pollster::block_on(crate::Renderer::offscreen(8, 8)).unwrap();
    let mut layouts = Layouts::default();
    let layout = &r.sprite_bind_group_layout;
    assert!(
        layouts
            .get("absent")
            .unwrap_err()
            .contains("LAYOUT_MISSING")
    );
    layouts.export("first", layout).unwrap();
    assert!(
        layouts
            .export("first", layout)
            .unwrap_err()
            .contains("LAYOUT_DUPLICATE")
    );
    assert_eq!(layouts.get("first").unwrap(), layout);
    for i in 1..16 {
        layouts
            .export(Box::leak(format!("layout-{i}").into_boxed_str()), layout)
            .unwrap();
    }
    assert!(
        layouts
            .export("overflow", layout)
            .unwrap_err()
            .contains("LAYOUT_CAPACITY")
    );
    struct Source(&'static str);
    impl bindings::Source for Source {
        fn identity(&self) -> (&'static str, bindings::Revision) {
            (self.0, bindings::Revision::Serial(1))
        }
        fn entries<'a>(&'a self, _: &str, _: &mut Vec<wgpu::BindGroupEntry<'a>>) {}
        fn views<'a>(&'a self, out: &mut Vec<bindings::View<'a>>) {
            out.push(bindings::View {
                id: self.0,
                camera: None,
            });
        }
        fn reads(&self, _: bindings::Usage) -> &'static [&'static str] {
            &["seed"]
        }
    }
    let sources = (0..9)
        .map(|i| Source(Box::leak(format!("view-{i}").into_boxed_str())))
        .collect::<Vec<_>>();
    let depth = r.depth_texture.create_view(&Default::default());
    let mut groups = bindings::Bindings::new(
        &r.graphics.device,
        &r.scene3d_buffer,
        &r.point_lighting_buffer,
        [],
    )
    .unwrap();
    let mut draft = frame::Draft::new();
    // Consumer declaration deliberately precedes source publication and binding creation.
    let consumer = |view| {
        frame::Node::Color(frame::Color {
            label: "module-neutral",
            access: plan::Access {
                reads: vec![],
                writes: vec!["display"],
            },
            color: frame::Attachment::External,
            depth: frame::Attachment::Named("depth"),
            resolve: Some(frame::Attachment::External),
            load: false,
            read_only_depth: false,
            clear: None,
            samples: crate::SAMPLE_COUNT,
            scene: frame::Scene::Request(view, Some(bindings::Usage::Opaque)),
            depth_binding: None,
            matrix: glam::Mat4::IDENTITY.to_cols_array_2d(),
            draws: frame::Draws::Ordered(0),
            fullscreen: None,
            sample_boundary: None,
        })
    };
    draft.nodes.push(consumer("view-0"));
    draft.source(&sources[0]).unwrap();
    assert!(
        draft
            .source(&sources[0])
            .unwrap_err()
            .contains("SOURCE_DUPLICATE")
    );
    draft.targets.export("depth", &depth).unwrap();
    groups.prepare(&r.graphics.device, &draft.sources).unwrap();
    draft.nodes[0]
        .validate(&draft.targets, &groups, &draft.sources)
        .unwrap();
    assert_eq!(draft.nodes[0].access().reads, ["seed", frame::OUTPUT]);
    draft.nodes[0]
        .validate(&draft.targets, &groups, &draft.sources)
        .unwrap();
    assert_eq!(
        draft.nodes[0].access().reads,
        ["seed", frame::OUTPUT],
        "resolution is idempotent"
    );
    let producer = plan::Access {
        reads: vec![],
        writes: vec!["seed"],
    };
    assert_eq!(
        plan::compile(&[draft.nodes[0].access(), &producer], &[], &[frame::OUTPUT])
            .unwrap()
            .steps,
        [
            plan::Step::Pass(1),
            plan::Step::Acquire,
            plan::Step::Pass(0)
        ]
    );
    assert!(
        consumer("missing")
            .validate(&draft.targets, &groups, &draft.sources)
            .unwrap_err()
            .contains("VIEW_MISSING")
    );
    assert!(
        consumer("view-0")
            .validate(&frame::Targets::default(), &groups, &draft.sources)
            .unwrap_err()
            .contains("TARGET_MISSING")
    );
    for source in &sources[1..8] {
        draft.source(source).unwrap();
    }
    assert!(
        draft
            .source(&sources[8])
            .unwrap_err()
            .contains("SOURCE_CAPACITY")
    );
    std::fs::write(root.join("module-result.json"), serde_json::to_vec_pretty(&json!({"status":"PASS", "checks":["layout missing/duplicate/capacity", "consumer before source", "named binding and usage dependency resolution", "repeat resolution", "missing view/target rejection", "source duplicate/capacity", "producer before consumer and output acquisition"]})).unwrap()).unwrap();
}

#[test]
#[ignore = "actual GPU; explicit output root"]
fn inventory_retirement_reentry_and_invalid_exports() {
    let root = std::path::PathBuf::from(std::env::var_os("AIGAME_OWNER_EVIDENCE").unwrap());
    std::fs::create_dir_all(&root).unwrap();
    let mut r = pollster::block_on(crate::Renderer::offscreen(64, 48)).unwrap();
    let observe = |r: &crate::Renderer| {
        crate::renderer_diagnostics::snapshot_with_frame_targets(r, &[], 1, 1, None).unwrap()
    };
    let initial = observe(&r);
    // Spatial fallbacks add 20 bytes; world visibility adds one six-layer 24-byte fallback.
    assert_eq!(initial["frameTargets"].as_array().unwrap().len(), 13);
    assert_eq!(
        initial["frameTargets"]
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["role"] == "environment-visibility-fallback")
            .unwrap()["payloadBytes"],
        24
    );
    assert_eq!(
        initial["frameTargets"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|t| t["role"].as_str().unwrap().starts_with("spatial-fallback-"))
            .map(|t| t["payloadBytes"].as_u64().unwrap())
            .sum::<u64>(),
        20
    );
    let scene = json!({"payload":{}});
    let render = |r: &mut crate::Renderer| {
        r.configure_scene_output(Some(&scene)).unwrap();
        assert!(
            r.render(
                &[],
                crate::visual::snapshot::snapshot_camera(&scene, 64, 48),
                crate::visual::snapshot::snapshot_scene3d(&scene, 64, 48).unwrap(),
                &root,
                None
            )
            .unwrap()
        );
    };
    render(&mut r);
    let live = observe(&r);
    assert_eq!(
        observe(&r),
        live,
        "observation must not allocate, upload or retire"
    );
    assert_eq!(live["frameTargets"].as_array().unwrap().len(), 15);
    assert!(
        r.scene_pipeline
            .inventory()
            .unwrap()
            .textures
            .iter()
            .all(|t| t.texture != &r.depth_texture),
        "borrowed opaque depth is counted only by the platform owner"
    );
    assert!(
        r.scene_pipeline
            .inventory()
            .unwrap()
            .auxiliary()
            .next()
            .is_none()
    );
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert!(r.scene_pipeline.bindings.get("main").is_err());
    assert_eq!(
        observe(&r),
        initial,
        "scene retirement preserves only existing device-lifetime allocations"
    );
    r.scene_pipeline.retire(&r.graphics.queue, true);
    assert_eq!(
        observe(&r),
        initial,
        "repeat retirement is observable-idempotent"
    );
    render(&mut r);
    assert_eq!(
        observe(&r),
        live,
        "re-entry restores derived allocations exactly once"
    );

    // A module cannot silently duplicate a role/identity or exceed the cold ledger.
    let textures = (0..33)
        .map(|_| {
            r.graphics.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("inventory-neutral"),
                size: wgpu::Extent3d {
                    width: 1,
                    height: 1,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
        })
        .collect::<Vec<_>>();
    let mut inventory = Inventory::default();
    inventory.texture("first", &textures[0], false).unwrap();
    assert!(
        inventory
            .texture("first", &textures[1], false)
            .unwrap_err()
            .contains("ROLE_DUPLICATE")
    );
    assert!(
        inventory
            .texture("alias", &textures[0], false)
            .unwrap_err()
            .contains("IDENTITY_DUPLICATE")
    );
    assert_eq!(inventory.textures.len(), 1);
    for (i, t) in textures.iter().enumerate().take(32).skip(1) {
        inventory
            .texture(Box::leak(format!("neutral-{i}").into_boxed_str()), t, false)
            .unwrap();
    }
    assert!(
        inventory
            .texture("overflow", &textures[32], false)
            .unwrap_err()
            .contains("RESOURCE_CAPACITY")
    );
    inventory.counter("work", &1).unwrap();
    assert!(
        inventory
            .counter("work", &2)
            .unwrap_err()
            .contains("COUNTER_DUPLICATE")
    );
    assert_eq!(inventory.counters["work"], 1);
    for i in 1..16 {
        inventory.counter(&format!("counter-{i}"), &i).unwrap();
    }
    assert!(
        inventory
            .counter("overflow", &0)
            .unwrap_err()
            .contains("COUNTER_CAPACITY")
    );
    drop(inventory);
    drop(textures);
    r.graphics.device.destroy();
    r.scene_pipeline.retire(&r.graphics.queue, false);
    assert_eq!(
        observe(&r),
        initial,
        "dead-device retirement performs no replacement allocations"
    );
    std::fs::write(root.join("result.json"),serde_json::to_vec_pretty(&json!({"status":"PASS","initial":initial,"live":live,"checks":["observation parity","imported depth excluded","scene retirement","repeat retirement","re-entry","duplicate role/identity/counters rejected","texture/counter capacity","dead-device retirement"]})).unwrap()).unwrap();
}
