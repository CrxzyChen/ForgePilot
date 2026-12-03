//! One fixture across the frozen standalone path and the ordinary atlas path.
use crate::{
    Renderer,
    draw_types::GpuSprite,
    ui_raster_v2::Source,
    visual::draw::{RenderItem, SpriteDraw},
};
use ai_game_core::text::{Flow, FlowVersion, Measurement, MissingGlyph, Overflow, Wrap};
use ai_game_text::{
    TextServer,
    project::{Fonts, Specification},
};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{path::PathBuf, sync::Arc};

pub(crate) fn fonts() -> Arc<Fonts> {
    let rows: [(&str, &[u8]); 4] = [
        (
            "latin",
            include_bytes!("../../../../../fixtures/engine/text/notosans.ttf"),
        ),
        (
            "arabic",
            include_bytes!("../../../../../fixtures/engine/text/notosansarabic.ttf"),
        ),
        (
            "hebrew",
            include_bytes!("../../../../../fixtures/engine/text/notosanshebrew.ttf"),
        ),
        (
            "cjk",
            include_bytes!("../../../../../third-party/ai-game-sans-sc/AIGameSansSC.ttf"),
        ),
    ];
    let spec: Specification=serde_json::from_value(json!({"version":"text-font-set/1","id":"fonts:pixel",
        "fonts":rows.iter().map(|(id,b)|json!({"id":format!("font:{id}"),"path":format!("fonts/{id}.ttf"),"bytes":b.len(),"sha256":format!("{:x}",Sha256::digest(b)),"index":0,"variations":{"wght":400}})).collect::<Vec<_>>(),
        "fallback":["font:latin","font:arabic","font:hebrew","font:cjk"],"language":"und","direction":"auto","features":{}})).unwrap();
    Fonts::load(
        spec,
        rows.iter().map(|(_, b)| Arc::from(*b)).collect(),
        || false,
    )
    .unwrap()
}
fn items(fonts: &Arc<Fonts>, cache: &mut TextServer, dpi: f32, view: usize) -> Vec<RenderItem> {
    let mut items = Vec::new();
    for (row, text) in [
        "中文 English office ffi",
        "abc العربية 123 עברית",
        "a\u{301} שלום \u{10ffff}",
    ]
    .iter()
    .enumerate()
    {
        let layout = fonts
            .layout(
                text,
                Flow {
                    version: FlowVersion::V1,
                    wrap: Wrap::Word,
                    overflow: Overflow::Ellipsis,
                    max_lines: 1,
                },
                24.,
                420.,
                None,
                MissingGlyph::Replacement,
            )
            .unwrap()
            .0;
        let run = ai_game_text::run::prepare_layout(
            cache,
            &layout,
            24.,
            dpi,
            1,
            ai_game_text::run::Align::Left,
        )
        .unwrap();
        for (index, g) in run.glyphs.into_iter().enumerate() {
            if g.glyph.width == 0 || g.glyph.height == 0 {
                continue;
            }
            let source = Source::glyph(g.glyph.clone());
            let clipped = view == 1 && index % 3 == 0;
            items.push(RenderItem::Sprite(SpriteDraw {
                upload_identity: None,
                cache_key: source.key().into(),
                ui_raster: Some(source),
                expected_hash: None,
                project_path: String::new(),
                filter: wgpu::FilterMode::Linear,
                atlas_region: None,
                atlas_pixels: false,
                affine_basis: None,
                screen_space: true,
                gpu: GpuSprite {
                    position: [
                        12.25 + view as f32 * 17. + g.left,
                        230.5 - row as f32 * 65. - g.top,
                    ],
                    size: [
                        g.glyph.width as f32 / dpi * if clipped { 0.75 } else { 1. },
                        g.glyph.height as f32 / dpi,
                    ],
                    layer: 20000.,
                    rotation: 0.,
                    tint: [0.8, 0.6, 0.95, 0.7],
                    pivot: [0., 1.],
                    uv_origin: [if clipped { 0.25 } else { 0. }, 0.],
                    uv_size: [if clipped { 0.75 } else { 1. }, 1.],
                },
            }));
        }
    }
    items
}
#[test]
#[ignore = "actual GPU; explicitly run frozen N12-05 pixel fixture, not device qualification"]
fn fixed_fonts_pixels_match_frozen_upload_path() {
    let out = PathBuf::from(
        std::env::var_os("AIGAME_ATLAS_PIXELS").expect("explicit new artifact directory"),
    );
    std::fs::create_dir(&out).unwrap();
    let reference = std::env::var_os("AIGAME_ATLAS_REFERENCE").map(PathBuf::from);
    let fonts = fonts();
    let mut cache = TextServer::with_fonts(fonts.clone(), true);
    let mut renderer = pollster::block_on(Renderer::offscreen(512, 256)).unwrap();
    renderer.clear_color = wgpu::Color {
        r: 0.03,
        g: 0.07,
        b: 0.1,
        a: 1.,
    };
    let snapshot = json!({"payload":{"cameras":[{"space":"2d","primary":true,"orthographicHeight":256,"transform2d":{"position":[256,128]}}]}});
    let camera = crate::visual::snapshot::snapshot_camera(&snapshot, 512, 256);
    let scene = crate::visual::snapshot::snapshot_scene3d(&snapshot, 512, 256).unwrap();
    let mut cases = Vec::new();
    for dpi in [1., 1.5, 2.] {
        for view in 0..2 {
            let draws = items(&fonts, &mut cache, dpi, view);
            let name = format!("dpi-{dpi}-view-{view}.png");
            let path = out.join(&name);
            assert!(
                renderer
                    .render(&draws, camera, scene, &out, Some(&path))
                    .unwrap()
            );
            let actual = image::open(&path).unwrap().into_rgba8();
            let colored = actual
                .pixels()
                .filter(|p| p.0 != actual.get_pixel(0, 0).0)
                .count();
            assert!(colored > 500);
            let mut changed = 0;
            let mut maximum = 0;
            if let Some(reference) = &reference {
                let expected = image::open(reference.join(&name)).unwrap().into_rgba8();
                assert_eq!(actual.dimensions(), expected.dimensions());
                for (a, b) in actual.pixels().zip(expected.pixels()) {
                    let delta =
                        a.0.into_iter()
                            .zip(b.0)
                            .map(|(a, b)| a.abs_diff(b))
                            .max()
                            .unwrap();
                    maximum = maximum.max(delta);
                    changed += usize::from(delta != 0);
                }
                assert!(maximum <= 1, "{name}: channel delta {maximum}");
                assert!(
                    changed as f64 / (512. * 256.) <= 0.01,
                    "{name}: {changed} changed pixels"
                );
            }
            cases.push(json!({"name":name,"glyphs":draws.len(),"coloredPixels":colored,"changedPixels":changed,"maxChannelDifference":maximum,"sha256":format!("{:x}",Sha256::digest(std::fs::read(path).unwrap()))}));
        }
    }
    let work = renderer.ui_texture_work();
    let retired = crate::ui_raster_v2::retire(&mut renderer.scene.resources);
    assert!(retired > 0);
    cache.close().unwrap();
    assert_eq!(cache.residency().entries, 0);
    let report = json!({"status":"PASS","adapter":format!("{:?}",renderer.adapter_info()),"cases":cases,"uiWork":work,"retiredBindings":retired,"performance":"NOT_QUALIFIED","devices":"NOT_QUALIFIED"});
    std::fs::write(
        out.join("result.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .unwrap();
}
