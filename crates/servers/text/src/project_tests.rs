use super::project::{Direction, FaceSource, Fonts, Specification};
use ai_game_core::text::{Flow, FlowVersion, Measurement, MissingGlyph, Overflow, Wrap};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, sync::Arc};
fn fixture() -> (Specification, Vec<Arc<[u8]>>) {
    let rows: [(&str, &[u8]); 4] = [
        (
            "latin",
            include_bytes!("../../../../fixtures/engine/text/notosans.ttf"),
        ),
        (
            "arabic",
            include_bytes!("../../../../fixtures/engine/text/notosansarabic.ttf"),
        ),
        (
            "hebrew",
            include_bytes!("../../../../fixtures/engine/text/notosanshebrew.ttf"),
        ),
        (
            "cjk",
            include_bytes!("../../../../third-party/ai-game-sans-sc/AIGameSansSC.ttf"),
        ),
    ];
    let fonts = rows
        .iter()
        .map(|(id, b)| FaceSource {
            id: format!("font:{id}"),
            path: format!("fonts/{id}.ttf"),
            sha256: format!("{:x}", Sha256::digest(b)),
            bytes: b.len(),
            index: 0,
            variations: BTreeMap::from([("wght".into(), 400.)]),
        })
        .collect::<Vec<_>>();
    (
        Specification {
            version: "text-font-set/1".into(),
            id: "fonts:main".into(),
            fallback: fonts.iter().map(|f| f.id.clone()).collect(),
            fonts,
            language: "und".into(),
            direction: Direction::Auto,
            features: BTreeMap::new(),
        },
        rows.iter().map(|(_, b)| Arc::from(*b)).collect(),
    )
}
fn flow(wrap: Wrap, overflow: Overflow, max_lines: u16) -> Flow {
    Flow {
        version: FlowVersion::V1,
        wrap,
        overflow,
        max_lines,
    }
}
#[test]
fn flow_contract_empty_zero_clip_and_independent_ellipsis() {
    let (spec, bytes) = fixture();
    let fonts = Fonts::load(spec, bytes, || false).unwrap();
    let prepare = |text: &str, width, overflow| {
        fonts
            .layout(
                text,
                flow(Wrap::None, overflow, 8),
                20.,
                width,
                None,
                MissingGlyph::Reject,
            )
            .unwrap()
            .0
    };
    let empty = prepare("", 400., Overflow::Clip);
    assert_eq!(empty.lines, 0);
    assert!(!empty.truncated);
    let zero = prepare("office", 0., Overflow::Clip);
    assert_eq!(zero.lines, 0);
    assert!(zero.truncated);
    assert!(zero.text.is_empty());
    let clipped = prepare("long line", 1., Overflow::Clip);
    assert!(clipped.truncated);
    assert_eq!(clipped.text, "long line");
    let multiple = prepare("long long long line\na", 40., Overflow::Ellipsis);
    assert!(multiple.truncated);
    assert!(multiple.text.ends_with("\na"));
    assert_eq!(multiple.text.matches('…').count(), 1);
    assert_eq!(multiple.shaped.as_ref().unwrap().caret(0, f32::NAN), None);
    let word = fonts
        .layout(
            "office   office",
            flow(Wrap::Word, Overflow::Clip, 8),
            20.,
            65.,
            None,
            MissingGlyph::Reject,
        )
        .unwrap()
        .0;
    assert_eq!(word.text, "office\noffice");
    assert!(
        word.shaped
            .unwrap()
            .clusters
            .iter()
            .any(|c| c.source.start == 9)
    );
}
#[test]
fn large_source_and_many_bidi_runs_keep_bounded_complete_cluster_maps() {
    let (spec, bytes) = fixture();
    let fonts = Fonts::load(spec, bytes, || false).unwrap();
    for text in ["ffi ".repeat(12000), "aא".repeat(4096)] {
        let layout = fonts
            .layout(
                &text,
                flow(Wrap::None, Overflow::Clip, 1),
                20.,
                1e9,
                None,
                MissingGlyph::Reject,
            )
            .unwrap()
            .0;
        assert_eq!(layout.text, text);
        assert!(!layout.truncated);
        let shaped = layout.shaped.unwrap();
        assert!(shaped.glyphs.len() <= 65536);
        let mut spans = shaped
            .clusters
            .iter()
            .map(|c| c.source.clone())
            .collect::<Vec<_>>();
        spans.sort_by_key(|s| s.start);
        spans.dedup();
        assert_eq!(spans.first().unwrap().start, 0);
        assert_eq!(spans.last().unwrap().end, text.len());
        assert!(spans.windows(2).all(|w| w[0].end == w[1].start));
    }
}
#[test]
fn mixed_scripts_ligatures_combining_and_carets() {
    let (spec, bytes) = fixture();
    let fonts = Fonts::load(spec, bytes, || false).unwrap();
    for text in [
        "中文 English",
        "abc العربية 123 עברית",
        "a\u{301} office ffi",
        "שלום",
    ] {
        let layout = fonts
            .layout(
                text,
                flow(Wrap::None, Overflow::Clip, 20),
                24.,
                800.,
                None,
                MissingGlyph::Reject,
            )
            .unwrap()
            .0;
        assert_eq!(layout.text, text);
        let shaped = layout.shaped.unwrap();
        let fixed: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../fixtures/engine/text/shaping-v1.json"
        ))
        .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(
                &serde_json::to_string(shaped.as_ref()).unwrap()
            )
            .unwrap(),
            fixed[text]
        );
        assert!(!shaped.glyphs.is_empty());
        assert!(shaped.glyphs.iter().all(|g| g.glyph != 0));
        assert!(
            shaped
                .clusters
                .iter()
                .all(|c| text.is_char_boundary(c.source.start)
                    && text.is_char_boundary(c.source.end))
        );
        for cluster in &shaped.clusters {
            assert!(
                text.is_char_boundary(
                    shaped
                        .caret(cluster.line, (cluster.left + cluster.right) / 2.)
                        .unwrap()
                )
            );
        }
        if text == "שלום" {
            assert!(shaped.clusters.iter().all(|c| c.rtl));
            assert_eq!(shaped.caret(0, 0.), Some(text.len()));
            assert_eq!(shaped.caret(0, 1000.), Some(0));
        }
        if text.contains("ffi") {
            assert!(
                shaped
                    .clusters
                    .iter()
                    .any(|c| &text[c.source.clone()] == "ffi")
            );
            assert!(
                shaped
                    .clusters
                    .iter()
                    .any(|c| &text[c.source.clone()] == "a\u{301}")
            );
        }
    }
}
#[test]
fn wrap_ellipsis_and_original_offsets() {
    let (spec, bytes) = fixture();
    let fonts = Fonts::load(spec, bytes, || false).unwrap();
    let text = "office 中文\r\nالعربية שלום combining a\u{301}";
    let (layout, h) = fonts
        .layout(
            text,
            flow(Wrap::Grapheme, Overflow::Clip, 20),
            20.,
            100.,
            None,
            MissingGlyph::Reject,
        )
        .unwrap();
    assert!(layout.lines > 2);
    assert!(h > 40.);
    assert!(!layout.truncated);
    let shaped = layout.shaped.unwrap();
    assert!(
        shaped
            .clusters
            .iter()
            .all(|c| text.is_char_boundary(c.source.start) && text.is_char_boundary(c.source.end))
    );
    let ellipsis = fonts
        .layout(
            text,
            flow(Wrap::Word, Overflow::Ellipsis, 1),
            20.,
            100.,
            None,
            MissingGlyph::Reject,
        )
        .unwrap()
        .0;
    assert_eq!(ellipsis.lines, 1);
    assert!(ellipsis.truncated);
    assert!(ellipsis.text.ends_with('…'));
    assert!(ellipsis.shaped.unwrap().widths[0] <= 100.);
}
#[test]
fn admission_replacement_cancellation_and_cache_identity() {
    let (spec, bytes) = fixture();
    let weak = Arc::downgrade(&bytes[0]);
    let fonts = Fonts::load(spec.clone(), bytes.clone(), || false).unwrap();
    let mut changed = spec.clone();
    changed.fonts[0].sha256 = "0".repeat(64);
    assert!(Fonts::load(changed, bytes.clone(), || false).is_err());
    assert!(Fonts::load(spec.clone(), bytes.clone(), || true).is_err());
    let text = "source \u{10ffff}";
    assert!(
        fonts
            .layout(
                text,
                flow(Wrap::None, Overflow::Clip, 1),
                20.,
                400.,
                None,
                MissingGlyph::Reject
            )
            .is_err()
    );
    let layout = fonts
        .layout(
            text,
            flow(Wrap::None, Overflow::Clip, 1),
            20.,
            400.,
            None,
            MissingGlyph::Replacement,
        )
        .unwrap()
        .0;
    assert_eq!(text, "source \u{10ffff}");
    assert_eq!(layout.text, "source �");
    assert_eq!(
        layout
            .shaped
            .as_ref()
            .unwrap()
            .clusters
            .last()
            .unwrap()
            .source
            .end,
        text.len()
    );
    let mut cache = crate::TextServer::with_fonts(fonts.clone(), true);
    let run =
        crate::run::prepare_layout(&mut cache, &layout, 20., 1., 999, crate::run::Align::Left)
            .unwrap();
    assert!(cache.close().is_err());
    drop(run);
    let first = cache.work().unwrap();
    drop(
        crate::run::prepare_layout(&mut cache, &layout, 20., 1., 123, crate::run::Align::Left)
            .unwrap(),
    );
    assert_eq!(cache.work().unwrap().rasterizations, first.rasterizations);
    let mut different = spec.clone();
    different.features.insert("liga".into(), 0);
    let other = Fonts::load(different, bytes.clone(), || false).unwrap();
    assert_ne!(fonts.identity(), other.identity());
    cache.close().unwrap();
    drop(cache);
    drop(fonts);
    drop(other);
    drop(bytes);
    assert!(weak.upgrade().is_none());
}
