//! CPU span to render primitive adaptation; fonts and raster caches live in Text.
use crate::draw_types::GpuPrimitive;
pub use ai_game_text::legacy::LICENSE;
pub fn push_text(
    result: &mut Vec<GpuPrimitive>,
    text: &str,
    position: [f32; 2],
    size: f32,
    color: [f32; 4],
    align: &str,
    layer: f32,
) {
    push_text_bounded(
        result,
        text,
        position,
        size,
        color,
        align,
        layer,
        usize::MAX,
    )
    .expect("unbounded compatibility caller");
}

pub fn push_text_bounded(
    result: &mut Vec<GpuPrimitive>,
    text: &str,
    position: [f32; 2],
    size: f32,
    color: [f32; 4],
    align: &str,
    layer: f32,
    limit: usize,
) -> Result<(), String> {
    ai_game_text::legacy::visit_text(text, position, size, align, |position, size| {
        if result.len() >= limit {
            return Err("NATIVE_UI_PAINT_LIMIT".into());
        }
        result.push(GpuPrimitive {
            position,
            size,
            layer,
            color,
            basis: [1., 0., 0., 1.],
        });
        Ok(())
    })
}
