use ai_game_rendering::data::ui_texture::*;
use std::sync::Arc;
#[test]
fn alpha_source_reuses_cache_identity_and_lease_without_resident_rgba_copy() {
    let mut cache = ai_game_text::TextServer::new(true).unwrap();
    let glyph = cache.get('中', 24., 1.5, 3).unwrap();
    let source = Source::glyph(Arc::clone(&glyph));
    let again = Source::glyph(cache.get('中', 24., 1.5, 3).unwrap());
    assert_eq!(source.key(), again.key());
    assert_eq!(cache.work().unwrap().rasterizations, 1);
    let rgba = ai_game_rendering::inspection::raster_bytes(&source);
    assert_eq!(rgba.len(), glyph.alpha.len() * 4);
    for (rgba, alpha) in rgba.chunks_exact(4).zip(glyph.alpha.iter()) {
        assert_eq!(rgba, &[255, 255, 255, *alpha]);
    }
    assert_eq!(cache.residency().payload_bytes, glyph.alpha.len());
    assert_ne!(
        Source::glyph(cache.get('中', 24., 2., 3).unwrap()).key(),
        source.key()
    );
    assert_ne!(
        Source::glyph(cache.get('中', 24., 1.5, 4).unwrap()).key(),
        source.key()
    );
    let weak = source.weak();
    assert!(cache.close().is_err());
    drop(rgba);
    drop(glyph);
    drop(source);
    drop(again);
    cache.close().unwrap();
    assert!(!weak.alive());
}
#[test]
fn gpu_rgba_budget_is_independent_and_exact_before_upload() {
    assert_eq!(payload([8192, 8192], 8192, 0).unwrap(), GPU_LIMIT);
    assert!(payload([8192, 8192], 8192, 1).is_err());
    assert!(payload([8192, 8192], 4096, 0).is_err());
    assert!(payload([0, 1], 8192, 0).is_err());
    assert!(payload([u32::MAX, u32::MAX], u32::MAX, 0).is_err());
    assert_eq!(payload([16, 16], 8192, GPU_LIMIT - 1024).unwrap(), 1024);
}
