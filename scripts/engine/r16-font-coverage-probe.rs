use ab_glyph::{Font, FontRef, VariableFont, point};
fn main() {
    let args: Vec<_> = std::env::args().collect();
    assert_eq!(args.len(), 3);
    let bytes = std::fs::read(&args[1]).expect("font bytes");
    let mut font = FontRef::try_from_slice(&bytes).expect("installed Player font parser");
    let regular400 = font.set_variation(b"wght", 400.0);
    let mut supported = Vec::new();
    let mut scalars = 0;
    for codepoint in 0..=0x10ffff {
        if let Some(character) = char::from_u32(codepoint) {
            scalars += 1;
            if font.glyph_id(character).0 != 0 {
                supported.push(codepoint);
            }
        }
    }
    let replacement = font.glyph_id('\u{fffd}');
    let bounds = font.outline_glyph(replacement.with_scale_and_position(32.0, point(0.0,0.0)))
        .map(|outline| {let b=outline.px_bounds();[b.min.x,b.min.y,b.max.x,b.max.y]});
    std::fs::write(&args[2], serde_json::to_vec(&serde_json::json!({
        "parser":"ab_glyph/0.2.32","regular400":regular400,"unicodeScalars":scalars,
        "replacementGlyph":replacement.0,"replacementOutlineBounds":bounds,"supported":supported,
        "scope":"PINNED_FONT_CMAP_SUPPORT_NOT_RASTER_OR_WINDOW_QUALIFICATION"
    })).unwrap()).unwrap();
}
