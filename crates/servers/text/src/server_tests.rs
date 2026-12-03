use super::*;
use crate::run::{self, Align};

#[test]
fn pinned_alpha_raster_size_dpi_generation_and_warm_reuse() {
    let mut cache = TextServer::new(true).unwrap();
    let original = cache.get('中', 24., 1., 1).unwrap();
    assert!(original.alpha.iter().any(|a| *a == 255));
    assert!(original.alpha.iter().any(|a| *a > 0 && *a < 255));
    assert_eq!(
        original.alpha.len(),
        (original.width * original.height) as usize
    );
    assert!(Arc::ptr_eq(
        &original,
        &cache.get('中', 24., 1., 1).unwrap()
    ));
    let initial = cache.work().unwrap();
    assert_eq!(initial.rasterizations, 1);
    assert_eq!(initial.hits, 1);
    for dpi in [1.5, 2.] {
        let raster = cache.get('中', 24., dpi, 1).unwrap();
        assert!((raster.advance - original.advance).abs() < 0.001);
        assert!((raster.width as f32 / dpi - original.width as f32).abs() <= 1.);
        assert!((raster.height as f32 / dpi - original.height as f32).abs() <= 1.);
        assert!(!Arc::ptr_eq(&original, &raster));
    }
    let generation = cache.get('中', 24., 1., 2).unwrap();
    assert_eq!(original.alpha, generation.alpha);
    assert!(!Arc::ptr_eq(&original, &generation));
    assert!(!Arc::ptr_eq(
        &original,
        &cache.get('中', 32., 1., 1).unwrap()
    ));
    assert_eq!(cache.residency().entries, 5);
    assert_eq!(cache.work().unwrap().rasterizations, 5);
}

#[test]
fn pressure_3072_supported_cjk_preserves_leases_and_evicts_incrementally() {
    let mut cache = TextServer::new(true).unwrap();
    let unique: std::collections::HashSet<_> = (0x4e00..=0x59ff)
        .map(|cp| font().unwrap().glyph_id(char::from_u32(cp).unwrap()).0)
        .collect();
    assert_eq!(
        unique.len(),
        3071,
        "Pinned font maps two pressure scalars to one glyph"
    );
    assert!(!unique.contains(&0));
    let pinned = cache.get('\u{4e00}', 24., 1., 0).unwrap();
    for cp in 0x4e00..=0x59ff {
        let glyph = cache.get(char::from_u32(cp).unwrap(), 24., 1., 0).unwrap();
        assert!(!glyph.alpha.is_empty());
        let residency = cache.residency();
        assert!(residency.entries <= ENTRY_LIMIT);
        assert!(residency.payload_bytes <= PAYLOAD_LIMIT);
    }
    assert_eq!(cache.residency().entries, 2048);
    assert_eq!(cache.work().unwrap().rasterizations, unique.len() as u64);
    assert_eq!(cache.work().unwrap().evictions, unique.len() as u64 - 2048);
    assert!(Arc::ptr_eq(
        &pinned,
        &cache.get('\u{4e00}', 24., 1., 0).unwrap()
    ));
    let before = cache.work().unwrap().rasterizations;
    for _ in 0..120 {
        for cp in 0x59ec..=0x59ff {
            drop(cache.get(char::from_u32(cp).unwrap(), 24., 1., 0).unwrap());
        }
    }
    assert_eq!(cache.work().unwrap().rasterizations, before);
    println!(
        "R16_GLYPH_PRESSURE {}",
        serde_json::json!({"work":cache.work(),"residency":cache.residency(),"warmRepeatedFrames":120,"warmRasterizations":0,"leasedOldestPreserved":true})
    );
}

#[test]
fn active_capacity_rejects_without_raster_or_eviction_and_releases_incrementally() {
    let mut cache = TextServer::with_limits(true, 2, PAYLOAD_LIMIT);
    let first = cache.get('中', 24., 1., 0).unwrap();
    let second = cache.get('文', 24., 1., 0).unwrap();
    let before = (cache.residency(), cache.work());
    assert_eq!(
        cache.get('字', 24., 1., 0).unwrap_err(),
        "NATIVE_UI_GLYPH_CAPACITY"
    );
    assert_eq!((cache.residency(), cache.work()), before);
    drop(second);
    let third = cache.get('字', 24., 1., 0).unwrap();
    assert_eq!(cache.work().unwrap().evictions, 1);
    assert!(Arc::ptr_eq(&first, &cache.get('中', 24., 1., 0).unwrap()));
    assert_eq!(cache.close().unwrap_err(), "NATIVE_UI_GLYPH_LEASES_ACTIVE");
    drop(first);
    drop(third);
    cache.close().unwrap();
    cache.close().unwrap();
    assert_eq!(
        cache.residency(),
        Residency {
            entries: 0,
            payload_bytes: 0,
            leased_entries: 0
        }
    );
    assert_eq!(
        cache.get('中', 24., 1., 0).unwrap_err(),
        "NATIVE_UI_GLYPH_CACHE_CLOSED"
    );
}

#[test]
fn actual_payload_budget_is_independent_of_entry_count() {
    let mut sample = TextServer::new(false).unwrap();
    let glyph = sample.get('中', 96., 2., 0).unwrap();
    let bytes = glyph.alpha.len();
    let mut exact = TextServer::with_limits(true, 2048, bytes);
    let leased = exact.get('中', 96., 2., 0).unwrap();
    assert_eq!(exact.residency().payload_bytes, bytes);
    let work = exact.work();
    assert_eq!(
        exact.get('中', 96., 2., 1).unwrap_err(),
        "NATIVE_UI_GLYPH_CAPACITY"
    );
    assert_eq!(exact.work(), work);
    drop(leased);
    drop(exact.get('中', 96., 2., 1).unwrap());
    assert_eq!(exact.residency().entries, 1);
    assert_eq!(exact.work().unwrap().evictions, 1);
    let mut short = TextServer::with_limits(true, 2048, bytes - 1);
    assert_eq!(
        short.get('中', 96., 2., 0).unwrap_err(),
        "NATIVE_UI_GLYPH_CAPACITY"
    );
    assert_eq!(short.work().unwrap().rasterizations, 0);
    assert_eq!(short.residency().entries, 0);
    let mut actual = TextServer::new(true).unwrap();
    for cp in 0x4e00..0x5600 {
        drop(actual.get(char::from_u32(cp).unwrap(), 96., 2., 0).unwrap());
        assert!(actual.residency().payload_bytes <= 32 * 1024 * 1024);
        assert!(actual.residency().entries <= 2048);
    }
    assert!(actual.work().unwrap().evictions > 0);
    assert!(actual.residency().entries < 2048);
    println!(
        "R16_GLYPH_PAYLOAD {}",
        serde_json::json!({"work":actual.work(),"residency":actual.residency(),"limitBytes":PAYLOAD_LIMIT})
    );
}

#[test]
fn invalid_missing_and_counter_overflow_preserve_cache() {
    let mut cache = TextServer::new(true).unwrap();
    drop(cache.get('中', 24., 1., 0).unwrap());
    let before = (cache.work(), cache.residency());
    for (size, dpi) in [
        (7., 1.),
        (97., 1.),
        (f32::NAN, 1.),
        (24., 0.),
        (24., f32::INFINITY),
        (24., -1.),
    ] {
        assert_eq!(
            cache.get('中', size, dpi, 0).unwrap_err(),
            "NATIVE_UI_GLYPH_SCALE"
        );
    }
    assert_eq!(
        cache.get('\u{10ffff}', 24., 1., 0).unwrap_err(),
        "NATIVE_UI_GLYPH_UNAVAILABLE"
    );
    assert_eq!(
        // Profile 2 now maps U+FFFD. Retain a second unavailable scalar case.
        cache.get('\u{10fffe}', 24., 1., 0).unwrap_err(),
        "NATIVE_UI_GLYPH_UNAVAILABLE"
    );
    // Positive subnormal DPI can validly round a glyph to an empty bitmap.
    // Any admitted result must still have finite logical geometry; do not invent
    // a minimum host DPI absent from the contract.
    for dpi in [f32::from_bits(1), f32::MIN_POSITIVE, 1e-20, 1e20, f32::MAX] {
        match TextServer::new(false).unwrap().get('中', 24., dpi, 0) {
            Ok(glyph) => {
                assert!(glyph.advance.is_finite());
                assert!(glyph.offset.iter().all(|n| n.is_finite()));
                assert!(glyph.alpha.len() <= PAYLOAD_LIMIT);
            }
            Err(code) => assert!(matches!(
                code.as_str(),
                "NATIVE_UI_GLYPH_SCALE" | "NATIVE_UI_GLYPH_GEOMETRY" | "NATIVE_UI_GLYPH_CAPACITY"
            )),
        }
    }
    assert_eq!((cache.work(), cache.residency()), before);
    cache.clock = MAX_COUNTER;
    assert_eq!(
        cache.get('文', 24., 1., 0).unwrap_err(),
        "NATIVE_UI_GLYPH_COUNTER_EXHAUSTED"
    );
    assert_eq!((cache.work(), cache.residency()), before);
}

#[test]
fn text_runs_align_multiline_keep_frame_leases_and_observation_equivalence() {
    let mut observed = TextServer::new(true).unwrap();
    let mut plain = TextServer::new(false).unwrap();
    for dpi in [1., 1.5, 2.] {
        let left =
            run::prepare(&mut observed, "中文 A\r\n第二行", 24., dpi, 1, Align::Left).unwrap();
        let right = run::prepare(&mut plain, "中文 A\n第二行", 24., dpi, 1, Align::Right).unwrap();
        assert_eq!(left.glyphs.len(), right.glyphs.len());
        assert_eq!(left.width, right.width);
        assert_eq!(left.height, right.height);
        assert_eq!(left.baseline, right.baseline);
        for (a, b) in left.glyphs.iter().zip(&right.glyphs) {
            assert_eq!(a.top, b.top);
            assert!(a.left > b.left);
            assert_eq!(a.glyph.alpha, b.glyph.alpha);
        }
        assert!(left.glyphs.last().unwrap().top > left.glyphs[0].top);
        let warm = observed.work().unwrap().rasterizations;
        for _ in 0..120 {
            let run =
                run::prepare(&mut observed, "中文 A\n第二行", 24., dpi, 1, Align::Center).unwrap();
            assert_eq!(run.width, left.width);
            assert_eq!(run.height, left.height);
        }
        assert_eq!(observed.work().unwrap().rasterizations, warm);
        assert_eq!(plain.work(), None);
        assert_eq!(
            observed.close().unwrap_err(),
            "NATIVE_UI_GLYPH_LEASES_ACTIVE"
        );
    }
    let before = observed.work();
    assert!(run::prepare(&mut observed, &"x".repeat(65537), 24., 1., 0, Align::Left).is_err());
    assert!(run::prepare(&mut observed, "中\u{10ffff}", 24., 1., 0, Align::Left).is_err());
    assert_eq!(observed.work(), before);
    observed.close().unwrap();
    plain.close().unwrap();
}
#[test]
fn profile2_replacement_is_derived_bounded_and_has_real_raster_payload() {
    use ai_game_core::text::MissingGlyph;
    let source = "中文\r\nA\u{10ffff}\u{10fffe}\u{10ffff}";
    let (display, diagnostics) =
        crate::font::resolve_text(source, MissingGlyph::Replacement).unwrap();
    assert_eq!(display, "中文\r\nA\u{fffd}\u{fffd}\u{fffd}");
    assert_eq!(diagnostics, [0x10ffff, 0x10fffe]);
    assert_eq!(
        crate::font::resolve_text(source, MissingGlyph::Reject).unwrap_err(),
        "NATIVE_UI_GLYPH_UNAVAILABLE"
    );
    assert!(matches!(
        crate::font::resolve_text("中文\r\nA", MissingGlyph::Replacement)
            .unwrap()
            .0,
        std::borrow::Cow::Borrowed(_)
    ));
    let max: String = (0xf0000..0xf0100)
        .map(|n| char::from_u32(n).unwrap())
        .collect();
    assert_eq!(
        crate::font::resolve_text(&max, MissingGlyph::Replacement)
            .unwrap()
            .1
            .len(),
        256
    );
    assert_eq!(
        crate::font::resolve_text(&(max + "\u{f0100}"), MissingGlyph::Replacement).unwrap_err(),
        "NATIVE_UI_DIAGNOSTIC_CAPACITY"
    );
    let face = super::font().unwrap();
    use ab_glyph::Font;
    assert_ne!(face.glyph_id('\u{fffd}').0, 0);
    for scale in [16., 24., 32.] {
        let outline = face
            .outline_glyph(face.glyph_id('\u{fffd}').with_scale(scale))
            .unwrap();
        let mut pixels = 0;
        outline.draw(|_, _, coverage| {
            if coverage > 0. {
                pixels += 1;
            }
        });
        assert!(pixels > 0);
    }
}
